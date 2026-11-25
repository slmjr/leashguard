/**
 * Shared constants for the Leashguard policy engine.
 * Verdict names match SPEC.md §5 ("allow", "needs-approval", "block"),
 * plus "withdrawn" for a requester cancelling their own held request.
 */
export const VERDICT = Object.freeze({
  ALLOW: "allow",
  HOLD: "needs-approval",
  BLOCK: "block",
  WITHDRAWN: "withdrawn",
});

export const RULE = Object.freeze({
  FREEZE: "freeze",
  RATE_CAP: "rate-cap",
  DAILY_CAP: "daily-cap",
  PROTECTED: "protected-issue",
  BULK: "bulk-guard",
  UNSAFE_CLOSE: "unsafe-close",
  DEFAULT: "default",
  SELF_APPROVAL: "self-approval",
  WITHDRAW: "withdraw",
});

export const CHANGE_TYPE = Object.freeze({
  TRANSITION: "transition",
  ASSIGN: "assign",
  EDIT_FIELDS: "edit-fields",
  COMMENT: "comment",
});

export const ACTOR_TYPE = Object.freeze({
  AGENT: "agent",
  HUMAN: "human",
});

/** Severity used when several rules fire: block wins over a hold, which wins over allow. */
export const VERDICT_RANK = Object.freeze({
  [VERDICT.ALLOW]: 0,
  [VERDICT.HOLD]: 1,
  [VERDICT.BLOCK]: 2,
});

export const DEFAULT_POLICY = Object.freeze({
  freeze: false,
  rateCapPerHour: 20,
  dailyDoneCap: 10,
  protectedPriorities: Object.freeze(["Highest"]),
  protectedLabels: Object.freeze(["prod", "security"]),
  bulkIssueLimit: 5,
  bulkWindowMinutes: 5,
  approverAccountId: "",
  logCap: 500,
});

export const LOG_CAP_DEFAULT = 500;
/** Stay under the official KVS 240 KiB value-size limit (RAW). */
export const LOG_VALUE_BUDGET_BYTES = 200 * 1024;
export const BULK_WINDOW_MS_DEFAULT = 5 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const DONE_STATUS_NAMES = Object.freeze(["done", "closed"]);
