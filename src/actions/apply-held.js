import { CHANGE_TYPE, ACTOR_TYPE, VERDICT, RULE } from "../policy/constants.js";
import { isDoneOrClosedTransition } from "../policy/helpers.js";
import { buildLogEntry } from "../policy/log.js";
import { authorizePendingResolution, APPROVAL_DENY } from "../policy/approval.js";
import { appendLog, loadPolicy, recordAppliedWrite, updatePending } from "../storage/store.js";
import { addIssueComment, assignIssue, editIssueFields, transitionIssue } from "../jira/client.js";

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

/**
 * Human-only path. Records the decision, and on approve applies the held write.
 * An agent cannot call this; the issue-panel resolver always sets actorType human.
 */
export async function resolvePendingRequest({ pending, issueKey, projectKey, actor, approved, isProjectAdmin = false, now = Date.now() }) {
  if (!pending || pending.status !== "pending") {
    throw new Error("That approval request is no longer pending.");
  }
  if (actor.type !== ACTOR_TYPE.HUMAN || !actor.id || actor.id === "unknown") {
    throw new Error("Only a human can approve or reject a held change.");
  }

  const policy = await loadPolicy(projectKey);
  const auth = authorizePendingResolution({
    actorId: actor.id,
    isProjectAdmin: Boolean(isProjectAdmin),
    approverAccountId: policy.approverAccountId,
    requestPrincipalId: pending.actorId,
  });
  if (!auth.allowed) {
    if (auth.reason === APPROVAL_DENY.SELF) {
      const entry = buildLogEntry({
        ts: new Date(now).toISOString(),
        actorId: actor.id,
        actorType: ACTOR_TYPE.HUMAN,
        issueKey,
        projectKey,
        change: pending.change,
        verdict: VERDICT.BLOCK,
        rule: RULE.SELF_APPROVAL,
        reason: "Blocked a self-approval attempt. The request principal cannot approve or reject their own held change.",
        applied: false,
        pendingId: pending.id,
      });
      await appendLog(projectKey, entry, policy.logCap);
    }
    return { ok: false, error: auth.message, blocked: auth.reason, applied: false };
  }

  let applied = false;
  let result = null;
  if (approved) {
    result = await applyWriteForChange(issueKey, pending.change);
    applied = true;
    await recordAppliedWrite({
      projectKey,
      actorId: actor.id,
      issueKey,
      changeType: pending.change?.type,
      wasDoneOrClosed: isDoneOrClosedTransition({ type: pending.change?.type, intended: pending.change?.intended }),
      ts: now,
    });
  }

  const updated = await updatePending(issueKey, pending.id, {
    status: approved ? "approved" : "rejected",
    resolvedAt: new Date(now).toISOString(),
    resolvedBy: actor.id,
    applied,
  });

  const entry = buildLogEntry({
    ts: new Date(now).toISOString(),
    actorId: actor.id,
    actorType: ACTOR_TYPE.HUMAN,
    issueKey,
    projectKey,
    change: pending.change,
    verdict: approved ? VERDICT.ALLOW : VERDICT.BLOCK,
    rule: approved ? "human-approval" : "human-rejection",
    reason: approved
      ? "A human approved the held change and it was applied."
      : "A human rejected the held change. It was not applied.",
    applied,
    pendingId: pending.id,
  });
  await appendLog(projectKey, entry, policy.logCap);
  return { ok: true, approved, applied, pending: updated, result };
}

