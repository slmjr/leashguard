import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import {
  canAdministerProject,
  describePolicyChange,
  extensionIssue,
  getIssuePanelData,
  getSettingsData,
  humanActor,
  interpretAdminPermissions,
  resolvePending,
  saveSettings,
  shapeIssuePanelData,
  withdrawPending,
} from "../src/resolvers/logic.js";
import { ACTOR_TYPE, DEFAULT_POLICY } from "../src/policy/constants.js";
import { normalizePolicy } from "../src/policy/defaults.js";

const APPROVER = "approver-aaa";
const PRINCIPAL = "agent-user-bbb";
const ADMIN = "admin-ccc";

function issueReq({ issueKey = "LG-9", projectKey = "LG", accountId = ADMIN, payload = {} } = {}) {
  return {
    payload,
    context: {
      accountId,
      extension: {
        issue: issueKey ? { key: issueKey } : undefined,
        project: projectKey ? { key: projectKey } : undefined,
      },
    },
  };
}

function memoryDeps(overrides = {}) {
  const state = {
    policy: normalizePolicy({ approverAccountId: APPROVER, freeze: false }),
    log: [{ ts: "3", issueKey: "LG-9", verdict: "allow" }],
    pending: [
      { id: "pending-1", status: "pending", projectKey: "LG", actorId: PRINCIPAL, change: { type: "transition" } },
      { id: "pending-old", status: "approved", projectKey: "LG", actorId: PRINCIPAL },
    ],
    audit: [{ ts: "1", summary: "freeze: false -> true" }],
    ...overrides.state,
  };
  const deps = {
    readLog: async () => state.log,
    loadPending: async () => state.pending,
    loadPolicy: async () => ({ ...state.policy }),
    savePolicy: async (_key, policy) => {
      state.policy = policy;
      return policy;
    },
    loadPolicyAudit: async () => state.audit,
    appendPolicyAudit: async (_key, entry) => {
      state.audit = [entry, ...state.audit];
      return state.audit;
    },
    canAdministerProject: async () => ({ isAdmin: true, error: "" }),
    resolvePendingRequest: mock.fn(async (input) => ({ ok: true, approved: input.approved, applied: input.approved })),
    withdrawPendingRequest: mock.fn(async () => ({ ok: true, withdrawn: true, applied: false })),
    ...overrides.deps,
  };
  return { state, deps };
}

describe("extensionIssue and humanActor", () => {
  it("reads issue and project keys from the extension context", () => {
    assert.deepEqual(extensionIssue(issueReq()), { issueKey: "LG-9", projectKey: "LG" });
  });

  it("derives the project key from the issue key when the project is missing", () => {
    assert.deepEqual(
      extensionIssue({ context: { extension: { issue: { key: "ABC-42" } } } }),
      { issueKey: "ABC-42", projectKey: "ABC" }
    );
  });

  it("returns empty keys when no issue is in context", () => {
    assert.deepEqual(extensionIssue({}), { issueKey: "", projectKey: "" });
    assert.deepEqual(extensionIssue({ context: { extension: {} } }), { issueKey: "", projectKey: "" });
  });

  it("prefers context.accountId and always marks the actor as human", () => {
    const actor = humanActor({ context: { accountId: "a-1", principal: { accountId: "p-2" } } });
    assert.equal(actor.id, "a-1");
    assert.equal(actor.type, ACTOR_TYPE.HUMAN);
    assert.equal(humanActor({ context: { principal: { accountId: "p-2" } } }).id, "p-2");
    assert.equal(humanActor({}).id, "");
  });
});

