import { evaluate } from "../policy/evaluate.js";
import { buildLogEntry } from "../policy/log.js";
import { VERDICT, ACTOR_TYPE } from "../policy/constants.js";
import { isDoneOrClosedTransition } from "../policy/helpers.js";
import { appendLog, loadPolicy, loadUsage, recordAppliedWrite, savePending } from "../storage/store.js";
import { fetchIssue } from "../jira/client.js";
import { getActor, newId, resolveIssueRef, resolveProjectKey } from "./context.js";

/**
 * Shared path for every guarded write: load issue + policy, evaluate in code,
 * log the decision, and only then apply the write on an allow verdict.
 */
export async function runGuardedWrite({ payload, context, changeType, intendedFrom, applyWrite, actorType = ACTOR_TYPE.AGENT }) {
  const issueRef = resolveIssueRef(payload);
  if (!issueRef) {
    return fail("Provide an issue key (or run this from a Jira issue view).");
  }

  let issue;
  try {
    issue = await fetchIssue(issueRef);
  } catch (error) {
    return fail(`Could not load issue ${issueRef}: ${error.message}`);
  }

  const projectKey = resolveProjectKey(payload, issue);
  const actor = getActor(context, { actorType });
  const now = Date.now();
  const policy = await loadPolicy(projectKey);
  const usage = await loadUsage(projectKey, actor.id, now);
  const intended = intendedFrom(payload, issue) || {};
  const change = {
    type: changeType,
    issueKey: issue.key,
    projectKey,
    issue,
    intended,
  };

  const decision = evaluate({ policy, change, actor, usage, now });
  const pendingId = decision.verdict === VERDICT.HOLD ? newId("pending") : null;

  if (decision.verdict === VERDICT.HOLD) {
    await savePending(issue.key, {
      id: pendingId,
      issueKey: issue.key,
      projectKey,
      change: { type: changeType, intended },
      actorId: actor.id,
      actorType: actor.type,
      createdAt: new Date(now).toISOString(),
      status: "pending",
      decision,
    });
  }

  let applied = false;
  let writeResult = null;
  if (decision.verdict === VERDICT.ALLOW) {
    try {
      writeResult = await applyWrite(issue, intended);
      applied = true;
      await recordAppliedWrite({
        projectKey,
        actorId: actor.id,
        issueKey: issue.key,
        changeType,
        wasDoneOrClosed: isDoneOrClosedTransition(change),
        ts: now,
      });
    } catch (error) {
      const entry = buildLogEntry({
        ts: new Date(now).toISOString(),
        actorId: actor.id,
        actorType: actor.type,
        issueKey: issue.key,
        projectKey,
        change,
        verdict: decision.verdict,
        rule: decision.rule,
        reason: decision.reason,
        applied: false,
      });
      await appendLog(projectKey, entry, policy.logCap);
      return fail(`Policy allowed the change, but Jira did not apply it: ${error.message}`, {
        ...decision,
        issueKey: issue.key,
        projectKey,
      });
    }
  }

  const entry = buildLogEntry({
    ts: new Date(now).toISOString(),
    actorId: actor.id,
    actorType: actor.type,
    issueKey: issue.key,
    projectKey,
    change,
    verdict: decision.verdict,
    rule: decision.rule,
    reason: decision.reason,
    applied,
    pendingId,
  });
  await appendLog(projectKey, entry, policy.logCap);

  return {
    ok: decision.verdict !== "block",
    applied,
    issueKey: issue.key,
    projectKey,
    verdict: decision.verdict,
    rule: decision.rule,
    reason: decision.reason,
    pendingId,
    result: writeResult,
  };
}

export function fail(message, extra = {}) {
  return { ok: false, applied: false, error: message, ...extra };
}
