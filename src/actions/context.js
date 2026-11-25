import { ACTOR_TYPE } from "../policy/constants.js";

/**
 * Resolve the actor from the Forge function context (official docs: never
 * trust action inputs for authorization; use context.principal.accountId).
 *
 * Rovo action invocations are treated as agent-initiated. Human approvals
 * go through the issue-panel resolver, which sets actorType to "human".
 */
export function getActor(functionContext, { actorType = ACTOR_TYPE.AGENT } = {}) {
  const id = functionContext?.principal?.accountId || functionContext?.accountId || "unknown";
  return { id: String(id), type: actorType };
}

export function resolveIssueRef(payload) {
  const jira = payload?.context?.jira || {};
  const raw = firstNonEmpty(
    payload?.issueKey,
    payload?.issueId,
    jira.issueKey,
    jira.issueId
  );
  return raw ? String(raw) : "";
}

export function resolveProjectKey(payload, issue) {
  return firstNonEmpty(payload?.projectKey, payload?.context?.jira?.projectKey, issue?.projectKey) || "";
}

export function parseChangeDetails(raw) {
  if (raw == null || raw === "") return {};
  if (typeof raw === "object") {
    return Array.isArray(raw) ? {} : raw;
  }
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return value;
    }
  }
  return "";
}