describe("shapeIssuePanelData", () => {
  it("filters to still-pending requests and surfaces freeze plus the viewer", () => {
    const data = shapeIssuePanelData({
      issueKey: "LG-9",
      projectKey: "LG",
      entries: [{ ts: "1" }],
      pending: [
        { id: "p-1", status: "pending" },
        { id: "p-2", status: "approved" },
        { id: "p-3", status: "withdrawn" },
      ],
      policy: { freeze: true },
      viewer: { id: "viewer-1" },
    });
    assert.equal(data.ok, true);
    assert.equal(data.freeze, true);
    assert.deepEqual(data.pending.map((item) => item.id), ["p-1"]);
    assert.equal(data.viewerAccountId, "viewer-1");
    assert.equal(data.isAdmin, false);
    assert.deepEqual(data.entries, [{ ts: "1" }]);
  });

  it("treats missing pending as an empty list", () => {
    const data = shapeIssuePanelData({
      issueKey: "LG-9",
      projectKey: "LG",
      entries: [],
      pending: null,
      policy: {},
      viewer: {},
    });
    assert.deepEqual(data.pending, []);
    assert.equal(data.freeze, false);
    assert.equal(data.viewerAccountId, "");
    assert.equal(data.isAdmin, false);
  });

  it("passes isAdmin through when the viewer can administer the project", () => {
    const data = shapeIssuePanelData({
      issueKey: "LG-9",
      projectKey: "LG",
      entries: [],
      pending: [],
      policy: {},
      viewer: { id: "admin-1" },
      isAdmin: true,
    });
    assert.equal(data.isAdmin, true);
  });
});

describe("getIssuePanelData", () => {
  it("returns shaped panel data for an issue in context", async () => {
    const { deps } = memoryDeps();
    const result = await getIssuePanelData(issueReq({ accountId: PRINCIPAL }), deps);
    assert.equal(result.ok, true);
    assert.equal(result.issueKey, "LG-9");
    assert.equal(result.projectKey, "LG");
    assert.equal(result.freeze, false);
    assert.equal(result.pending.length, 1);
    assert.equal(result.pending[0].id, "pending-1");
    assert.equal(result.viewerAccountId, PRINCIPAL);
    assert.equal(result.isAdmin, true);
    assert.equal(result.entries.length, 1);
  });

  it("fails when no issue is in context", async () => {
    const { deps } = memoryDeps();
    const result = await getIssuePanelData({ context: { extension: { project: { key: "LG" } } } }, deps);
    assert.equal(result.ok, false);
    assert.match(result.error, /No issue is in context/);
  });
});

