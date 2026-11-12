import { LOG_CAP_DEFAULT, LOG_VALUE_BUDGET_BYTES, VERDICT } from "./constants.js";

/**
 * Build a compact decision-log entry (SPEC.md §4: time, actor, intended change,
 * verdict, rule). Extra fields are kept small for the KVS 240 KiB cap.
 */
export function buildLogEntry({
  ts,
  actorId,
  actorType,
  issueKey,
  projectKey,
  change,
  verdict,
  rule,
  reason,
  applied = false,
  pendingId = null,
} = {}) {
  const intended = change?.intended && typeof change.intended === "object" ? change.intended : {};
  return {
    ts: ts || new Date().toISOString(),
    actorId: actorId ? String(actorId) : "",
    actorType: actorType ? String(actorType) : "",
    issueKey: issueKey ? String(issueKey) : "",
    projectKey: projectKey ? String(projectKey) : "",
    change: {
      type: change?.type ? String(change.type) : "",
      intended: compactIntended(intended),
    },
    verdict: verdict || VERDICT.ALLOW,
    rule: rule ? String(rule) : "",
    reason: reason ? String(reason) : "",
    applied: Boolean(applied),
    pendingId: pendingId ? String(pendingId) : null,
  };
}

function compactIntended(intended) {
  const out = {};
  for (const [key, value] of Object.entries(intended)) {
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = typeof value === "string" && value.length > 200 ? `${value.slice(0, 197)}...` : value;
    } else if (Array.isArray(value)) {
      out[key] = value.slice(0, 20).map(String);
    }
  }
  return out;
}

/**
 * Prepend an entry and cap by count (default 500) and serialized size so the
 * KVS value stays under 240 KiB.
 */
export function appendAndCap(entries, entry, { cap = LOG_CAP_DEFAULT, budgetBytes = LOG_VALUE_BUDGET_BYTES } = {}) {
  const next = [entry, ...(Array.isArray(entries) ? entries : [])];
  const limited = next.slice(0, Math.max(1, cap));
  while (limited.length > 1 && utf8Bytes(JSON.stringify(limited)) > budgetBytes) {
    limited.pop();
  }
  return limited;
}

export function filterLog(entries, { issueKey, projectKey, limit = 20 } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const filtered = list.filter((entry) => {
    if (issueKey && String(entry.issueKey) !== String(issueKey)) return false;
    if (projectKey && String(entry.projectKey) !== String(projectKey)) return false;
    return true;
  });
  const n = Number(limit);
  const size = Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 100) : 20;
  return filtered.slice(0, size);
}

function utf8Bytes(text) {
  return new TextEncoder().encode(text).length;
}
