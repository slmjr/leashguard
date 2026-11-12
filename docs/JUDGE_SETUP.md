# Leashguard — judge setup (draft)

English. Jira only. No Confluence and no Jira Service Management are required.

## 1. Install the app

1. Open the installation link (a Sharing production link will be added at the Nov 23 milestone). Until then, developers install the development build on a Jira site with:

   `forge install -s <your-site>.atlassian.net -p Jira -e development`

2. Review the requested scopes: `read:jira-work`, `write:jira-work`, `storage:app`, and `read:chat:rovo`. The last of these lets other Rovo agents call Leashguard's reusable actions. It does not add Jira data access.
3. Choose a Jira site you administer and install.

## 2. Enable Leashguard Agent

1. In Jira, open any issue (or Chat).
2. Open **Chat**, then the agent selector, then **Browse Agents**.
3. Find **Leashguard Agent** and click **Enable**.
4. Select **Leashguard Agent** in the agent selector before you ask it to make changes.

If the agent is not enabled, it will not appear in the selector.

## 3. Open the UI (optional but recommended)

- **Issue panel:** on an issue, open the Leashguard panel from the issue's panel / apps menu (the Leashguard icon). It shows the decision log and any pending approvals, with Approve and Reject.
- **Project settings:** Project settings → Apps → **Leashguard**. Project admins can edit the policy and turn on **Freeze agent writes**. Set **Approver accountId** if you want request-approval to mention someone.

## 4. A short path to see it work

1. Ask Leashguard Agent to add a comment on a normal-priority issue. It should be allowed and appear in the issue panel as `allow`.
2. Ask it to close or reassign an issue labelled `prod`, or one with priority Highest (except a comment). It should be held. Approve or reject it in the issue panel.
3. Turn **Freeze agent writes** on in project settings, then ask the agent to comment again. The write should be blocked, and the log should show the freeze rule.

## 5. Notes

- Policy is enforced in the action handlers. The agent cannot skip it by changing its prompt.
- `check-policy` previews a verdict and makes no write. Other agents can call it.
- Daily caps use UTC. The rate cap is a rolling 60 minutes.
- This draft will be updated once the production Sharing install link is ready (Nov 23).