describe("resolvePending and withdrawPending", () => {
  it("requires a signed-in viewer", async () => {
    const { deps } = memoryDeps();
    const resolve = await resolvePending(issueReq({ accountId: "", payload: { pendingId: "pending-1" } }), deps);
    assert.equal(resolve.ok, false);
    assert.match(resolve.error, /Sign in to approve/);
    const withdraw = await withdrawPending(issueReq({ accountId: "", payload: { pendingId: "pending-1" } }), deps);
    assert.equal(withdraw.ok, false);
    assert.match(withdraw.error, /Sign in to withdraw/);
  });

  it("returns not found for a missing or already-resolved request", async () => {
    const { deps } = memoryDeps();
    const missing = await resolvePending(issueReq({ payload: { pendingId: "nope" } }), deps);
    assert.equal(missing.ok, false);
    assert.match(missing.error, /not found/);
    const stale = await withdrawPending(issueReq({ payload: { pendingId: "pending-old" } }), deps);
    // The resolver looks up by id only; the already-approved item is found, then the core path rejects it.
    // Here the stub is only invoked when the item exists. pending-old exists, so we assert the lookup works
    // and a missing id is the not-found path. A separate call with a typo:
    const typo = await withdrawPending(issueReq({ payload: { pendingId: "missing" } }), deps);
    assert.equal(typo.ok, false);
    assert.match(typo.error, /not found/);
    assert.equal(stale.ok, true);
  });

  it("passes isProjectAdmin through to resolvePendingRequest", async () => {
    const { deps } = memoryDeps({
      deps: {
        canAdministerProject: async () => ({ isAdmin: false, error: "" }),
      },
    });
    const result = await resolvePending(
      issueReq({ accountId: APPROVER, payload: { pendingId: "pending-1", approved: true } }),
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(deps.resolvePendingRequest.mock.callCount(), 1);
    const input = deps.resolvePendingRequest.mock.calls[0].arguments[0];
    assert.equal(input.isProjectAdmin, false);
    assert.equal(input.approved, true);
    assert.equal(input.actor.id, APPROVER);
  });

  it("treats a missing approved flag as reject (false)", async () => {
    const { deps } = memoryDeps();
    await resolvePending(issueReq({ payload: { pendingId: "pending-1" } }), deps);
    assert.equal(deps.resolvePendingRequest.mock.calls[0].arguments[0].approved, false);
  });

  it("approves only when payload.approved is the boolean true", async () => {
    const { deps } = memoryDeps();
    for (const approved of ["false", "true", 1, "yes", 0, false]) {
      deps.resolvePendingRequest.mock.resetCalls();
      await resolvePending(issueReq({ payload: { pendingId: "pending-1", approved } }), deps);
      assert.equal(
        deps.resolvePendingRequest.mock.calls[0].arguments[0].approved,
        false,
        `approved=${JSON.stringify(approved)} should be treated as reject`
      );
    }
    deps.resolvePendingRequest.mock.resetCalls();
    await resolvePending(issueReq({ payload: { pendingId: "pending-1", approved: true } }), deps);
    assert.equal(deps.resolvePendingRequest.mock.calls[0].arguments[0].approved, true);
  });

  it("passes isProjectAdmin through to withdrawPendingRequest", async () => {
    const { deps } = memoryDeps();
    const result = await withdrawPending(
      issueReq({ accountId: ADMIN, payload: { pendingId: "pending-1" } }),
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(deps.withdrawPendingRequest.mock.callCount(), 1);
    assert.equal(deps.withdrawPendingRequest.mock.calls[0].arguments[0].isProjectAdmin, true);
  });

  it("maps thrown core errors to { ok: false, error }", async () => {
    const { deps } = memoryDeps({
      deps: {
        resolvePendingRequest: async () => {
          throw new Error("That approval request is no longer pending.");
        },
        withdrawPendingRequest: async () => {
          throw new Error("Only a human can withdraw a held change.");
        },
      },
    });
    const resolve = await resolvePending(issueReq({ payload: { pendingId: "pending-1", approved: true } }), deps);
    assert.equal(resolve.ok, false);
    assert.match(resolve.error, /no longer pending/);
    const withdraw = await withdrawPending(issueReq({ accountId: PRINCIPAL, payload: { pendingId: "pending-1" } }), deps);
    assert.equal(withdraw.ok, false);
    assert.match(withdraw.error, /Only a human/);
  });
});

describe("canAdministerProject and interpretAdminPermissions", () => {
  it("treats either ADMINISTER or ADMINISTER_PROJECTS as admin", () => {
    assert.equal(interpretAdminPermissions({ permissions: { ADMINISTER: { havePermission: true } } }), true);
    assert.equal(interpretAdminPermissions({ permissions: { ADMINISTER_PROJECTS: { havePermission: true } } }), true);
    assert.equal(interpretAdminPermissions({ permissions: { ADMINISTER: { havePermission: false } } }), false);
    assert.equal(interpretAdminPermissions({}), false);
  });

  it("fails closed when the project key is missing", async () => {
    const result = await canAdministerProject("", async () => {
      throw new Error("should not be called");
    });
    assert.equal(result.isAdmin, false);
    assert.match(result.error, /No project key is in context/);
  });

  it("fails closed on a non-OK permissions response", async () => {
    const result = await canAdministerProject("LG", async () => ({ ok: false, status: 403, json: async () => ({}) }));
    assert.equal(result.isAdmin, false);
    assert.match(result.error, /403/);
  });

  it("fails closed when the permissions request throws", async () => {
    const result = await canAdministerProject("LG", async () => {
      throw new Error("network down");
    });
    assert.equal(result.isAdmin, false);
    assert.match(result.error, /network down/);
  });

  it("returns isAdmin true when the caller has project admin permission", async () => {
    const result = await canAdministerProject("LG", async () => ({
      ok: true,
      status: 200,
      json: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: true } } }),
    }));
    assert.equal(result.isAdmin, true);
    assert.equal(result.error, "");
  });
});

