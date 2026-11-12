import { CHANGE_TYPE, DONE_STATUS_NAMES } from "./constants.js";

export function lower(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function isCommentChange(change) {
  return lower(change?.type) === CHANGE_TYPE.COMMENT;
}

export function isTransitionChange(change) {
  return lower(change?.type) === CHANGE_TYPE.TRANSITION;
}

/**
 * A close/done transition is one whose target status name is Done or Closed
 * (case-insensitive), or whose target statusCategory is "done".
 */
export function isDoneOrClosedTransition(change) {
  if (!isTransitionChange(change)) return false;
  const intended = change.intended || {};
  const name = lower(intended.toStatus);
  if (DONE_STATUS_NAMES.includes(name)) return true;
  const category = lower(intended.toStatusCategory || intended.statusCategory);
  return category === "done";
}

export function isProtectedIssue(issue, policy) {
  const priority = String(issue?.priority || "");
  const priorities = (policy.protectedPriorities || []).map(String);
  if (priorities.some((p) => lower(p) === lower(priority) && p !== "")) {
    return true;
  }
  const labels = Array.isArray(issue?.labels) ? issue.labels.map(String) : [];
  const protectedLabels = (policy.protectedLabels || []).map(String);
  return labels.some((label) =>
    protectedLabels.some((p) => lower(p) === lower(label) && p !== "")
  );
}

/**
 * A subtask is "open" unless its status name is Done/Closed or its
 * statusCategory is "done".
 */
export function hasOpenSubtasks(issue) {
  const subtasks = Array.isArray(issue?.subtasks) ? issue.subtasks : [];
  return subtasks.some((sub) => {
    const name = lower(sub?.status);
    if (DONE_STATUS_NAMES.includes(name)) return false;
    const category = lower(sub?.statusCategory);
    if (category === "done") return false;
    return true;
  });
}

export function uniqueIssueCount(writes, currentIssueKey) {
  const keys = new Set();
  for (const write of writes || []) {
    if (write?.issueKey) keys.add(String(write.issueKey));
  }
  if (currentIssueKey) keys.add(String(currentIssueKey));
  return keys.size;
}
