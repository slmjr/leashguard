import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluate,
  normalizePolicy,
  VERDICT,
  RULE,
  CHANGE_TYPE,
  ACTOR_TYPE,
  DEFAULT_POLICY,
  isDoneOrClosedTransition,
  isProtectedIssue,
  hasOpenSubtasks,
  isCommentChange,
} from "../src/policy/index.js";
import { uniqueIssueCount } from "../src/policy/helpers.js";
import { authorizePendingResolution, authorizePendingWithdrawal, APPROVAL_DENY } from "../src/policy/approval.js";

const now = Date.parse("2026-11-12T00:00:00.000Z");

function change(overrides = {}) {
  return {
    type: CHANGE_TYPE.TRANSITION,
    issueKey: "LG-1",
    projectKey: "LG",
    issue: { key: "LG-1", priority: "Medium", labels: [], subtasks: [] },
    intended: { toStatus: "In Progress" },
    ...overrides,
  };
}

function actor(id = "agent-user-1") {
  return { id, type: ACTOR_TYPE.AGENT };
}

describe("normalizePolicy edge cases", () => {
  it("treats null, undefined, or a non-object as official defaults", () => {
    for (const raw of [null, undefined, "nope", 3]) {
      const policy = normalizePolicy(raw);
      assert.equal(policy.rateCapPerHour, 20);
      assert.equal(policy.approverAccountId, "");
      assert.deepEqual(policy.protectedPriorities, ["Highest"]);
    }
  });

  it("falls back when caps are negative or non-numeric, but keeps 0", () => {
    const zero = normalizePolicy({ rateCapPerHour: 0, dailyDoneCap: 0, bulkIssueLimit: 0 });
    assert.equal(zero.rateCapPerHour, 0);
    assert.equal(zero.dailyDoneCap, 0);
    assert.equal(zero.bulkIssueLimit, 0);
    const bad = normalizePolicy({ rateCapPerHour: -5, dailyDoneCap: "nope", logCap: Number.NaN });
    assert.equal(bad.rateCapPerHour, 20);
    assert.equal(bad.dailyDoneCap, 10);
    assert.equal(bad.logCap, 500);
  });

  it("keeps an explicitly empty protected list and stringifies entries", () => {
    const policy = normalizePolicy({ protectedPriorities: [], protectedLabels: [1, "prod"] });
    assert.deepEqual(policy.protectedPriorities, []);
    assert.deepEqual(policy.protectedLabels, ["1", "prod"]);
  });

  it("uses defaults when protected lists are not arrays", () => {
    const policy = normalizePolicy({ protectedPriorities: "Highest", protectedLabels: "prod" });
    assert.deepEqual(policy.protectedPriorities, ["Highest"]);
    assert.deepEqual(policy.protectedLabels, ["prod", "security"]);
  });

  it("stringifies a configured approver, trims it, and treats whitespace-only as empty", () => {
    assert.equal(normalizePolicy({ approverAccountId: 123 }).approverAccountId, "123");
    assert.equal(normalizePolicy({ approverAccountId: "  acct-1  " }).approverAccountId, "acct-1");
    assert.equal(normalizePolicy({ approverAccountId: "  " }).approverAccountId, "");
    assert.equal(normalizePolicy({ approverAccountId: null }).approverAccountId, "");
  });
});

