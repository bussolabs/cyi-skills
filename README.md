# CloseYourIt skills

Agent skills for teams that track their work on CloseYourIt through the `cyi` CLI
(`npm install -g @bussolabs/closeyourit-cli`, then `cyi login`, with `--api-url` for a self-hosted
instance). One plugin, `cyi`, for Claude Code and Codex.

## Install

With the CLI (coming): `cyi skills install`.

Today, from the marketplace:

```bash
# Claude Code
claude plugin marketplace add bussolabs/cyi-skills
claude plugin install cyi@cyi-skills

# Codex
codex plugin marketplace add bussolabs/cyi-skills
codex plugin add cyi@cyi-skills
```

Start with `/cyi:setup-map`: it says which skill fits which situation.

## Environment

| Variable | Meaning | When empty |
|---|---|---|
| `CLOSEYOURIT_REPOS_ROOT` | Folder that holds your repositories | Skills say so and ask which folder |
| `CLOSEYOURIT_KB_ROOT` | Your local knowledge base, if you keep one | Skills say so and work without it |
| `CLOSEYOURIT_LANG` | Language for replies, reports and ticket text (`en`, `it`, `de`…) | The conversation's language; the ticket's when unattended |
| `CLOSEYOURIT_SECRETS_SYNC` | `ask` or `auto`: whether `cyi secrets sync` asks first | `ask` |
| `AUTOPILOT_NOTIFY_CMD` | Command that receives autopilot alerts as its last argument | No notifications |

## Skills

- `cyi:tickets-manage` — TODO-desc
- `cyi:tickets-autopilot` — TODO-desc
- `cyi:observability-errors-triage` — TODO-desc
- `cyi:delivery-releases-cut` — TODO-desc
- `cyi:delivery-ci-analyze` — TODO-desc
- `cyi:code-bugs-hunt` — TODO-desc
- `cyi:product-milestones-plan` — TODO-desc
- `cyi:product-ideas-scout` — TODO-desc
- `cyi:product-audit` — TODO-desc
- `cyi:product-seo-audit` — TODO-desc
- `cyi:product-geo-audit` — TODO-desc
- `cyi:kb-init` — TODO-desc
- `cyi:kb-propose` — TODO-desc
- `cyi:kb-consolidate` — TODO-desc
- `cyi:setup-init` — TODO-desc
- `cyi:setup-map` — TODO-desc
- `cyi:tickets-triage` — TODO-desc
- `cyi:tickets-plan` — TODO-desc
- `cyi:tickets-implement` — TODO-desc
- `cyi:tickets-release-staging` — TODO-desc
- `cyi:tickets-release-production` — TODO-desc
- `cyi:code-deadcode-find` — TODO-desc

## Withdrawing a version

Delete the GitHub Release, or mark it as a prerelease. Never reuse or move a tag.