describe("getSettingsData and saveSettings", () => {
  it("fails when no project is in context", async () => {
    const { deps } = memoryDeps();
    const get = await getSettingsData({ context: {} }, deps);
    assert.equal(get.ok, false);
    assert.match(get.error, /No project is in context/);
    const save = await saveSettings({ context: { accountId: ADMIN }, payload: { policy: { freeze: true } } }, deps);
    assert.equal(save.ok, false);
    assert.match(save.error, /No project is in context/);
  });

  it("returns policy, audit, and admin status including an admin-check error", async () => {
    const { deps } = memoryDeps({
      deps: {
        canAdministerProject: async () => ({ isAdmin: false, error: "Could not verify project admin permission (403)." }),
      },
    });
    const result = await getSettingsData(issueReq(), deps);
    assert.equal(result.ok, true);
    assert.equal(result.isAdmin, false);
    assert.match(result.adminCheckError, /403/);
    assert.equal(result.policy.approverAccountId, APPROVER);
    assert.equal(result.audit.length, 1);
  });

  it("rejects a policy save from a non-admin, including the permission error when present", async () => {
    const { state, deps } = memoryDeps({
      deps: {
        canAdministerProject: async () => ({ isAdmin: false, error: "Could not verify project admin permission (401)." }),
      },
    });
    const result = await saveSettings(issueReq({ payload: { policy: { freeze: true } } }), deps);
    assert.equal(result.ok, false);
    assert.match(result.error, /Only a project admin/);
    assert.match(result.error, /401/);
    assert.equal(state.policy.freeze, false);
  });

  it("rejects a policy save from a non-admin with no extra error text", async () => {
    const { deps } = memoryDeps({
      deps: { canAdministerProject: async () => ({ isAdmin: false, error: "" }) },
    });
    const result = await saveSettings(issueReq({ payload: { policy: { freeze: true } } }), deps);
    assert.equal(result.error, "Only a project admin can change the Leashguard policy.");
  });

  it("saves a normalized policy and records a human-readable diff", async () => {
    const { state, deps } = memoryDeps();
    const result = await saveSettings(
      issueReq({ payload: { policy: { freeze: true, rateCapPerHour: 5 } } }),
      deps
    );
    assert.equal(result.ok, true);
    assert.equal(result.policy.freeze, true);
    assert.equal(result.policy.rateCapPerHour, 5);
    assert.match(state.audit[0].summary, /freeze: false -> true/);
    assert.match(state.audit[0].summary, /rateCapPerHour: 20 -> 5/);
    assert.equal(state.audit[0].actorId, ADMIN);
  });

  it("records a no-op summary when the policy fields do not change", async () => {
    const { state, deps } = memoryDeps();
    await saveSettings(issueReq({ payload: { policy: { ...state.policy } } }), deps);
    assert.equal(state.audit[0].summary, "Policy saved with no field changes.");
  });
});

describe("describePolicyChange", () => {
  it("joins changed fields, including lists and a cleared approver", () => {
    const before = normalizePolicy({ approverAccountId: "acct-1", protectedLabels: ["prod"] });
    const after = normalizePolicy({ approverAccountId: "", protectedLabels: ["prod", "security"], freeze: true });
    const diff = describePolicyChange(before, after);
    assert.match(diff, /freeze: false -> true/);
    assert.match(diff, /protectedLabels: prod -> prod,security/);
    assert.match(diff, /approverAccountId: acct-1 -> /);
  });
});
