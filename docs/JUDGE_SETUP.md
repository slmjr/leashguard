# Leashguard — judge setup (draft)

English. Jira only. No Confluence and no Jira Service Management are required.

## Install via Sharing link

Judges and reviewers should install the production build from this Sharing link (Jira only; not a Marketplace listing):

https://developer.atlassian.com/console/install/d929cbfd-13d5-4e05-805f-01059e81ae17?signature=AYABeKK2P3kaykQR0G0qRdxATNwAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwL3xsA39wCnBtVmP%2FK2g%2BQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDEFhCLHro1WcVrnYRwIBEIA7N%2FQeYy4iZPhHSkbFphZBHiWt2W2DCz2c5f9EqHYbyiA%2FbYFXFlakVCRIgZ64%2FK7HV8apRmRhcOvs7lQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEyn5axuyfJuQ9Ikhx4gNhCAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMuSPIlgb6AlSLEp5aAgEQgDs1DM9Qp6IvZ3LWULOlgn97ywCCp351zxF9n%2FlYexDZLudUgCSMgiUmmzjCDh%2FKzQNGXyhQ1sCvhpUf0QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZy1uAuW%2BXaaUjEoeVIFtdYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyU4sqO%2F8UeFlGjW7YCARCAO2mWJbDX6Uf3sDHLzLVJQ%2Fe5OYY%2FuCwimpjD65vs3EaqEzr6%2FpHJEh%2BEJXw3nAU30btYacSLcwajO5SvAgAAAAAMAAAQAAAAAAAAAAAAAAAAAA3HcERvJQgPmrNtY%2B7syiL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJNuOFvNBOPXAANY7IheJdUH3nrPEyiW9ksiyoDL90OY7R%2F9nD3171Di9ine0QKG1L7IThVD6NIidLCqL1wZNRXqbM%3D&product=jira

Choose a Jira site you administer and install. A Codegeist demo site includes Rovo; a standard free developer site may not.

## 1. Install the app

1. Open the Sharing production install link in **Install via Sharing link** above. Developers can still install a development build on a Jira site with:

   `forge install -s <your-site>.atlassian.net -p Jira -e development`

2. Review the requested scopes: `read:jira-work`, `write:jira-work`, `storage:app`, and `read:chat:rovo`. The last of these lets other Rovo agents call Leashguard's reusable actions. It does not add Jira data access.
3. Choose a Jira site you administer and install. A Codegeist demo site includes Rovo; a standard free developer site may not.

## 2. Enable Leashguard Agent

1. In Jira, open any issue (or Chat).
2. Open **Chat**, then the agent selector, then **Browse Agents**.
3. Find **Leashguard Agent** and click **Enable**.
4. Select **Leashguard Agent** in the agent selector before you ask it to make changes.

If the agent is not enabled, it will not appear in the selector. This step needs Rovo on the site.

## 3. Open the UI (optional but recommended)

- **Issue panel:** on an issue you can edit, open the **View app actions** button under the issue title and choose **Leashguard**. This is not a top-right Apps grid, not the **+** quick-add menu, and not the **•••** more-actions menu (Log work, Clone, and similar). After you add it once, the panel appears above Activity. It shows the decision log and any pending approvals.
- **Project settings:** Project settings → Apps → **Leashguard**. Project admins can edit the policy and turn on **Freeze agent writes**. Set **Approver accountId** if you want request-approval to mention someone.

Approve and Reject work only for the approver accountId set in settings, or for a project admin who is not that held request's context principal. A self-approval attempt is blocked and written to the decision log. The requester can only **Withdraw** their own pending request; withdraw is logged as `withdrawn` and never applies the change.

## 4. A short path to see it work

1. Ask Leashguard Agent to add a comment on a normal-priority issue. It should be allowed and appear in the issue panel as `allow`.
2. Ask it to close or reassign an issue labelled `prod`, or one with priority Highest (except a comment). It should be held. In the issue panel, the requester sees **Withdraw** (not Approve/Reject). Approving as that same account is blocked and logged. Withdraw removes the request without applying the change. Approve or Reject using an account that is not the one that asked the agent to make the change.
3. Turn **Freeze agent writes** on in project settings, then ask the agent to comment again. The write should be blocked, and the log should show the freeze rule.

## 5. Notes

- Policy is enforced in the action handlers. The agent cannot skip it by changing its prompt.
- `check-policy` previews a verdict and makes no write. Other agents can call it.
- Daily caps use UTC days (00:00–24:00 Coordinated Universal Time), not the site's local timezone. The rate cap is a rolling 60 minutes.
- The production Sharing install link is in **Install via Sharing link** above.