describe("evaluate: malformed or missing input", () => {
  it("allows an empty evaluate() call (no change is a default allow)", () => {
    const result = evaluate();
    assert.equal(result.verdict, VERDICT.ALLOW);
    assert.equal(result.rule, RULE.DEFAULT);
  });

  it("treats non-numeric or negative usage counts as zero", () => {
    const result = evaluate({
      policy: { rateCapPerHour: 20 },
      change: change(),
      actor: actor(),
      usage: { writesLastHour: "nope", doneOrClosedToday: -4 },
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
  });

  it("ignores future-dated and non-numeric recent writes in the bulk window", () => {
    const recent = [
      { issueKey: "LG-1", ts: now + 60 * 1000 },
      { issueKey: "LG-2", ts: "later" },
      { issueKey: "LG-3", ts: now - 60 * 1000 },
    ];
    const result = evaluate({
      policy: { bulkIssueLimit: 1, bulkWindowMinutes: 5 },
      change: change({ issueKey: "LG-99" }),
      actor: actor(),
      usage: { recentWritesByActor: recent },
      now,
    });
    // Only LG-3 is in-window, plus the current LG-99 — two distinct issues, over a limit of 1.
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.BULK);
  });
});

describe("evaluate: cap of zero", () => {
  it("blocks every write when rateCapPerHour is 0", () => {
    const result = evaluate({
      policy: { rateCapPerHour: 0 },
      change: change(),
      actor: actor(),
      usage: { writesLastHour: 0 },
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.RATE_CAP);
  });

  it("holds a Done transition when dailyDoneCap is 0", () => {
    const result = evaluate({
      policy: { dailyDoneCap: 0 },
      change: change({ intended: { toStatus: "Done" } }),
      actor: actor(),
      usage: { doneOrClosedToday: 0 },
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.DAILY_CAP);
  });
});

describe("evaluate: first SPEC-order rule of the winning verdict is reported", () => {
  it("reports rate-cap, not unsafe-close, when both would block", () => {
    const result = evaluate({
      policy: { rateCapPerHour: 1 },
      change: change({
        issue: {
          key: "LG-1",
          priority: "Medium",
          labels: [],
          subtasks: [{ key: "LG-2", status: "To Do" }],
        },
        intended: { toStatus: "Done" },
      }),
      actor: actor(),
      usage: { writesLastHour: 1 },
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.RATE_CAP);
  });

  it("reports daily-cap, not protected, when both would hold", () => {
    const result = evaluate({
      policy: { dailyDoneCap: 1, protectedPriorities: ["Highest"] },
      change: change({
        issue: { key: "LG-1", priority: "Highest", labels: [], subtasks: [] },
        intended: { toStatus: "Done" },
      }),
      actor: actor(),
      usage: { doneOrClosedToday: 1 },
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.DAILY_CAP);
  });
});

describe("helpers: close, protected, subtasks", () => {
  it("detects Done/Closed by name case-insensitively, or by statusCategory", () => {
    assert.equal(isDoneOrClosedTransition({ type: "transition", intended: { toStatus: "CLOSED" } }), true);
    assert.equal(isDoneOrClosedTransition({ type: "transition", intended: { toStatus: "done" } }), true);
    assert.equal(isDoneOrClosedTransition({ type: "transition", intended: { toStatus: "Resolved", toStatusCategory: "Done" } }), true);
    assert.equal(isDoneOrClosedTransition({ type: "assign", intended: { toStatus: "Done" } }), false);
    assert.equal(isCommentChange({ type: "COMMENT" }), true);
  });

  it("matches protected priorities and labels case-insensitively", () => {
    assert.equal(isProtectedIssue({ priority: "highest", labels: [] }, DEFAULT_POLICY), true);
    assert.equal(isProtectedIssue({ priority: "Low", labels: ["PROD"] }, DEFAULT_POLICY), true);
    assert.equal(isProtectedIssue({ priority: "Low", labels: "prod" }, DEFAULT_POLICY), false);
    assert.equal(isProtectedIssue({ priority: "", labels: [] }, { protectedPriorities: [""], protectedLabels: [] }), false);
  });

  it("treats a subtask as open unless it is Done/Closed or category done", () => {
    assert.equal(hasOpenSubtasks({ subtasks: [] }), false);
    assert.equal(hasOpenSubtasks({}), false);
    assert.equal(hasOpenSubtasks({ subtasks: [{ status: "Closed" }] }), false);
    assert.equal(hasOpenSubtasks({ subtasks: [{ status: "Review", statusCategory: "done" }] }), false);
    assert.equal(hasOpenSubtasks({ subtasks: [{ status: "" }] }), true);
    assert.equal(hasOpenSubtasks({ subtasks: [{ status: "In Progress" }] }), true);
  });

  it("counts distinct issue keys and includes the current issue", () => {
    assert.equal(uniqueIssueCount([{ issueKey: "LG-1" }, { issueKey: "LG-1" }, {}], "LG-2"), 2);
    assert.equal(uniqueIssueCount(null, "LG-1"), 1);
    assert.equal(uniqueIssueCount([], ""), 0);
  });
});

describe("approval: empty approver, whitespace, missing principal", () => {
  it("trims actor and approver ids before comparing", () => {
    const result = authorizePendingResolution({
      actorId: "  approver-aaa  ",
      isProjectAdmin: false,
      approverAccountId: "approver-aaa",
      requestPrincipalId: "agent-user-bbb",
    });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "approver");
  });

  it("does not treat a whitespace-only approver as configured", () => {
    const result = authorizePendingResolution({
      actorId: "   ",
      isProjectAdmin: false,
      approverAccountId: "   ",
      requestPrincipalId: "agent-user-bbb",
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });

  it("allows only a project admin when no approver is configured (empty approver)", () => {
    const admin = authorizePendingResolution({
      actorId: "admin-1",
      isProjectAdmin: true,
      approverAccountId: "",
      requestPrincipalId: "agent-1",
    });
    assert.equal(admin.allowed, true);
    const other = authorizePendingResolution({
      actorId: "random",
      isProjectAdmin: false,
      approverAccountId: "",
      requestPrincipalId: "agent-1",
    });
    assert.equal(other.allowed, false);
  });

  it("blocks the requester when they are the only project admin (no second admin)", () => {
    const result = authorizePendingResolution({
      actorId: "solo-admin",
      isProjectAdmin: true,
      approverAccountId: "",
      requestPrincipalId: "solo-admin",
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.SELF);
    assert.match(result.message, /your own held request/i);
  });

  it("skips the self-approval check when the request principal id is missing", () => {
    const result = authorizePendingResolution({
      actorId: "admin-1",
      isProjectAdmin: true,
      approverAccountId: "",
      requestPrincipalId: "",
    });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "project-admin");
  });

  it("lets a project admin withdraw an orphaned request (no principal)", () => {
    const admin = authorizePendingWithdrawal({
      actorId: "admin-1",
      requestPrincipalId: "",
      isProjectAdmin: true,
    });
    assert.equal(admin.allowed, true);
    assert.equal(admin.reason, "project-admin");
  });

  it("does not allow a non-admin to withdraw when the request principal id is missing", () => {
    const result = authorizePendingWithdrawal({
      actorId: "someone",
      requestPrincipalId: "",
      isProjectAdmin: false,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
    assert.match(result.message, /project admin/i);
  });

  it("does not let a project admin withdraw someone else's request", () => {
    const result = authorizePendingWithdrawal({
      actorId: "admin-1",
      requestPrincipalId: "agent-1",
      isProjectAdmin: true,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });
});
