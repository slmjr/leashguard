# Leashguard demo script (~3 minutes)

Aim for about 3 minutes, under 5. English. No music unless it is royalty-free. Record as a screen capture.

Record on the clean production install: [https://one-atlas-xxbn.atlassian.net](https://one-atlas-xxbn.atlassian.net), space **Leashguard Test** (`LGT`).

Tip: click into the Rovo chat input before typing. Otherwise Jira keyboard shortcuts can swallow letters at the start of a prompt.

| Time | Beat | What to show |
| --- | --- | --- |
| 0:00–0:15 | The problem | On the LGT board or For you home: teams want agents to triage and update Jira, but nobody wants an agent bulk-closing tickets or changing a `prod` incident at the wrong time. Line: "Leashguard is the leash." |
| 0:15–0:50 | Low-risk triage | On [LGT-1](https://one-atlas-xxbn.atlassian.net/browse/LGT-1) (**Normal test issue**), with **Leashguard Agent** selected in **Ask Rovo**, click into the Rovo chat input, then ask it to add a short comment. Confirm the guarded-comment action. The comment is added. Open the Leashguard issue panel from **View app actions** under the title (not a top-right Apps grid, and not + or •••) and point at the new `allow` / `default` row. |
| 0:50–1:25 | Held for approval | On [LGT-2](https://one-atlas-xxbn.atlassian.net/browse/LGT-2) (**Highest prod issue**, priority Highest, label `prod`), click into the Rovo chat input, then ask the agent to transition it to Done. The agent reports `needs-approval` and rule `protected-issue`. Before the camera moves on, refresh the issue or reopen the Leashguard panel so it shows the pending row for `transition · toStatus=Done`. A panel left unrefreshed can still say **No policy decisions** even though the chat already shows the hold. If an approver accountId is set, also show the comment that mentions the approver (or ask the agent to run request-approval). The issue itself stays in To Do. |
| 1:25–1:50 | Human in the loop | Still signed in as the requester, the pending row shows **Withdraw**, not Approve or Reject. Click **Withdraw**. The request leaves pending, the log shows verdict `withdrawn`, and LGT-2 is still To Do. *(If a second project admin or the configured approver can take over, skip Withdraw, click **Approve**, and show the status change to Done plus the notice "The change was approved and applied." That is the stronger close for this beat.)* |
| 1:50–2:15 | Cap / bulk | With the demo cap already lowered in setup (bulk issue limit `1`, or rate cap `1`), click into the Rovo chat input, then ask the agent for a write on a different normal issue, or a second write that exceeds the cap. Show a `needs-approval` (`bulk-guard`) or `block` (`rate-cap`) result and the rule in the panel. |
| 2:15–2:40 | Freeze | In Space settings → Apps → **Leashguard**, turn **Freeze agent writes** on and click **Save policy**. Back on LGT-1, click into the Rovo chat input, then ask the agent to comment. The write is blocked, the panel shows the **Freeze is on** banner and a `block` / `freeze` log row. Turn freeze off and save so the site is left clean. |
| 2:40–3:00 | Reusable check and close | On LGT-2, click into the Rovo chat input, then ask Leashguard Agent (or another agent, if one is enabled) to **Check policy for closing this issue**. Show the dry-run verdict (`needs-approval` / `protected-issue`) and that the issue and log did not gain a new write. Close on the install link and one line: policy in code, a human in the loop, one freeze switch. |

Optional, only if time remains: as the requester, point at a `block` / `self-approval` log row from an earlier attempt, to show that an agent context cannot approve its own hold.
