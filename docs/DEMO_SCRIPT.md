# Leashguard demo script (draft)

Aim for about 3 minutes, under 5. English. No music unless it is royalty-free. Screen-capture when recording later. This bot does not upload the video.

1. **The problem (about 15 seconds).** On a Jira board: teams want agents to triage and update issues, but nobody wants an agent bulk-closing tickets or changing a `prod` incident at the wrong time. Leashguard is the leash.

2. **Low-risk triage.** With Leashguard Agent enabled, ask it to triage a normal-priority issue and add a comment or a low-risk field edit. Show the write going through, then open the Leashguard issue panel from the Apps grid icon (top-right of the issue, not + or •••) and point at the `allow` row.

3. **Held for approval.** Ask the agent to close or reassign a `prod` (or Highest-priority) issue. Show the `needs-approval` result, the pending row, and (if an approver accountId is set) the comment that mentions the approver. A human clicks **Approve**. The change is applied. Show the new log row.

4. **Bulk / cap.** Ask for several writes across different issues, or enough Done transitions to hit a lowered demo cap. Show a block or a hold and the rule that fired. (For a short demo, temporarily lower the rate cap or bulk limit in project settings first.)

5. **Freeze.** In Project settings → Leashguard, turn on **Freeze agent writes**. Ask the agent to comment. Show that the write is blocked and that the log names the freeze rule. Turn freeze off again if needed.

6. **Reusable check.** Ask another agent (or Leashguard Agent itself) to call `check-policy` for closing the `prod` issue. Show the dry-run verdict and that nothing was written.

7. **Install and close.** Show the install link and a one-line recap: policy in code, a human in the loop, one freeze switch.

Recording status: script only for now. Screenshots and a screen capture will be added at the Nov 25 milestone.
