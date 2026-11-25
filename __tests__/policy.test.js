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
} from "../src/policy/index.js";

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

describe("normalizePolicy", () => {
  it("fills official v1 defaults from SPEC.md §5", () => {
    const policy = normalizePolicy({});
    assert.equal(policy.freeze, false);
    assert.equal(policy.rateCapPerHour, 20);
    assert.equal(policy.dailyDoneCap, 10);
    assert.deepEqual(policy.protectedPriorities, ["Highest"]);
    assert.deepEqual(policy.protectedLabels, ["prod", "security"]);
    assert.equal(policy.bulkIssueLimit, 5);
    assert.equal(policy.bulkWindowMinutes, 5);
    assert.equal(policy.logCap, 500);
  });

  it("keeps a configured freeze switch and caps", () => {
    const policy = normalizePolicy({ freeze: true, rateCapPerHour: 3, dailyDoneCap: 2 });
    assert.equal(policy.freeze, true);
    assert.equal(policy.rateCapPerHour, 3);
    assert.equal(policy.dailyDoneCap, 2);
  });
});

describe("evaluate: default allow", () => {
  it("allows and logs a low-risk transition when no rule fires", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change(),
      actor: actor(),
      usage: { writesLastHour: 0, doneOrClosedToday: 0, recentWritesByActor: [] },
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
    assert.equal(result.rule, RULE.DEFAULT);
  });

  it("allows a comment on a protected issue (rule 4 exception)", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change({
        type: CHANGE_TYPE.COMMENT,
        issue: { key: "LG-1", priority: "Highest", labels: ["prod"], subtasks: [] },
        intended: { comment: "Noted." },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
    assert.equal(result.rule, RULE.DEFAULT);
  });
});

