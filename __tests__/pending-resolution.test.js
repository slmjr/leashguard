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

describe("resolvePendingRequest additional cases", () => {
  it("rejects a held change without applying the write", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await resolvePendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(APPROVER),
        approved: false,
        isProjectAdmin: false,
        now: Date.parse("2026-11-12T01:00:00.000Z"),
      },
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.approved, false);
    assert.equal(result.applied, false);
    assert.equal(state.pending[0].status, "rejected");
    assert.equal(state.log[0].verdict, VERDICT.BLOCK);
    assert.equal(state.log[0].rule, "human-rejection");
    assert.equal(applyWrite.mock.callCount(), 0);
    assert.equal(deps.recordAppliedWrite.mock.callCount(), 0);
  });

  it("rejects a non-admin, non-approver without changing the pending request", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await resolvePendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human("random-user"),
        approved: true,
        isProjectAdmin: false,
      },
      deps
    );
    assert.equal(result.ok, false);
    assert.equal(result.blocked, "unauthorized");
    assert.equal(state.pending[0].status, "pending");
    assert.equal(state.log.length, 0);
    assert.equal(applyWrite.mock.callCount(), 0);
  });

  it("throws when the request is no longer pending", async () => {
    const { deps } = memoryDeps();
    await assert.rejects(
      () => resolvePendingRequest(
        {
          pending: heldRequest({ status: "approved" }),
          issueKey: "LG-9",
          projectKey: "LG",
          actor: human(APPROVER),
          approved: true,
        },
        deps
      ),
      /no longer pending/
    );
  });

  it("throws when the actor is an agent or has no id", async () => {
    const { deps } = memoryDeps();
    await assert.rejects(
      () => resolvePendingRequest(
        {
          pending: heldRequest(),
          issueKey: "LG-9",
          projectKey: "LG",
          actor: { id: APPROVER, type: ACTOR_TYPE.AGENT },
          approved: true,
        },
        deps
      ),
      /Only a human can approve/
    );
    await assert.rejects(
      () => resolvePendingRequest(
        {
          pending: heldRequest(),
          issueKey: "LG-9",
          projectKey: "LG",
          actor: { id: "unknown", type: ACTOR_TYPE.HUMAN },
          approved: true,
        },
        deps
      ),
      /Only a human can approve/
    );
  });

  it("leaves the request pending when applyWrite throws", async () => {
    const { state, deps } = memoryDeps({
      applyWrite: async () => {
        throw new Error("transition gone");
      },
    });
    await assert.rejects(
      () => resolvePendingRequest(
        {
          pending: heldRequest(),
          issueKey: "LG-9",
          projectKey: "LG",
          actor: human(APPROVER),
          approved: true,
        },
        deps
      ),
      /transition gone/
    );
    assert.equal(state.pending[0].status, "pending");
    assert.equal(deps.recordAppliedWrite.mock.callCount(), 0);
  });

  it("lets a project admin approve when no approver is configured", async () => {
    const { state, deps } = memoryDeps();
    state.policy.approverAccountId = "";
    const result = await resolvePendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(ADMIN),
        approved: true,
        isProjectAdmin: true,
      },
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.applied, true);
    assert.equal(state.pending[0].status, "approved");
  });
});

describe("withdrawPendingRequest additional cases", () => {
  it("throws when the request is no longer pending", async () => {
    const { deps } = memoryDeps();
    await assert.rejects(
      () => withdrawPendingRequest(
        {
          pending: heldRequest({ status: "withdrawn" }),
          issueKey: "LG-9",
          projectKey: "LG",
          actor: human(PRINCIPAL),
        },
        deps
      ),
      /no longer pending/
    );
  });

  it("throws when the actor is not a human with a real id", async () => {
    const { deps } = memoryDeps();
    await assert.rejects(
      () => withdrawPendingRequest(
        {
          pending: heldRequest(),
          issueKey: "LG-9",
          projectKey: "LG",
          actor: { id: PRINCIPAL, type: ACTOR_TYPE.AGENT },
        },
        deps
      ),
      /Only a human can withdraw/
    );
  });

  it("lets a project admin withdraw an orphaned request and does not apply the write", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await withdrawPendingRequest(
      {
        pending: heldRequest({ actorId: "" }),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(ADMIN),
        isProjectAdmin: true,
        now: Date.parse("2026-11-12T01:00:00.000Z"),
      },
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.withdrawn, true);
    assert.equal(result.applied, false);
    assert.equal(state.pending[0].status, "withdrawn");
    assert.equal(state.log[0].verdict, VERDICT.WITHDRAWN);
    assert.equal(state.log[0].actorId, ADMIN);
    assert.match(state.log[0].reason, /orphaned/i);
    assert.equal(applyWrite.mock.callCount(), 0);
  });

  it("does not let a project admin withdraw a request that still has a requester", async () => {
    const { state, applyWrite, deps } = memoryDeps();
    const result = await withdrawPendingRequest(
      {
        pending: heldRequest(),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human(ADMIN),
        isProjectAdmin: true,
      },
      deps
    );
    assert.equal(result.ok, false);
    assert.equal(result.blocked, "unauthorized");
    assert.equal(state.pending[0].status, "pending");
    assert.equal(applyWrite.mock.callCount(), 0);
  });

  it("does not let a non-admin withdraw an orphaned request", async () => {
    const { state, deps } = memoryDeps();
    const result = await withdrawPendingRequest(
      {
        pending: heldRequest({ actorId: "" }),
        issueKey: "LG-9",
        projectKey: "LG",
        actor: human("random-user"),
        isProjectAdmin: false,
      },
      deps
    );
    assert.equal(result.ok, false);
    assert.equal(result.blocked, "unauthorized");
    assert.equal(state.pending[0].status, "pending");
  });
});
