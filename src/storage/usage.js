import { HOUR_MS } from "../policy/constants.js";

export const USAGE_CAP = 400;

/** UTC calendar date (YYYY-MM-DD) for a timestamp, or "" if it is not a valid time. */
export function utcDay(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/**
 * Derive policy-evaluation counters from stored project and actor write lists.
 */
export function summarizeUsage(project = {}, actor = {}, now) {
  const projectSrc = project && typeof project === "object" ? project : {};
  const actorSrc = actor && typeof actor === "object" ? actor : {};
  const projectWrites = Array.isArray(projectSrc.writes) ? projectSrc.writes : [];
  const actorWrites = Array.isArray(actorSrc.writes) ? actorSrc.writes : [];

  const writesLastHour = projectWrites.filter(
    (w) => now - Number(w.ts) <= HOUR_MS && now >= Number(w.ts)
  ).length;

  const dayStamp = utcDay(now);
  const doneOrClosedToday = projectWrites.filter(
    (w) => w.wasDoneOrClosed && utcDay(Number(w.ts)) === dayStamp && dayStamp !== ""
  ).length;

  const recentWritesByActor = actorWrites.filter((w) => Number.isFinite(Number(w.ts)));

  return { writesLastHour, doneOrClosedToday, recentWritesByActor, projectWrites, actorWrites };
}

export function prependCapped(list, item, cap) {
  return [item, ...(Array.isArray(list) ? list : [])].slice(0, cap);
}

export function mergePendingList(current, request, cap = 20) {
  const list = Array.isArray(current) ? current : [];
  return [request, ...list.filter((item) => item.id !== request.id)].slice(0, cap);
}
