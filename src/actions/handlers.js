import { CHANGE_TYPE, ACTOR_TYPE, VERDICT } from "../policy/constants.js";
import { evaluate } from "../policy/evaluate.js";
import { fetchComments, fetchIssue, addIssueComment, assignIssue, editIssueFields, transitionIssue } from "../jira/client.js";
import { loadPolicy, loadUsage, readLog, savePending } from "../storage/store.js";
import { getActor, newId, parseChangeDetails, resolveIssueRef, resolveProjectKey } from "./context.js";
import { fail, runGuardedWrite } from "./pipeline.js";

export async function guardedTransition(payload, context) {
  return runGuardedWrite({
    payload,
    context,
    changeType: CHANGE_TYPE.TRANSITION,
    intendedFrom: (p) => ({ toStatus: String(p.toStatus || p.status || "").trim() }),
    applyWrite: async (issue, intended) => {
      if (!intended.toStatus) throw new Error("Provide the target status as toStatus.");
      return transitionIssue(issue.key, intended.toStatus);
    },
  });
}

export async function guardedAssign(payload, context) {
  return runGuardedWrite({
    payload,
    context,
    changeType: CHANGE_TYPE.ASSIGN,
    intendedFrom: (p) => ({ assignee: String(p.assignee || p.assigneeAccountId || "").trim() }),
    applyWrite: async (issue, intended) => {
      if (!intended.assignee) throw new Error("Provide the assignee accountId, or 'unassigned'.");
      return assignIssue(issue.key, intended.assignee);
    },
  });
}

export async function guardedEditFields(payload, context) {
  return runGuardedWrite({
    payload,
    context,
    changeType: CHANGE_TYPE.EDIT_FIELDS,
    intendedFrom: (p) => ({
      priority: p.priority ? String(p.priority).trim() : undefined,
      labels: p.labels,
      fixVersion: p.fixVersion ? String(p.fixVersion).trim() : undefined,
    }),
    applyWrite: async (issue, intended) => editIssueFields(issue.key, intended),
  });
}

export async function guardedComment(payload, context) {
  return runGuardedWrite({
    payload,
    context,
    changeType: CHANGE_TYPE.COMMENT,
    intendedFrom: (p) => ({ comment: String(p.comment || "").trim() }),
    applyWrite: async (issue, intended) => {
      if (!intended.comment) throw new Error("Provide the comment text.");
      return addIssueComment(issue.key, intended.comment);
    },
  });
}

/**
 * Dry-run policy check. Makes no write and does not append a decision-log entry
 * (the log is for write decisions). Other agents can call this action.
 */
export async function checkPolicy(payload, context) {
  const issueRef = resolveIssueRef(payload);
  if (!issueRef) return fail("Provide an issue key.");

  let issue;
  try {
    issue = await fetchIssue(issueRef);
  } catch (error) {
    return fail(`Could not load issue ${issueRef}: ${error.message}`);
  }

  const details = parseChangeDetails(payload.changeDetails || payload.intendedChange);
  const changeType = String(payload.changeType || details.type || CHANGE_TYPE.TRANSITION).trim() || CHANGE_TYPE.TRANSITION;
  const intended = { ...details };
  if (payload.toStatus && !intended.toStatus) intended.toStatus = payload.toStatus;

  const actor = getActor(context, { actorType: ACTOR_TYPE.AGENT });
  // Optional actor label from the input is recorded only; authorization uses context.
  const actorLabel = payload.actor ? String(payload.actor) : actor.id;
  const now = Date.now();
  const projectKey = resolveProjectKey(payload, issue);
  const policy = await loadPolicy(projectKey);
  const usage = await loadUsage(projectKey, actor.id, now);
  const change = { type: changeType, issueKey: issue.key, projectKey, issue, intended };
  const decision = evaluate({ policy, change, actor, usage, now });

  return {
    ok: true,
    issueKey: issue.key,
    projectKey,
    actor: actorLabel,
    changeType,
    intended,
    verdict: decision.verdict,
    rule: decision.rule,
    reason: decision.reason,
    wrote: false,
  };
}

export async function requestApproval(payload, context) {
  const issueRef = resolveIssueRef(payload);
  if (!issueRef) return fail("Provide an issue key.");

  let issue;
  try {
    issue = await fetchIssue(issueRef);
  } catch (error) {
    return fail(`Could not load issue ${issueRef}: ${error.message}`);
  }

  const details = parseChangeDetails(payload.changeDetails || payload.intendedChange);
  const changeType = String(payload.changeType || details.type || "").trim();
  if (!changeType) return fail("Provide changeType (transition, assign, edit-fields, or comment).");

  const actor = getActor(context, { actorType: ACTOR_TYPE.AGENT });
  const projectKey = resolveProjectKey(payload, issue);
  const policy = await loadPolicy(projectKey);
  const intended = { ...details };
  const pending = {
    id: newId("pending"),
    issueKey: issue.key,
    projectKey,
    change: { type: changeType, intended },
    actorId: actor.id,
    actorType: actor.type,
    createdAt: new Date().toISOString(),
    status: "pending",
    decision: {
      verdict: VERDICT.HOLD,
      rule: payload.rule ? String(payload.rule) : "request-approval",
      reason: payload.reason ? String(payload.reason) : "Approval requested through request-approval.",
    },
  };
  await savePending(issue.key, pending);

  const summary = `A Leashguard change is held for approval on ${issue.key} (${changeType}). Open the Leashguard issue panel to approve or reject it.`;
  let comment;
  try {
    comment = await addIssueComment(issue.key, summary, policy.approverAccountId || undefined);
  } catch (error) {
    return {
      ok: true,
      pendingId: pending.id,
      issueKey: issue.key,
      commented: false,
      commentError: error.message,
      message: "The pending request was recorded, but the issue comment could not be added.",
    };
  }

  return {
    ok: true,
    pendingId: pending.id,
    issueKey: issue.key,
    commented: true,
    commentId: comment.commentId,
    mentionedApprover: Boolean(policy.approverAccountId),
  };
}

export async function getDecisionLog(payload) {
  const issueRef = resolveIssueRef(payload);
  let projectKey = payload?.projectKey || payload?.context?.jira?.projectKey || "";
  let issueKey = "";

  if (issueRef) {
    try {
      const issue = await fetchIssue(issueRef);
      issueKey = issue.key;
      projectKey = projectKey || issue.projectKey;
    } catch (error) {
      return fail(`Could not load issue ${issueRef}: ${error.message}`);
    }
  }
  if (!projectKey && !issueKey) {
    return fail("Provide an issue key or a project key.");
  }

  const limit = payload?.limit !== undefined && payload?.limit !== "" ? Number(payload.limit) : 20;
  const entries = await readLog({ projectKey, issueKey: issueKey || undefined, limit });
  return { ok: true, issueKey: issueKey || null, projectKey, count: entries.length, entries };
}

export async function fetchIssueAction(payload) {
  const issueRef = resolveIssueRef(payload);
  if (!issueRef) return fail("Provide an issue key.");
  try {
    const issue = await fetchIssue(issueRef);
    return { ok: true, issue };
  } catch (error) {
    return fail(`Could not load issue ${issueRef}: ${error.message}`);
  }
}

export async function fetchCommentsAction(payload) {
  const issueRef = resolveIssueRef(payload);
  if (!issueRef) return fail("Provide an issue key.");
  try {
    const comments = await fetchComments(issueRef);
    return { ok: true, issueKey: issueRef, comments };
  } catch (error) {
    return fail(`Could not load comments for ${issueRef}: ${error.message}`);
  }
}
