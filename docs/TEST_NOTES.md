# Test notes (2026-11-24, Asia/Tokyo)

Local-only coverage pass ahead of the Dec 8 product pass and kill check. No deploy, install, or Marketplace action.

## Coverage added

Before: 43 tests (policy rules, approval/withdraw authorization, pending-resolution happy path, decision-log cap/filter). After: 169 tests.

New or extended areas:

- Resolver helpers and handlers: issue/project context, human actor, issue-panel data shaping (pending-only filter, freeze, viewer), getIssuePanelData, resolvePending, withdrawPending, getSettingsData, saveSettings (admin gate, missing permissions, policy diffs), canAdministerProject (missing key, 403, thrown request, ADMINISTER vs ADMINISTER_PROJECTS).
- Rovo actions and the guarded-write pipeline: missing issue key, load failures, allow/hold/block, Jira apply failure after an allow, guarded transition/assign/edit/comment validation, check-policy dry run (no log/write), request-approval (missing changeType, comment failure still records pending), decision log, fetch issue/comments.
- Issue-panel and settings data shaping: formatTime, formatChange, policyToForm / formToPolicy, including an empty approver and blank numeric fields.
- Policy and approval edges: malformed evaluate input, cap of zero, first SPEC-order rule of a winning verdict, helper case-insensitivity, empty approver, no second admin (solo admin cannot self-approve), missing principal id, whitespace ids.
- Storage math and KVS keys, Jira mapping/error/transition/assignee/edit/comment helpers, held-write routing (`planHeldWrite`), context parsing, decision-log compacting, reject/unauthorized/stale/apply-failure paths in pending resolution.

Production code was reorganized just enough to make this testable (pure helpers extracted; optional `deps` on action handlers). Behavior of the Forge wiring in `src/resolvers/index.js` is unchanged.

## Bugs found and fixed

These are small, clearly correct fixes included in this commit:

1. **Corrupt usage timestamps could crash `loadUsage`.** `utcDay` called `toISOString()` on an invalid date, which throws. A stored write with `wasDoneOrClosed: true` and a bad `ts` would fail the daily-cap count. `utcDay` now returns `""` for invalid times, and those rows are skipped.
2. **`parseChangeDetails` accepted JSON arrays.** `typeof [] === "object"`, so `"[1,2]"` (or a raw array) became the intended change and was later spread into `{0:…, 1:…}`. Arrays now normalize to `{}`.
3. **`summarizeUsage` now treats a null project/actor as empty.** `loadUsage` already defaulted with `|| {}`; the extracted helper matches that.

## Open concerns (not fixed here)

- **`toPositiveInt` keeps 0.** A rate cap of 0 blocks every guarded write; a daily Done cap of 0 holds every close. The settings form maps a blank number with `Number("")`, which is 0, so clearing a cap and saving would install a 0 cap rather than restoring the default. Worth tightening before Dec 8 (treat blank/0 as default, or reject 0 in the form).
- **`normalizePolicy` does not trim `approverAccountId`.** The settings form trims, but a direct save of `"  "` would store whitespace. Authorization trims, so it would be treated as no approver.
- **`normalizePolicy`'s comment says unknown keys are preserved; they are dropped.** Comment drift only; evaluate does not use unknown keys.
- **Self-approval is skipped when the pending request has no `actorId`.** A project admin can then approve an orphaned request; withdraw is impossible because there is no principal to match.
- **`Boolean(req.payload?.approved)` treats the string `"false"` as truthy.** The issue panel sends a real boolean today. A malformed invoke could approve instead of reject.
- **Approve applies the Jira write before updating pending/usage.** If `applyWrite` succeeds and `recordAppliedWrite` or `updatePending` then throws, the change is already in Jira but the request may stay pending. Larger than a one-line fix.
- **`fetchCommentsAction` returns the raw issue ref as `issueKey`**, not a canonical key from `fetchIssue`.
- **`compactIntended` silently drops nested objects** in a decision-log entry (arrays and primitives are kept).
- **No second admin + empty approver** is enforced correctly (the requester cannot self-approve), but it is still an operational gap for a single-admin demo site. Already noted in `DEVIATIONS.md` (S8/S10 skipped).
