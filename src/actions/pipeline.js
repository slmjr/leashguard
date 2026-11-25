import { evaluate } from "../policy/evaluate.js";
import { buildLogEntry } from "../policy/log.js";
import { VERDICT, ACTOR_TYPE } from "../policy/constants.js";
import { isDoneOrClosedTransition } from "../policy/helpers.js";
import {
  appendLog as defaultAppendLog,
  loadPolicy as defaultLoadPolicy,
  loadUsage as defaultLoadUsage,
  recordAppliedWrite as defaultRecordAppliedWrite,
  savePending as defaultSavePending,
} from "../storage/store.js";
import { fetchIssue as defaultFetchIssue } from "../jira/client.js";
import { getActor, newId, resolveIssueRef, resolveProjectKey } from "./context.js";

function withDefaults(deps = {}) {
  return {
    fetchIssue: deps.fetchIssue || defaultFetchIssue,
    loadPolicy: deps.loadPolicy || defaultLoadPolicy,
    loadUsage: deps.loadUsage || defaultLoadUsage,
    savePending: deps.savePending || defaultSavePending,
    appendLog: deps.appendLog || defaultAppendLog,
    recordAppliedWrite: deps.recordAppliedWrite || defaultRecordAppliedWrite,
    evaluate: deps.evaluate || evaluate,
    now: deps.now,
    newId: deps.newId || newId,
  };
}

/**
 * Shared path for every guarded write: load issue + policy, evaluate in code,
 * log the decision, and only then apply the write on an allow verdict.
 *
 * Optional deps (fetchIssue, loadPolicy, loadUsage, savePending, appendLog,
 * recordAppliedWrite, evaluate, now) are for unit tests. Production callers omit them.
 */
export async function runGuardedWrite({ payload, context, changeType, intendedFrom, applyWrite, actorType = ACTOR_TYPE.AGENT, deps }) {
  const resolved = withDefaults(deps);
  const issueRef = resolveIssueRef(payload);
  if (!issueRef) {
    return fail("Provide an issue key (or run this from a Jira issue view).");
  }

  let issue;
  try {
    issue = await resolved.fetchIssue(issueRef);
  } catch (error) {
    return fail(`Could not load issue ${issueRef}: ${error.message}`);
  }

  const projectKey = resolveProjectKey(payload, issue);
  const actor = getActor(context, { actorType });
  const now = Number.isFinite(resolved.now) ? resolved.now : Date.now();
  const policy = await resolved.loadPolicy(projectKey);
  const usage = await resolved.loadUsage(projectKey, actor.id, now);
  const intended = intendedFrom(payload, issue) || {};
  const change = {
    type: changeType,
    issueKey: issue.key,
    projectKey,
    issue,
    intended,
  };

  const decision = resolved.evaluate({ policy, change, actor, usage, now });
  const pendingId = decision.verdict === VERDICT.HOLD ? resolved.newId("pending") : null;

  if (decision.verdict === VERDICT.HOLD) {
    await resolved.savePending(issue.key, {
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
      await resolved.recordAppliedWrite({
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
      await resolved.appendLog(projectKey, entry, policy.logCap);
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
  await resolved.appendLog(projectKey, entry, policy.logCap);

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
