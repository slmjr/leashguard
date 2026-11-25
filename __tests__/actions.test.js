import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import {
  checkPolicy,
  fetchCommentsAction,
  fetchIssueAction,
  getDecisionLog,
  guardedAssign,
  guardedComment,
  guardedEditFields,
  guardedTransition,
  requestApproval,
} from "../src/actions/handlers.js";
import { fail, runGuardedWrite } from "../src/actions/pipeline.js";
import { ACTOR_TYPE, CHANGE_TYPE, RULE, VERDICT, DEFAULT_POLICY } from "../src/policy/constants.js";
import { normalizePolicy } from "../src/policy/defaults.js";

const now = Date.parse("2026-11-12T00:00:00.000Z");
const AGENT = "agent-user-1";

function issue(overrides = {}) {
  return {
    id: "10001",
    key: "LG-1",
    summary: "Demo",
    projectKey: "LG",
    priority: "Medium",
    labels: [],
    status: "In Progress",
    statusCategory: "indeterminate",
    assignee: "",
    fixVersions: [],
    subtasks: [],
    ...overrides,
  };
}

function memoryDeps(overrides = {}) {
  const state = {
    policy: normalizePolicy(overrides.policy || {}),
    usage: { writesLastHour: 0, doneOrClosedToday: 0, recentWritesByActor: [], ...(overrides.usage || {}) },
    log: [],
    pending: [],
    writes: [],
  };
  const deps = {
    now,
    fetchIssue: overrides.fetchIssue || (async () => issue(overrides.issue)),
    fetchComments: overrides.fetchComments || (async () => [{ id: "c1", author: "Ada", body: "Hi" }]),
    addIssueComment: overrides.addIssueComment || mock.fn(async () => ({ commentId: "c-100" })),
    assignIssue: overrides.assignIssue || mock.fn(async () => ({ assignee: "acct-1" })),
    editIssueFields: overrides.editIssueFields || mock.fn(async () => ({ fields: ["priority"] })),
    transitionIssue: overrides.transitionIssue || mock.fn(async () => ({ transitionId: "21", toStatus: "Done" })),
    loadPolicy: async () => ({ ...state.policy }),
    loadUsage: async () => ({ ...state.usage }),
    readLog: overrides.readLog || (async () => state.log),
    savePending: async (_key, request) => {
      state.pending.unshift(request);
      return request;
    },
    appendLog: async (_key, entry) => {
      state.log.unshift(entry);
      return state.log;
    },
    recordAppliedWrite: async (row) => {
      state.writes.push(row);
    },
    newId: overrides.newId || ((prefix) => `${prefix}-fixed`),
  };
  return { state, deps };
}

const context = { principal: { accountId: AGENT } };

describe("fail helper", () => {
  it("returns a blocked-shaped error payload", () => {
    assert.deepEqual(fail("Provide an issue key."), { ok: false, applied: false, error: "Provide an issue key." });
  });
});

