import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { resolvePendingRequest, withdrawPendingRequest } from "../src/actions/pending-resolution.js";
import { ACTOR_TYPE, VERDICT, RULE, CHANGE_TYPE } from "../src/policy/constants.js";

const APPROVER = "approver-aaa";
const PRINCIPAL = "agent-user-bbb";
const ADMIN = "admin-ccc";

function heldRequest(overrides = {}) {
  return {
    id: "pending-1",
    issueKey: "LG-9",
    projectKey: "LG",
    actorId: PRINCIPAL,
    actorType: ACTOR_TYPE.AGENT,
    status: "pending",
    change: { type: CHANGE_TYPE.TRANSITION, intended: { toStatus: "Done" } },
    ...overrides,
  };
}

function memoryDeps({ applyWrite } = {}) {
  const state = {
    policy: { approverAccountId: APPROVER, logCap: 500 },
    log: [],
    pending: [heldRequest()],
  };
  const write = applyWrite || mock.fn(async () => ({ appliedViaSpy: true }));
  return {
    state,
    applyWrite: write,
    deps: {
      applyWrite: write,
      loadPolicy: async () => ({ ...state.policy }),
      appendLog: async (_projectKey, entry) => {
        state.log.unshift(entry);
        return state.log;
      },
      updatePending: async (_issueKey, requestId, patch) => {
        state.pending = state.pending.map((item) =>
          item.id === requestId ? { ...item, ...patch } : item
        );
        return state.pending.find((item) => item.id === requestId) || null;
      },
      recordAppliedWrite: mock.fn(async () => {}),
    },
  };
}

const human = (id) => ({ id, type: ACTOR_TYPE.HUMAN });

describe("withdrawPendingRequest", () => {
  it("lets the requester withdraw, logs verdict withdrawn, and removes the request from pending", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await withdrawPendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(PRINCIPAL),
        now: Date.parse("2026-11-12T01:00:00.000Z"),
      },
      deps
    );

    assert.equal(result.ok, true);
    assert.equal(result.withdrawn, true);
    assert.equal(result.applied, false);
    assert.equal(result.pending.status, "withdrawn");
    assert.equal(result.pending.applied, false);
    assert.equal(state.pending[0].status, "withdrawn");
    assert.equal(state.log[0].verdict, VERDICT.WITHDRAWN);
    assert.equal(state.log[0].rule, RULE.WITHDRAW);
    assert.equal(state.log[0].applied, false);
    assert.equal(state.log[0].actorId, PRINCIPAL);
    assert.equal(applyWrite.mock.callCount(), 0);
    assert.equal(deps.recordAppliedWrite.mock.callCount(), 0);
  });

  it("never applies a Jira write on withdraw, even when a write spy is provided", async () => {
    const applyWrite = mock.fn(async () => {
      throw new Error("Jira write was called on withdraw");
    });
    const { deps } = memoryDeps({ applyWrite });
    const result = await withdrawPendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(PRINCIPAL),
      },
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.applied, false);
    assert.equal(applyWrite.mock.callCount(), 0);
  });

  it("rejects withdraw from anyone who is not the requester and does not apply the change", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await withdrawPendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(APPROVER),
      },
      deps
    );
    assert.equal(result.ok, false);
    assert.equal(result.applied, false);
    assert.equal(state.pending[0].status, "pending");
    assert.equal(state.log.length, 0);
    assert.equal(applyWrite.mock.callCount(), 0);
  });
});

describe("resolvePendingRequest self-approval still blocked", () => {
  it("blocks the requester from approving, logs self-approval, and does not apply the write", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await resolvePendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(PRINCIPAL),
        approved: true,
        isProjectAdmin: true,
      },
      deps
    );
    assert.equal(result.ok, false);
    assert.equal(result.blocked, "self-approval");
    assert.equal(result.applied, false);
    assert.equal(state.pending[0].status, "pending");
    assert.equal(state.log[0].verdict, VERDICT.BLOCK);
    assert.equal(state.log[0].rule, RULE.SELF_APPROVAL);
    assert.equal(applyWrite.mock.callCount(), 0);
  });

  it("lets a configured approver approve and calls applyWrite once", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await resolvePendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(APPROVER),
        approved: true,
        isProjectAdmin: false,
        now: Date.parse("2026-11-12T01:00:00.000Z"),
      },
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.applied, true);
    assert.equal(applyWrite.mock.callCount(), 1);
    assert.deepEqual(applyWrite.mock.calls[0].arguments, [
      "LG-9",
      { type: CHANGE_TYPE.TRANSITION, intended: { toStatus: "Done" } },
    ]);
    assert.equal(state.pending[0].status, "approved");
    assert.equal(deps.recordAppliedWrite.mock.callCount(), 1);
  });
});
