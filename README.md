# Leashguard

**[Devpost entry](https://devpost.com/software/leashguard)** · **[Demo video](https://youtu.be/aLr1ZdSb128)** · **[Install and judge setup](docs/JUDGE_SETUP.md)** · **[Privacy policy](PRIVACY.md)**

Leashguard lets a Rovo agent work in Jira without handing it the keys. Every write the agent makes goes through a policy check that is enforced in code, not in the prompt. Some writes are allowed, some are held for a human to approve, and some are blocked. Each decision is logged, and a team lead can freeze all agent writes from the space settings page.

This is a Codegeist 2026 Forge app (Apps for Software Teams, Best Agents bonus). Brand and vendor name: **Leashguard**. The agent is **Leashguard Agent**.

![Leashguard holds a change to a Highest-priority issue for approval](docs/images/held-for-approval.png)

*From the demo: a change to a Highest-priority issue is held for human approval instead of being applied. Taken from the recorded demo of the installed app.*

![Leashguard policy settings with a freeze switch and caps](docs/images/policy-settings.png)

*The policy page in project settings: freeze switch, rate and daily caps, protected priorities and labels.*

## What it does

- **Leashguard Agent** triages and updates Jira issues using only guarded actions.
- **Guarded writes** (`guarded-transition`, `guarded-assign`, `guarded-edit-fields`, `guarded-comment`) call `policy.evaluate()` before any Jira change.
- **Reusable actions** other agents can call: `check-policy` (dry run, no write), `request-approval`, `get-decision-log`.
- **Issue panel** named Leashguard shows that issue's decision log and pending approvals. Open it from the **View app actions** button under the issue title (not a top-right Apps grid, and not the + or ••• menus). After you add it once, the panel sits above Activity. Only a human can resolve a hold. Approve applies the held change. Approve and Reject work only for the configured approver, or for a project admin who is not that request's context principal; a self-approval attempt is blocked and logged. The requester (the held request's context principal) cannot Approve or Reject their own request; they can only **Withdraw** it. Withdraw is logged as `withdrawn` and never applies the change.
- **Space settings** page (Project settings → Apps → **Leashguard**) lets a project admin edit the policy, flip **Freeze agent writes**, set an approver accountId, and see a policy-change log. Daily caps use UTC days.

Default rules (all configurable per project):

1. Freeze blocks every guarded write.
2. Rate cap: at most 20 agent writes per project per rolling hour, otherwise block.
3. Daily cap: at most 10 agent transitions to Done or Closed per UTC day (00:00–24:00 Coordinated Universal Time, not the site's local timezone), otherwise needs approval.
4. Issues with priority Highest, or labels `prod` / `security`, need approval for any change except a comment.
5. More than 5 different issues written by the same actor within 5 minutes needs approval.
6. Closing an issue that still has open subtasks is blocked.
7. Anything else is allowed and logged.

## Development

```bash
npm test
forge lint -e development
forge deploy -e development
forge install -s <site>.atlassian.net -p Jira -e development --non-interactive --confirm-scopes
```

Do not use Forge LLM or Containers. Stay inside the free monthly allowance. Do not deploy to production unless that deploy has been reviewed first.

Judge setup, including the production Sharing install link: [docs/JUDGE_SETUP.md](docs/JUDGE_SETUP.md). Timed demo walkthrough: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## How it was built

Built by one developer in Japan, working with AI coding assistants (OpenAI Codex and Grok Bot agents) for the Codegeist 2026 hackathon. The policy engine is plain JavaScript with a unit-test suite (`npm test`), and runs on Atlassian Forge with no external network calls. The assistants wrote most of the code; the scope, rules and review are mine.

## Support

Questions, issues, and privacy requests: [GitHub Issues](https://github.com/slmjr/leashguard/issues).
