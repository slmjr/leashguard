import { DEFAULT_POLICY } from "./constants.js";

/**
 * Return a mutable policy object with defaults applied.
 * Unknown keys from storage are preserved but never required by evaluate().
 */
export function normalizePolicy(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const priorities = Array.isArray(src.protectedPriorities)
    ? src.protectedPriorities.map(String)
    : [...DEFAULT_POLICY.protectedPriorities];
  const labels = Array.isArray(src.protectedLabels)
    ? src.protectedLabels.map(String)
    : [...DEFAULT_POLICY.protectedLabels];

  return {
    freeze: Boolean(src.freeze),
    rateCapPerHour: toPositiveInt(src.rateCapPerHour, DEFAULT_POLICY.rateCapPerHour),
    dailyDoneCap: toPositiveInt(src.dailyDoneCap, DEFAULT_POLICY.dailyDoneCap),
    protectedPriorities: priorities,
    protectedLabels: labels,
    bulkIssueLimit: toPositiveInt(src.bulkIssueLimit, DEFAULT_POLICY.bulkIssueLimit),
    bulkWindowMinutes: toPositiveInt(src.bulkWindowMinutes, DEFAULT_POLICY.bulkWindowMinutes),
    approverAccountId: src.approverAccountId ? String(src.approverAccountId) : "",
    logCap: toPositiveInt(src.logCap, DEFAULT_POLICY.logCap),
  };
}

function toPositiveInt(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}
