/**
 * Pure display and form-mapping helpers for the issue panel and settings page.
 * Kept out of the UI entry files so they can be unit-tested without Forge UI.
 */

import { DEFAULT_POLICY } from "../policy/constants.js";

export function formatTime(ts) {
  if (!ts) return "—";
  try {
    return new Date(ts).toISOString().replace("T", " ").slice(0, 19) + " UTC";
  } catch {
    return String(ts);
  }
}

export function formatChange(change) {
  if (!change) return "—";
  const intended = change.intended || {};
  const bits = Object.entries(intended)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(",") : value}`);
  return [change.type, ...bits].filter(Boolean).join(" · ") || "—";
}

export function policyToForm(policy) {
  return {
    freeze: Boolean(policy?.freeze),
    rateCapPerHour: String(policy?.rateCapPerHour ?? DEFAULT_POLICY.rateCapPerHour),
    dailyDoneCap: String(policy?.dailyDoneCap ?? DEFAULT_POLICY.dailyDoneCap),
    protectedPriorities: (policy?.protectedPriorities || []).join(", "),
    protectedLabels: (policy?.protectedLabels || []).join(", "),
    bulkIssueLimit: String(policy?.bulkIssueLimit ?? DEFAULT_POLICY.bulkIssueLimit),
    bulkWindowMinutes: String(policy?.bulkWindowMinutes ?? DEFAULT_POLICY.bulkWindowMinutes),
    approverAccountId: policy?.approverAccountId || "",
  };
}

/**
 * Map a settings form to a policy object. Blank, whitespace, or invalid cap
 * fields fall back to the official default rather than Number("") === 0.
 * An explicit 0 typed in the field is kept (the input is a free-text field).
 */
export function formToPolicy(form) {
  const list = (value) =>
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  return {
    freeze: Boolean(form.freeze),
    rateCapPerHour: capFromForm(form.rateCapPerHour, DEFAULT_POLICY.rateCapPerHour),
    dailyDoneCap: capFromForm(form.dailyDoneCap, DEFAULT_POLICY.dailyDoneCap),
    protectedPriorities: list(form.protectedPriorities),
    protectedLabels: list(form.protectedLabels),
    bulkIssueLimit: capFromForm(form.bulkIssueLimit, DEFAULT_POLICY.bulkIssueLimit),
    bulkWindowMinutes: capFromForm(form.bulkWindowMinutes, DEFAULT_POLICY.bulkWindowMinutes),
    approverAccountId: String(form.approverAccountId || "").trim(),
  };
}

export function capFromForm(value, fallback) {
  const raw = String(value ?? "").trim();
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

/**
 * Which pending-request actions the issue-panel viewer should see.
 * The requester may only withdraw. A project admin may also withdraw a
 * request that has no actorId (orphaned), in addition to approve/reject.
 */
export function pendingViewerActions(item, { viewerAccountId, isAdmin } = {}) {
  const actorId = String(item?.actorId || "").trim();
  const viewer = String(viewerAccountId || "").trim();
  const isRequester = Boolean(actorId && viewer && actorId === viewer);
  return {
    canWithdraw: isRequester || (!actorId && Boolean(isAdmin)),
    canResolve: !isRequester,
  };
}
