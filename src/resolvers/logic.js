import { ACTOR_TYPE } from "../policy/constants.js";
import { normalizePolicy } from "../policy/defaults.js";

export function extensionIssue(req) {
  const ext = req?.context?.extension || {};
  return {
    issueKey: ext.issue?.key || "",
    projectKey: ext.project?.key || ext.issue?.key?.split("-")[0] || "",
  };
}

export function humanActor(req) {
  const id = req?.context?.accountId || req?.context?.principal?.accountId || "";
  return { id: String(id), type: ACTOR_TYPE.HUMAN };
}

export function shapeIssuePanelData({ issueKey, projectKey, entries, pending, policy, viewer, isAdmin = false }) {
  const list = Array.isArray(pending) ? pending : [];
  return {
    ok: true,
    issueKey,
    projectKey,
    freeze: Boolean(policy?.freeze),
    entries,
    pending: list.filter((item) => item.status === "pending"),
    viewerAccountId: viewer?.id || "",
    isAdmin: Boolean(isAdmin),
  };
}

export function describePolicyChange(before, after) {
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

export function interpretAdminPermissions(body) {
  const perms = body?.permissions || {};
  return Boolean(
    perms.ADMINISTER?.havePermission || perms.ADMINISTER_PROJECTS?.havePermission
  );
}

/**
 * @param {string} projectKey
 * @param {(projectKey: string) => Promise<{ ok: boolean, status?: number, json: () => Promise<any> }>} requestMyPermissions
 */
export async function canAdministerProject(projectKey, requestMyPermissions) {
  if (!projectKey) {
    return { isAdmin: false, error: "No project key is in context." };
  }
  try {
    const response = await requestMyPermissions(projectKey);
    if (!response.ok) {
      return {
        isAdmin: false,
        error: `Could not verify project admin permission (${response.status}).`,
      };
    }
    const body = await response.json();
    return { isAdmin: interpretAdminPermissions(body), error: "" };
  } catch (error) {
    return {
      isAdmin: false,
      error: `Could not verify project admin permission: ${error.message || error}`,
    };
  }
}

export async function getIssuePanelData(req, deps) {
  const { issueKey, projectKey } = extensionIssue(req);
  if (!issueKey) return { ok: false, error: "No issue is in context." };
  const adminCheck = deps.canAdministerProject
    ? deps.canAdministerProject(projectKey)
    : Promise.resolve({ isAdmin: false, error: "" });
  const [entries, pending, policy, admin] = await Promise.all([
    deps.readLog({ projectKey, issueKey, limit: 20 }),
    deps.loadPending(issueKey),
    deps.loadPolicy(projectKey),
    adminCheck,
  ]);
  return shapeIssuePanelData({
    issueKey,
    projectKey,
    entries,
    pending,
    policy,
    viewer: humanActor(req),
    isAdmin: admin.isAdmin,
  });
}

export async function resolvePending(req, deps) {
  const { issueKey, projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!actor.id) return { ok: false, error: "Sign in to approve or reject a change." };
  const pendingId = req.payload?.pendingId;
  // Only a strict boolean true is an approval. "false", 1, or "true" are rejects.
  const approved = req.payload?.approved === true;
  const pendingList = await deps.loadPending(issueKey);
  const pending = pendingList.find((item) => item.id === pendingId);
  if (!pending) return { ok: false, error: "That approval request was not found." };
  const resolvedProjectKey = projectKey || pending.projectKey;
  try {
    const admin = await deps.canAdministerProject(resolvedProjectKey);
    return await deps.resolvePendingRequest({
      pending,
      issueKey,
      projectKey: resolvedProjectKey,
      actor,
      approved,
      isProjectAdmin: admin.isAdmin,
    });
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function withdrawPending(req, deps) {
  const { issueKey, projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!actor.id) return { ok: false, error: "Sign in to withdraw a change." };
  const pendingId = req.payload?.pendingId;
  const pendingList = await deps.loadPending(issueKey);
  const pending = pendingList.find((item) => item.id === pendingId);
  if (!pending) return { ok: false, error: "That approval request was not found." };
  const resolvedProjectKey = projectKey || pending.projectKey;
  try {
    const admin = await deps.canAdministerProject(resolvedProjectKey);
    return await deps.withdrawPendingRequest({
      pending,
      issueKey,
      projectKey: resolvedProjectKey,
      actor,
      isProjectAdmin: admin.isAdmin,
    });
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function getSettingsData(req, deps) {
  const { projectKey } = extensionIssue(req);
  if (!projectKey) return { ok: false, error: "No project is in context." };
  const [policy, audit, admin] = await Promise.all([
    deps.loadPolicy(projectKey),
    deps.loadPolicyAudit(projectKey, 20),
    deps.canAdministerProject(projectKey),
  ]);
  return {
    ok: true,
    projectKey,
    policy,
    audit,
    isAdmin: admin.isAdmin,
    adminCheckError: admin.error || "",
  };
}

export async function saveSettings(req, deps) {
  const { projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!projectKey) return { ok: false, error: "No project is in context." };
  const admin = await deps.canAdministerProject(projectKey);
  if (!admin.isAdmin) {
    return {
      ok: false,
      error: admin.error
        ? `Only a project admin can change the Leashguard policy. ${admin.error}`
        : "Only a project admin can change the Leashguard policy.",
    };
  }
  const current = await deps.loadPolicy(projectKey);
  const next = normalizePolicy({ ...current, ...(req.payload?.policy || {}) });
  await deps.savePolicy(projectKey, next);
  const diff = describePolicyChange(current, next);
  await deps.appendPolicyAudit(projectKey, {
    ts: new Date().toISOString(),
    actorId: actor.id,
    projectKey,
    summary: diff || "Policy saved with no field changes.",
  });
  const audit = await deps.loadPolicyAudit(projectKey, 20);
  return { ok: true, policy: next, audit };
}