describe("runGuardedWrite", () => {
  it("fails when no issue key is provided", async () => {
    const { deps } = memoryDeps();
    const result = await runGuardedWrite({
      payload: {},
      context,
      changeType: CHANGE_TYPE.TRANSITION,
      intendedFrom: () => ({ toStatus: "Done" }),
      applyWrite: async () => {
        throw new Error("should not write");
      },
      deps,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /Provide an issue key/);
    assert.equal(result.applied, false);
  });

  it("fails when the issue cannot be loaded", async () => {
    const { deps } = memoryDeps({
      fetchIssue: async () => {
        throw new Error("Issue not found");
      },
    });
    const result = await runGuardedWrite({
      payload: { issueKey: "LG-404" },
      context,
      changeType: CHANGE_TYPE.TRANSITION,
      intendedFrom: () => ({ toStatus: "Done" }),
      applyWrite: async () => ({}),
      deps,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /Could not load issue LG-404/);
  });

  it("applies an allowed write, records usage, and logs applied=true", async () => {
    const { state, deps } = memoryDeps();
    const applyWrite = mock.fn(async () => ({ transitionId: "11" }));
    const result = await runGuardedWrite({
      payload: { issueKey: "LG-1" },
      context,
      changeType: CHANGE_TYPE.TRANSITION,
      intendedFrom: () => ({ toStatus: "In Progress" }),
      applyWrite,
      deps,
    });
    assert.equal(result.ok, true);
    assert.equal(result.applied, true);
    assert.equal(result.verdict, VERDICT.ALLOW);
    assert.equal(applyWrite.mock.callCount(), 1);
    assert.equal(state.writes.length, 1);
    assert.equal(state.log[0].applied, true);
    assert.equal(state.pending.length, 0);
  });

  it("holds a protected write, saves a pending request, and does not apply", async () => {
    const { state, deps } = memoryDeps({
      issue: { priority: "Highest", labels: [] },
    });
    const applyWrite = mock.fn(async () => ({}));
    const result = await runGuardedWrite({
      payload: { issueKey: "LG-1" },
      context,
      changeType: CHANGE_TYPE.ASSIGN,
      intendedFrom: () => ({ assignee: "acct-1" }),
      applyWrite,
      deps,
    });
    assert.equal(result.ok, true);
    assert.equal(result.applied, false);
    assert.equal(result.verdict, VERDICT.HOLD);
    assert.equal(result.rule, RULE.PROTECTED);
    assert.equal(result.pendingId, "pending-fixed");
    assert.equal(applyWrite.mock.callCount(), 0);
    assert.equal(state.pending[0].status, "pending");
    assert.equal(state.log[0].applied, false);
    assert.equal(state.writes.length, 0);
  });

  it("blocks a frozen write with ok=false and does not apply", async () => {
    const { state, deps } = memoryDeps({ policy: { ...DEFAULT_POLICY, freeze: true } });
    const applyWrite = mock.fn(async () => ({}));
    const result = await runGuardedWrite({
      payload: { issueKey: "LG-1" },
      context,
      changeType: CHANGE_TYPE.COMMENT,
      intendedFrom: () => ({ comment: "hello" }),
      applyWrite,
      deps,
    });
    assert.equal(result.ok, false);
    assert.equal(result.applied, false);
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.FREEZE);
    assert.equal(applyWrite.mock.callCount(), 0);
    assert.equal(state.pending.length, 0);
    assert.equal(state.log[0].verdict, VERDICT.BLOCK);
  });

  it("logs applied=false and does not record usage when Jira rejects an allowed write", async () => {
    const { state, deps } = memoryDeps();
    const result = await runGuardedWrite({
      payload: { issueKey: "LG-1" },
      context,
      changeType: CHANGE_TYPE.TRANSITION,
      intendedFrom: () => ({ toStatus: "In Progress" }),
      applyWrite: async () => {
        throw new Error("status not available");
      },
      deps,
    });
    assert.equal(result.ok, false);
    assert.equal(result.applied, false);
    assert.match(result.error, /Policy allowed the change, but Jira did not apply it/);
    assert.equal(state.writes.length, 0);
    assert.equal(state.log[0].applied, false);
    assert.equal(state.log[0].verdict, VERDICT.ALLOW);
  });
});

describe("guarded Rovo write actions", () => {
  it("refuses a transition with no target status even after policy allow", async () => {
    const { deps } = memoryDeps();
    const result = await guardedTransition({ issueKey: "LG-1" }, context, deps);
    assert.equal(result.ok, false);
    assert.match(result.error, /toStatus/);
  });

  it("applies a transition when toStatus is set", async () => {
    const { deps } = memoryDeps();
    const result = await guardedTransition({ issueKey: "LG-1", toStatus: "In Progress" }, context, deps);
    assert.equal(result.applied, true);
    assert.equal(deps.transitionIssue.mock.callCount(), 1);
  });

  it("accepts status as an alias of toStatus", async () => {
    const { deps } = memoryDeps();
    const result = await guardedTransition({ issueKey: "LG-1", status: "In Progress" }, context, deps);
    assert.equal(result.applied, true);
  });

  it("refuses assign without an assignee", async () => {
    const { deps } = memoryDeps();
    const result = await guardedAssign({ issueKey: "LG-1" }, context, deps);
    assert.match(result.error, /assignee accountId/);
  });

  it("applies assign when an account id is provided", async () => {
    const { deps } = memoryDeps();
    const result = await guardedAssign({ issueKey: "LG-1", assigneeAccountId: "acct-1" }, context, deps);
    assert.equal(result.applied, true);
    assert.equal(deps.assignIssue.mock.callCount(), 1);
  });

  it("applies an edit-fields write", async () => {
    const { deps } = memoryDeps();
    const result = await guardedEditFields({ issueKey: "LG-1", priority: "High" }, context, deps);
    assert.equal(result.applied, true);
    assert.deepEqual(deps.editIssueFields.mock.calls[0].arguments[1], {
      priority: "High",
      labels: undefined,
      fixVersion: undefined,
    });
  });

  it("refuses an empty comment", async () => {
    const { deps } = memoryDeps();
    const result = await guardedComment({ issueKey: "LG-1", comment: "   " }, context, deps);
    assert.match(result.error, /comment text/);
  });

  it("applies a non-empty comment", async () => {
    const { deps } = memoryDeps();
    const result = await guardedComment({ issueKey: "LG-1", comment: "Noted." }, context, deps);
    assert.equal(result.applied, true);
  });
});

describe("checkPolicy", () => {
  it("requires an issue key and does not write", async () => {
    const { deps } = memoryDeps();
    const result = await checkPolicy({}, context, deps);
    assert.equal(result.ok, false);
    assert.match(result.error, /Provide an issue key/);
  });

  it("returns the dry-run verdict without writing", async () => {
    const { state, deps } = memoryDeps({ policy: { freeze: true } });
    const result = await checkPolicy(
      { issueKey: "LG-1", changeType: "transition", toStatus: "Done" },
      context,
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.wrote, false);
    assert.equal(result.verdict, VERDICT.BLOCK);
    assert.equal(result.rule, RULE.FREEZE);
    assert.equal(result.actor, AGENT);
    assert.equal(state.log.length, 0);
    assert.equal(state.pending.length, 0);
  });

  it("records the optional actor input as a label only", async () => {
    const { deps } = memoryDeps();
    const result = await checkPolicy(
      { issueKey: "LG-1", actor: "other-agent-label", changeDetails: '{"toStatus":"In Progress"}' },
      context,
      deps
    );
    assert.equal(result.actor, "other-agent-label");
    assert.equal(result.verdict, VERDICT.ALLOW);
  });

  it("fails when the issue cannot be loaded", async () => {
    const { deps } = memoryDeps({
      fetchIssue: async () => {
        throw new Error("not visible");
      },
    });
    const result = await checkPolicy({ issueKey: "LG-1" }, context, deps);
    assert.equal(result.ok, false);
    assert.match(result.error, /not visible/);
  });

  it("parses malformed changeDetails as an empty intended change", async () => {
    const { deps } = memoryDeps();
    const result = await checkPolicy(
      { issueKey: "LG-1", changeType: "comment", changeDetails: "{bad" },
      context,
      deps
    );
    assert.equal(result.ok, true);
    assert.deepEqual(result.intended, {});
  });
});

describe("requestApproval", () => {
  it("requires an issue key and a changeType", async () => {
    const { deps } = memoryDeps();
    assert.match((await requestApproval({}, context, deps)).error, /issue key/);
    assert.match((await requestApproval({ issueKey: "LG-1" }, context, deps)).error, /changeType/);
  });

  it("records a pending request and mentions the configured approver", async () => {
    const { state, deps } = memoryDeps({ policy: { approverAccountId: "approver-aaa" } });
    const result = await requestApproval(
      { issueKey: "LG-1", changeType: "transition", changeDetails: '{"toStatus":"Done"}' },
      context,
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.commented, true);
    assert.equal(result.mentionedApprover, true);
    assert.equal(result.pendingId, "pending-fixed");
    assert.equal(state.pending[0].status, "pending");
    assert.equal(state.pending[0].actorId, AGENT);
    assert.equal(deps.addIssueComment.mock.callCount(), 1);
    assert.equal(deps.addIssueComment.mock.calls[0].arguments[2], "approver-aaa");
  });

  it("still records the pending request when the issue comment fails", async () => {
    const { state, deps } = memoryDeps({
      addIssueComment: async () => {
        throw new Error("comment scope missing");
      },
    });
    const result = await requestApproval({ issueKey: "LG-1", changeType: "assign", changeDetails: { assignee: "a" } }, context, deps);
    assert.equal(result.ok, true);
    assert.equal(result.commented, false);
    assert.match(result.commentError, /comment scope missing/);
    assert.equal(state.pending.length, 1);
  });
});

describe("getDecisionLog, fetchIssueAction, fetchCommentsAction", () => {
  it("requires an issue or project key", async () => {
    const { deps } = memoryDeps();
    const result = await getDecisionLog({}, context, deps);
    assert.equal(result.ok, false);
    assert.match(result.error, /issue key or a project key/);
  });

  it("reads the log for a project without fetching an issue", async () => {
    const { deps } = memoryDeps({
      fetchIssue: async () => {
        throw new Error("should not fetch");
      },
      readLog: async ({ projectKey, limit }) => {
        assert.equal(projectKey, "LG");
        assert.equal(limit, 5);
        return [{ ts: "1" }, { ts: "2" }];
      },
    });
    const result = await getDecisionLog({ projectKey: "LG", limit: 5 }, context, deps);
    assert.equal(result.ok, true);
    assert.equal(result.issueKey, null);
    assert.equal(result.count, 2);
  });

  it("fails getDecisionLog when the issue cannot be loaded", async () => {
    const { deps } = memoryDeps({
      fetchIssue: async () => {
        throw new Error("gone");
      },
    });
    const result = await getDecisionLog({ issueKey: "LG-1" }, context, deps);
    assert.match(result.error, /gone/);
  });

  it("returns a fetched issue or a load error", async () => {
    const { deps } = memoryDeps();
    const ok = await fetchIssueAction({ issueKey: "LG-1" }, context, deps);
    assert.equal(ok.ok, true);
    assert.equal(ok.issue.key, "LG-1");
    const missing = await fetchIssueAction({}, context, deps);
    assert.match(missing.error, /issue key/);
  });

  it("returns comments or a load error, and uses the raw issue ref as issueKey", async () => {
    const { deps } = memoryDeps();
    const ok = await fetchCommentsAction({ issueKey: "LG-1" }, context, deps);
    assert.equal(ok.ok, true);
    assert.equal(ok.issueKey, "LG-1");
    assert.equal(ok.comments.length, 1);
    const missing = await fetchCommentsAction({}, context, deps);
    assert.match(missing.error, /issue key/);
    const failed = await fetchCommentsAction(
      { issueKey: "LG-1" },
      context,
      { ...deps, fetchComments: async () => { throw new Error("no comments permission"); } }
    );
    assert.match(failed.error, /no comments permission/);
  });
});