describe("evaluate: freeze switch (rule 1)", () => {
  it("blocks every guarded write, including comments, when freeze is on", () => {
    const result = evaluate({
      policy: { freeze: true },
      change: change({ type: CHANGE_TYPE.COMMENT, intended: { comment: "hello" } }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.FREEZE);
    assert.match(result.reason, /freeze/i);
  });

  it("blocks a would-be-allowed transition when freeze is on", () => {
    const result = evaluate({
      policy: { freeze: true },
      change: change(),
      actor: actor(),
      usage: { writesLastHour: 0 },
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.FREEZE);
  });
});

describe("evaluate: rate cap (rule 2)", () => {
  it("blocks when the project already has N agent writes in the last hour", () => {
    const result = evaluate({
      policy: { rateCapPerHour: 20 },
      change: change(),
      actor: actor(),
      usage: { writesLastHour: 20 },
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.RATE_CAP);
  });

  it("allows the 20th write (writesLastHour is the already-completed count)", () => {
    const result = evaluate({
      policy: { rateCapPerHour: 20 },
      change: change(),
      actor: actor(),
      usage: { writesLastHour: 19 },
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
    assert.equal(result.rule, RULE.DEFAULT);
  });
});

describe("evaluate: daily cap (rule 3)", () => {
  it("holds a Done or Closed transition once the daily cap is reached", () => {
    const result = evaluate({
      policy: { dailyDoneCap: 10 },
      change: change({ intended: { toStatus: "Done" } }),
      actor: actor(),
      usage: { doneOrClosedToday: 10, writesLastHour: 0 },
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.DAILY_CAP);
  });

  it("treats statusCategory done as a close, case-insensitively", () => {
    const result = evaluate({
      policy: { dailyDoneCap: 1 },
      change: change({ intended: { toStatus: "Resolved", toStatusCategory: "DONE" } }),
      actor: actor(),
      usage: { doneOrClosedToday: 1 },
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.DAILY_CAP);
  });

  it("does not apply the daily cap to a non-close transition", () => {
    const result = evaluate({
      policy: { dailyDoneCap: 0 },
      change: change({ intended: { toStatus: "In Progress" } }),
      actor: actor(),
      usage: { doneOrClosedToday: 50 },
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
  });
});

describe("evaluate: protected issues (rule 4)", () => {
  it("holds any non-comment change on a Highest-priority issue", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change({
        type: CHANGE_TYPE.ASSIGN,
        issue: { key: "LG-1", priority: "Highest", labels: [], subtasks: [] },
        intended: { assignee: "abc" },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.PROTECTED);
  });

  it("holds a change on an issue labelled prod or security", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change({
        type: CHANGE_TYPE.EDIT_FIELDS,
        issue: { key: "LG-2", priority: "Low", labels: ["security"], subtasks: [] },
        intended: { priority: "Medium" },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.PROTECTED);
  });

  it("uses the configured protected label list, not only the defaults", () => {
    const result = evaluate({
      policy: { protectedLabels: ["pci"], protectedPriorities: [] },
      change: change({
        issue: { key: "LG-3", priority: "Low", labels: ["pci"], subtasks: [] },
        intended: { toStatus: "In Progress" },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.PROTECTED);
  });
});

describe("evaluate: bulk guard (rule 5)", () => {
  it("holds when this write would be the 6th different issue in 5 minutes", () => {
    const recent = [1, 2, 3, 4, 5].map((n) => ({
      issueKey: `LG-${n}`,
      ts: now - 60 * 1000,
    }));
    const result = evaluate({
      policy: { bulkIssueLimit: 5, bulkWindowMinutes: 5 },
      change: change({ issueKey: "LG-99" }),
      actor: actor(),
      usage: { recentWritesByActor: recent, writesLastHour: 5 },
      now,
    });
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.BULK);
  });

  it("allows a 5th distinct issue (the default limit) and ignores writes outside the window", () => {
    const recent = [
      { issueKey: "LG-1", ts: now - 60 * 1000 },
      { issueKey: "LG-2", ts: now - 60 * 1000 },
      { issueKey: "LG-3", ts: now - 60 * 1000 },
      { issueKey: "LG-4", ts: now - 60 * 1000 },
      { issueKey: "LG-old", ts: now - 10 * 60 * 1000 },
    ];
    const result = evaluate({
      policy: { bulkIssueLimit: 5, bulkWindowMinutes: 5 },
      change: change({ issueKey: "LG-5" }),
      actor: actor(),
      usage: { recentWritesByActor: recent },
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
    assert.equal(result.rule, RULE.DEFAULT);
  });

  it("does not count repeated writes on the same issue as bulk", () => {
    const recent = [1, 2, 3, 4, 5, 6].map(() => ({ issueKey: "LG-1", ts: now - 1000 }));
    const result = evaluate({
      policy: { bulkIssueLimit: 5 },
      change: change({ issueKey: "LG-1" }),
      actor: actor(),
      usage: { recentWritesByActor: recent },
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
  });
});

describe("evaluate: unsafe close (rule 6)", () => {
  it("blocks closing an issue that has an open subtask", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change({
        issue: {
          key: "LG-1",
          priority: "Medium",
          labels: [],
          subtasks: [{ key: "LG-2", status: "In Progress", statusCategory: "indeterminate" }],
        },
        intended: { toStatus: "Closed" },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.UNSAFE_CLOSE);
  });

  it("allows closing when every subtask is already Done", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change({
        issue: {
          key: "LG-1",
          priority: "Medium",
          labels: [],
          subtasks: [{ key: "LG-2", status: "Done", statusCategory: "done" }],
        },
        intended: { toStatus: "Done" },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.ALLOW);
  });
});

describe("evaluate: most restrictive verdict wins", () => {
  it("blocks (unsafe close) rather than holding (protected) when both apply", () => {
    const result = evaluate({
      policy: DEFAULT_POLICY,
      change: change({
        issue: {
          key: "LG-1",
          priority: "Highest",
          labels: ["prod"],
          subtasks: [{ key: "LG-2", status: "To Do" }],
        },
        intended: { toStatus: "Done" },
      }),
      actor: actor(),
      usage: {},
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.UNSAFE_CLOSE);
  });

  it("reports freeze, not the rate cap, when both would block", () => {
    const result = evaluate({
      policy: { freeze: true, rateCapPerHour: 1 },
      change: change(),
      actor: actor(),
      usage: { writesLastHour: 5 },
      now,
    });
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.FREEZE);
  });
});
