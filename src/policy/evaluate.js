import { RULE, VERDICT, VERDICT_RANK, HOUR_MS } from "./constants.js";
import { normalizePolicy } from "./defaults.js";
import {
  hasOpenSubtasks,
  isCommentChange,
  isDoneOrClosedTransition,
  isProtectedIssue,
  uniqueIssueCount,
} from "./helpers.js";

/**
 * Pure policy evaluation. Callers supply usage counters and the current time
 * so this module has no Forge or clock dependency and can be unit tested.
 *
 * When more than one rule fires, the most restrictive verdict wins
 * (block > needs-approval > allow). The reported rule is the first in
 * SPEC.md §5 order that produced that winning verdict.
 *
 * @param {object} input
 * @param {object} [input.policy]
 * @param {object} input.change  { type, issueKey, projectKey, issue, intended }
 * @param {object} [input.actor] { id, type }
 * @param {object} [input.usage] { writesLastHour, doneOrClosedToday, recentWritesByActor }
 * @param {number} [input.now]   epoch ms
 * @returns {{ verdict: string, rule: string, reason: string }}
 */
export function evaluate(input = {}) {
  const policy = normalizePolicy(input.policy);
  const change = input.change || {};
  const issue = change.issue || {};
  const usage = input.usage || {};
  const now = Number.isFinite(input.now) ? input.now : Date.now();

  const findings = [];

  if (policy.freeze) {
    findings.push({
      verdict: VERDICT.BLOCK,
      rule: RULE.FREEZE,
      reason: "Freeze is on, so every guarded write is blocked.",
    });
  }

  const writesLastHour = toCount(usage.writesLastHour);
  if (writesLastHour >= policy.rateCapPerHour) {
    findings.push({
      verdict: VERDICT.BLOCK,
      rule: RULE.RATE_CAP,
      reason: `Rate cap reached: this project already has ${writesLastHour} agent write(s) in the last hour (limit ${policy.rateCapPerHour}).`,
    });
  }

  if (isDoneOrClosedTransition(change)) {
    const doneToday = toCount(usage.doneOrClosedToday);
    if (doneToday >= policy.dailyDoneCap) {
      findings.push({
        verdict: VERDICT.HOLD,
        rule: RULE.DAILY_CAP,
        reason: `Daily cap reached: this project already has ${doneToday} agent transition(s) to Done or Closed today (limit ${policy.dailyDoneCap}).`,
      });
    }
  }

  if (isProtectedIssue(issue, policy) && !isCommentChange(change)) {
    findings.push({
      verdict: VERDICT.HOLD,
      rule: RULE.PROTECTED,
      reason: "This issue is protected (priority or label), so the change needs approval. Comments are still allowed.",
    });
  }

  const windowMs = (policy.bulkWindowMinutes || 5) * 60 * 1000 || HOUR_MS / 12;
  const recent = (usage.recentWritesByActor || []).filter((write) => {
    const ts = Number(write?.ts);
    return Number.isFinite(ts) && now - ts <= windowMs && now >= ts;
  });
  const distinct = uniqueIssueCount(recent, change.issueKey);
  // "more than K writes on different issues" — the current write is included.
  if (distinct > policy.bulkIssueLimit) {
    findings.push({
      verdict: VERDICT.HOLD,
      rule: RULE.BULK,
      reason: `Bulk guard: ${distinct} different issues written by this actor within ${policy.bulkWindowMinutes} minutes (limit ${policy.bulkIssueLimit}).`,
    });
  }

  if (isDoneOrClosedTransition(change) && hasOpenSubtasks(issue)) {
    findings.push({
      verdict: VERDICT.BLOCK,
      rule: RULE.UNSAFE_CLOSE,
      reason: "Closing an issue that still has open subtasks is blocked.",
    });
  }

  if (findings.length === 0) {
    return {
      verdict: VERDICT.ALLOW,
      rule: RULE.DEFAULT,
      reason: "No policy rule held or blocked the change; it is allowed and will be logged.",
    };
  }

  const winningRank = findings.reduce(
    (max, finding) => Math.max(max, VERDICT_RANK[finding.verdict] ?? 0),
    0
  );
  const winner = findings.find((finding) => (VERDICT_RANK[finding.verdict] ?? 0) === winningRank);
  return { verdict: winner.verdict, rule: winner.rule, reason: winner.reason };
}

function toCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}
