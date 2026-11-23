import { CHANGE_TYPE } from "../policy/constants.js";
import { appendLog, loadPolicy, recordAppliedWrite, updatePending } from "../storage/store.js";
import { addIssueComment, assignIssue, editIssueFields, transitionIssue } from "../jira/client.js";
import {
  resolvePendingRequest as resolvePendingRequestCore,
  withdrawPendingRequest as withdrawPendingRequestCore,
} from "./pending-resolution.js";

/**
 * Validate a held change and describe the Jira write it requires.
 * Throws on a missing field or unsupported type. Does not call Jira.
 */
export function planHeldWrite(change) {
  const type = change?.type;
  const intended = change?.intended || {};
  if (type === CHANGE_TYPE.TRANSITION) {
    if (!intended.toStatus) throw new Error("The held change is missing toStatus.");
    return { type, intended };
  }
  if (type === CHANGE_TYPE.ASSIGN) {
    if (!intended.assignee) throw new Error("The held change is missing an assignee.");
    return { type, intended };
  }
  if (type === CHANGE_TYPE.EDIT_FIELDS) {
    return { type, intended };
  }
  if (type === CHANGE_TYPE.COMMENT) {
    if (!intended.comment) throw new Error("The held change is missing comment text.");
    return { type, intended };
  }
  throw new Error(`Unsupported held change type: ${type || "unknown"}.`);
}

const defaultClients = {
  transitionIssue,
  assignIssue,
  editIssueFields,
  addIssueComment,
};

export async function applyWriteForChange(issueKey, change, clients = defaultClients) {
  const { type, intended } = planHeldWrite(change);
  if (type === CHANGE_TYPE.TRANSITION) {
    return clients.transitionIssue(issueKey, intended.toStatus);
  }
  if (type === CHANGE_TYPE.ASSIGN) {
    return clients.assignIssue(issueKey, intended.assignee);
  }
  if (type === CHANGE_TYPE.EDIT_FIELDS) {
    return clients.editIssueFields(issueKey, intended);
  }
  if (type === CHANGE_TYPE.COMMENT) {
    return clients.addIssueComment(issueKey, intended.comment);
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
