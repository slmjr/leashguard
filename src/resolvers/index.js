import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { ACTOR_TYPE } from "../policy/constants.js";
import { normalizePolicy } from "../policy/defaults.js";
import { loadPolicy, savePolicy, readLog, loadPending } from "../storage/store.js";
import { appendPolicyAudit, loadPolicyAudit } from "../storage/audit.js";
import { resolvePendingRequest } from "../actions/apply-held.js";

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
  return {
    ok: true,
    issueKey,
    projectKey,
    freeze: Boolean(policy.freeze),
    entries,
    pending: pending.filter((item) => item.status === "pending"),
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
  try {
    const result = await resolvePendingRequest({
      pending,
      issueKey,
      projectKey: projectKey || pending.projectKey,
      actor,
      approved,
    });
    return result;
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

resolver.define("getSettingsData", async (req) => {
  const { projectKey } = extensionIssue(req);
  if (!projectKey) return { ok: false, error: "No project is in context." };
  const [policy, audit, isAdmin] = await Promise.all([
    loadPolicy(projectKey),
    loadPolicyAudit(projectKey, 20),
    canAdministerProject(projectKey),
  ]);
  return { ok: true, projectKey, policy, audit, isAdmin };
});

resolver.define("saveSettings", async (req) => {
  const { projectKey } = extensionIssue(req);
  const actor = humanActor(req);
  if (!projectKey) return { ok: false, error: "No project is in context." };
  if (!(await canAdministerProject(projectKey))) {
    return { ok: false, error: "Only a project admin can change the Leashguard policy." };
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
  try {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/mypermissions?permissions=ADMINISTER_PROJECTS&projectKey=${projectKey}`,
      { headers: { Accept: "application/json" } }
    );
    const body = await response.json();
    return Boolean(body?.permissions?.ADMINISTER_PROJECTS?.havePermission);
  } catch {
    return false;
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
