import { CHANGE_TYPE } from "../policy/constants.js";
import { appendLog, loadPolicy, recordAppliedWrite, updatePending } from "../storage/store.js";
import { addIssueComment, assignIssue, editIssueFields, transitionIssue } from "../jira/client.js";
import {
  resolvePendingRequest as resolvePendingRequestCore,
  withdrawPendingRequest as withdrawPendingRequestCore,
} from "./pending-resolution.js";

export async function applyWriteForChange(issueKey, change) {
  const type = change?.type;
  const intended = change?.intended || {};
  if (type === CHANGE_TYPE.TRANSITION) {
    if (!intended.toStatus) throw new Error("The held change is missing toStatus.");
    return transitionIssue(issueKey, intended.toStatus);
  }
  if (type === CHANGE_TYPE.ASSIGN) {
    if (!intended.assignee) throw new Error("The held change is missing an assignee.");
    return assignIssue(issueKey, intended.assignee);
  }
  if (type === CHANGE_TYPE.EDIT_FIELDS) {
    return editIssueFields(issueKey, intended);
  }
  if (type === CHANGE_TYPE.COMMENT) {
    if (!intended.comment) throw new Error("The held change is missing comment text.");
    return addIssueComment(issueKey, intended.comment);
  }
  throw new Error(`Unsupported held change type: ${type || "unknown"}.`);
}

function defaultDeps() {
  return {
    loadPolicy,
    appendLog,
    updatePending,
    recordAppliedWrite,
    applyWrite: applyWriteForChange,
  };
}

export async function resolvePendingRequest(input) {
  return resolvePendingRequestCore(input, defaultDeps());
}

export async function withdrawPendingRequest(input) {
  return withdrawPendingRequestCore(input, defaultDeps());
}
