import { kvs } from "@forge/kvs";
import { keys } from "./keys.js";
import { normalizePolicy } from "../policy/defaults.js";
import { DEFAULT_POLICY, HOUR_MS, DAY_MS } from "../policy/constants.js";
import { appendAndCap, filterLog } from "../policy/log.js";

const USAGE_CAP = 400;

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
  const projectWrites = Array.isArray(project.writes) ? project.writes : [];
  const actorWrites = Array.isArray(actor.writes) ? actor.writes : [];

  const writesLastHour = projectWrites.filter((w) => now - Number(w.ts) <= HOUR_MS && now >= Number(w.ts)).length;

  const dayStamp = utcDay(now);
  const doneOrClosedToday = projectWrites.filter(
    (w) => w.wasDoneOrClosed && utcDay(Number(w.ts)) === dayStamp
  ).length;

  const recentWritesByActor = actorWrites.filter((w) => Number.isFinite(Number(w.ts)));

  return { writesLastHour, doneOrClosedToday, recentWritesByActor, projectWrites, actorWrites };
}

export async function recordAppliedWrite({ projectKey, actorId, issueKey, changeType, wasDoneOrClosed, ts }) {
  if (projectKey) {
    const project = (await kvs.get(keys.projectUsage(projectKey))) || {};
    const writes = [{ ts, issueKey, actorId, changeType, wasDoneOrClosed: Boolean(wasDoneOrClosed) }, ...(project.writes || [])].slice(0, USAGE_CAP);
    await kvs.set(keys.projectUsage(projectKey), { writes });
  }
  if (actorId) {
    const actor = (await kvs.get(keys.actorUsage(actorId))) || {};
    const writes = [{ ts, issueKey, projectKey }, ...(actor.writes || [])].slice(0, USAGE_CAP);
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
  const next = [request, ...current.filter((item) => item.id !== request.id)].slice(0, 20);
  await kvs.set(keys.pending(issueKey), next);
  return request;
}

export async function updatePending(issueKey, requestId, patch) {
  const current = await loadPending(issueKey);
  const next = current.map((item) => (item.id === requestId ? { ...item, ...patch } : item));
  await kvs.set(keys.pending(issueKey), next);
  return next.find((item) => item.id === requestId) || null;
}

function utcDay(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}

export { DAY_MS };
