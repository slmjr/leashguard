import { ACTOR_TYPE, VERDICT, RULE } from "../policy/constants.js";
import { isDoneOrClosedTransition } from "../policy/helpers.js";
import { buildLogEntry } from "../policy/log.js";
import { authorizePendingResolution, authorizePendingWithdrawal, APPROVAL_DENY } from "../policy/approval.js";

/**
 * Human-only path. Records the decision, and on approve applies the held write
 * via deps.applyWrite. An agent cannot call this; the issue-panel resolver
 * always sets actorType human.
 *
 * deps must provide: loadPolicy, appendLog, updatePending, recordAppliedWrite, applyWrite.
 */
export async function resolvePendingRequest(
  { pending, issueKey, projectKey, actor, approved, isProjectAdmin = false, now = Date.now() },
  deps
) {
  if (!pending || pending.status !== "pending") {
    throw new Error("That approval request is no longer pending.");
  }
  if (actor.type !== ACTOR_TYPE.HUMAN || !actor.id || actor.id === "unknown") {
    throw new Error("Only a human can approve or reject a held change.");
  }

  const policy = await deps.loadPolicy(projectKey);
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
      await deps.appendLog(projectKey, entry, policy.logCap);
    }
    return { ok: false, error: auth.message, blocked: auth.reason, applied: false };
  }

  let applied = false;
  let result = null;
  if (approved) {
    result = await deps.applyWrite(issueKey, pending.change);
    applied = true;
    await deps.recordAppliedWrite({
      projectKey,
      actorId: actor.id,
      issueKey,
      changeType: pending.change?.type,
      wasDoneOrClosed: isDoneOrClosedTransition({ type: pending.change?.type, intended: pending.change?.intended }),
      ts: now,
    });
  }

  const updated = await deps.updatePending(issueKey, pending.id, {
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
  await deps.appendLog(projectKey, entry, policy.logCap);
  return { ok: true, approved, applied, pending: updated, result };
}

/**
 * The request's context principal may withdraw their own pending request.
 * A project admin may withdraw an orphaned request (no actorId). The held
 * change is never applied: deps.applyWrite is not called.
 */
export async function withdrawPendingRequest(
  { pending, issueKey, projectKey, actor, isProjectAdmin = false, now = Date.now() },
  deps
) {
  if (!pending || pending.status !== "pending") {
    throw new Error("That approval request is no longer pending.");
  }
  if (actor.type !== ACTOR_TYPE.HUMAN || !actor.id || actor.id === "unknown") {
    throw new Error("Only a human can withdraw a held change.");
  }

  const auth = authorizePendingWithdrawal({
    actorId: actor.id,
    requestPrincipalId: pending.actorId,
    isProjectAdmin: Boolean(isProjectAdmin),
  });
  if (!auth.allowed) {
    return { ok: false, error: auth.message, blocked: auth.reason, applied: false };
  }

  // Never apply the held change. Do not call deps.applyWrite.
  const policy = await deps.loadPolicy(projectKey);
  const updated = await deps.updatePending(issueKey, pending.id, {
    status: "withdrawn",
    resolvedAt: new Date(now).toISOString(),
    resolvedBy: actor.id,
    applied: false,
  });

  const reason = auth.reason === "project-admin"
    ? "A project admin withdrew an orphaned held request (no requester). The change was not applied."
    : "The requester withdrew their held request. The change was not applied.";
  const entry = buildLogEntry({
    ts: new Date(now).toISOString(),
    actorId: actor.id,
    actorType: ACTOR_TYPE.HUMAN,
    issueKey,
    projectKey,
    change: pending.change,
    verdict: VERDICT.WITHDRAWN,
    rule: RULE.WITHDRAW,
    reason,
    applied: false,
    pendingId: pending.id,
  });
  await deps.appendLog(projectKey, entry, policy.logCap);
  return { ok: true, withdrawn: true, applied: false, pending: updated };
}
