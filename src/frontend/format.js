/**
 * Pure display and form-mapping helpers for the issue panel and settings page.
 * Kept out of the UI entry files so they can be unit-tested without Forge UI.
 */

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
    rateCapPerHour: String(policy?.rateCapPerHour ?? 20),
    dailyDoneCap: String(policy?.dailyDoneCap ?? 10),
    protectedPriorities: (policy?.protectedPriorities || []).join(", "),
    protectedLabels: (policy?.protectedLabels || []).join(", "),
    bulkIssueLimit: String(policy?.bulkIssueLimit ?? 5),
    bulkWindowMinutes: String(policy?.bulkWindowMinutes ?? 5),
    approverAccountId: policy?.approverAccountId || "",
  };
}

export function formToPolicy(form) {
  const list = (value) =>
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  return {
    freeze: Boolean(form.freeze),
    rateCapPerHour: Number(form.rateCapPerHour),
    dailyDoneCap: Number(form.dailyDoneCap),
    protectedPriorities: list(form.protectedPriorities),
    protectedLabels: list(form.protectedLabels),
    bulkIssueLimit: Number(form.bulkIssueLimit),
    bulkWindowMinutes: Number(form.bulkWindowMinutes),
    approverAccountId: String(form.approverAccountId || "").trim(),
  };
}
