import { kvs } from "@forge/kvs";
import { keys } from "./keys.js";
import { USAGE_CAP, mergePendingList, prependCapped, summarizeUsage } from "./usage.js";
import { normalizePolicy } from "../policy/defaults.js";
import { DEFAULT_POLICY } from "../policy/constants.js";
import { appendAndCap, filterLog } from "../policy/log.js";

export async function loadPolicy(projectKey) {
  if (!projectKey) return normalizePolicy(DEFAULT_POLICY);
  const stored = await kvs.get(keys.policy(projectKey));
  return normalizePolicy(stored);
}

export async function savePolicy(projectKey, policy) {
  const value = normalizePolicy(policy);
  await kvs.set(keys.policy(projectKey), value);
  return value;
}

export async function loadLog(projectKey) {
  if (!projectKey) return [];
  const stored = await kvs.get(keys.log(projectKey));
  return Array.isArray(stored) ? stored : [];
}

export async function appendLog(projectKey, entry, logCap) {
  const current = await loadLog(projectKey);
  const next = appendAndCap(current, entry, { cap: logCap || DEFAULT_POLICY.logCap });
  await kvs.set(keys.log(projectKey), next);
  return next;
}

export async function readLog({ projectKey, issueKey, limit }) {
  if (!projectKey && !issueKey) return [];
  // When only an issue key is given, the caller should pass projectKey from the fetched issue.
  const entries = projectKey ? await loadLog(projectKey) : [];
  return filterLog(entries, { projectKey, issueKey, limit });
}

export async function loadUsage(projectKey, actorId, now) {
  const project = projectKey ? (await kvs.get(keys.projectUsage(projectKey))) || {} : {};
  const actor = actorId ? (await kvs.get(keys.actorUsage(actorId))) || {} : {};
  return summarizeUsage(project, actor, now);
}

export async function recordAppliedWrite({ projectKey, actorId, issueKey, changeType, wasDoneOrClosed, ts }) {
  if (projectKey) {
    const project = (await kvs.get(keys.projectUsage(projectKey))) || {};
    const writes = prependCapped(
      project.writes,
      { ts, issueKey, actorId, changeType, wasDoneOrClosed: Boolean(wasDoneOrClosed) },
      USAGE_CAP
    );
    await kvs.set(keys.projectUsage(projectKey), { writes });
  }
  if (actorId) {
    const actor = (await kvs.get(keys.actorUsage(actorId))) || {};
    const writes = prependCapped(actor.writes, { ts, issueKey, projectKey }, USAGE_CAP);
    await kvs.set(keys.actorUsage(actorId), { writes });
  }
}

export async function loadPending(issueKey) {
  if (!issueKey) return [];
  const stored = await kvs.get(keys.pending(issueKey));
  return Array.isArray(stored) ? stored : [];
}

export async function savePending(issueKey, request) {
  const current = await loadPending(issueKey);
  const next = mergePendingList(current, request, 20);
  await kvs.set(keys.pending(issueKey), next);
  return request;
}

export async function updatePending(issueKey, requestId, patch) {
  const current = await loadPending(issueKey);
  const next = current.map((item) => (item.id === requestId ? { ...item, ...patch } : item));
  await kvs.set(keys.pending(issueKey), next);
  return next.find((item) => item.id === requestId) || null;
}
