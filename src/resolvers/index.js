import ResolverModule from "@forge/resolver";
import api, { route } from "@forge/api";
import { ACTOR_TYPE } from "../policy/constants.js";
import { normalizePolicy } from "../policy/defaults.js";
import { loadPolicy, savePolicy, readLog, loadPending } from "../storage/store.js";
import { appendPolicyAudit, loadPolicyAudit } from "../storage/audit.js";
import { resolvePendingRequest, withdrawPendingRequest } from "../actions/apply-held.js";

// @forge/resolver is CommonJS (exports.default = Resolver). A default ESM import
// of that package, especially when package.json has "type": "module", can leave
// webpack passing the module namespace to `new`, which throws
// "resolver_out_namespaceObject is not a constructor". Unwrap defensively.
const Resolver =
  typeof ResolverModule === "function"
    ? ResolverModule
    : typeof ResolverModule?.default === "function"
      ? ResolverModule.default
      : typeof ResolverModule?.Resolver === "function"
        ? ResolverModule.Resolver
        : null;

if (typeof Resolver !== "function") {
  throw new Error("Leashguard could not load the Forge Resolver constructor.");
}

const resolver = new Resolver();

function extensionIssue(req) {
  const ext = req.context?.extension || {};
  return {
    issueKey: ext.issue?.key || "",
    projectKey: ext.project?.key || ext.issue?.key?.split("-")[0] || "",
  };
}

function humanActor(req) {
  const id = req.context?.accountId || req.context?.principal?.accountId || "";
  return { id: String(id), type: ACTOR_TYPE.HUMAN };
}

resolver.define("getIssuePanelData", async (req) => {
  const { issueKey, projectKey } = extensionIssue(req);
  if (!issueKey) return { ok: false, error: "No issue is in context." };
  const [entries, pending, policy] = await Promise.all([
    readLog({ projectKey, issueKey, limit: 20 }),
    loadPending(issueKey),
    loadPolicy(projectKey),
  ]);
  const viewer = humanActor(req);
  return {
    ok: true,
    issueKey,
    projectKey,
    freeze: Boolean(policy.freeze),
    entries,
    pending: pending.filter((item) => item.status === "pending"),
    viewerAccountId: viewer.id,
  };
});

resolver.define("resolvePending", async (req) => {
  const { issueKey, projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!actor.id) return { ok: false, error: "Sign in to approve or reject a change." };
  const pendingId = req.payload?.pendingId;
  const approved = Boolean(req.payload?.approved);
  const pendingList = await loadPending(issueKey);
  const pending = pendingList.find((item) => item.id === pendingId);
  if (!pending) return { ok: false, error: "That approval request was not found." };
  const resolvedProjectKey = projectKey || pending.projectKey;
  try {
    const admin = await canAdministerProject(resolvedProjectKey);
    const result = await resolvePendingRequest({
      pending,
      issueKey,
      projectKey: resolvedProjectKey,
      actor,
      approved,
      isProjectAdmin: admin.isAdmin,
    });
    return result;
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

resolver.define("withdrawPending", async (req) => {
  const { issueKey, projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!actor.id) return { ok: false, error: "Sign in to withdraw a change." };
  const pendingId = req.payload?.pendingId;
  const pendingList = await loadPending(issueKey);
  const pending = pendingList.find((item) => item.id === pendingId);
  if (!pending) return { ok: false, error: "That approval request was not found." };
  const resolvedProjectKey = projectKey || pending.projectKey;
  try {
    return await withdrawPendingRequest({
      pending,
      issueKey,
      projectKey: resolvedProjectKey,
      actor,
    });
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

resolver.define("getSettingsData", async (req) => {
  const { projectKey } = extensionIssue(req);
  if (!projectKey) return { ok: false, error: "No project is in context." };
  const [policy, audit, admin] = await Promise.all([
    loadPolicy(projectKey),
    loadPolicyAudit(projectKey, 20),
    canAdministerProject(projectKey),
  ]);
  return {
    ok: true,
    projectKey,
    policy,
    audit,
    isAdmin: admin.isAdmin,
    adminCheckError: admin.error || "",
  };
});

resolver.define("saveSettings", async (req) => {
  const { projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!projectKey) return { ok: false, error: "No project is in context." };
  const admin = await canAdministerProject(projectKey);
  if (!admin.isAdmin) {
    return {
      ok: false,
      error: admin.error
        ? `Only a project admin can change the Leashguard policy. ${admin.error}`
        : "Only a project admin can change the Leashguard policy.",
    };
  }
  const current = await loadPolicy(projectKey);
  const next = normalizePolicy({ ...current, ...(req.payload?.policy || {}) });
  await savePolicy(projectKey, next);
  const diff = describePolicyChange(current, next);
  await appendPolicyAudit(projectKey, {
    ts: new Date().toISOString(),
    actorId: actor.id,
    projectKey,
    summary: diff || "Policy saved with no field changes.",
  });
  const audit = await loadPolicyAudit(projectKey, 20);
  return { ok: true, policy: next, audit };
});

async function canAdministerProject(projectKey) {
  if (!projectKey) {
    return { isAdmin: false, error: "No project key is in context." };
  }
  try {
    const permissions = "ADMINISTER,ADMINISTER_PROJECTS";
    const response = await api.asUser().requestJira(
      route`/rest/api/3/mypermissions?permissions=${permissions}&projectKey=${projectKey}`,
      { headers: { Accept: "application/json" } }
    );
    if (!response.ok) {
      return {
        isAdmin: false,
        error: `Could not verify project admin permission (${response.status}).`,
      };
    }
    const body = await response.json();
    const perms = body?.permissions || {};
    const isAdmin = Boolean(
      perms.ADMINISTER?.havePermission || perms.ADMINISTER_PROJECTS?.havePermission
    );
    return { isAdmin, error: "" };
  } catch (error) {
    return {
      isAdmin: false,
      error: `Could not verify project admin permission: ${error.message || error}`,
    };
  }
}

function describePolicyChange(before, after) {
  const fields = [
    "freeze",
    "rateCapPerHour",
    "dailyDoneCap",
    "protectedPriorities",
    "protectedLabels",
    "bulkIssueLimit",
    "bulkWindowMinutes",
    "approverAccountId",
  ];
  const parts = [];
  for (const field of fields) {
    const left = Array.isArray(before[field]) ? before[field].join(",") : String(before[field] ?? "");
    const right = Array.isArray(after[field]) ? after[field].join(",") : String(after[field] ?? "");
    if (left !== right) parts.push(`${field}: ${left} -> ${right}`);
  }
  return parts.join("; ");
}

export const issuePanelHandler = resolver.getDefinitions();
