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

- `cyi:tickets-manage` — CloseYourIt tickets and signals through the `cyi` CLI: create, deduplicate, inspect, update or comment on a ticket, or look up one error, log or monitor already identified. Use whenever the user says ticket without naming Jira or GitHub, or mentions closeyour.it or `cyi`.
- `cyi:tickets-autopilot` — Work a CloseYourIt backlog autonomously, ticket by ticket, in isolated worktrees with heartbeat updates.
- `cyi:observability-errors-triage` — Triage the production signals CloseYourIt collects (errors, slow queries, uptime, logs, server alerts): separate noise from real failures and promote the real ones to tickets. Use for «fai il triage», «cosa sta rompendo in produzione», «il sito è giù?», «perché è scattato l'alert».
- `cyi:delivery-releases-cut` — Cut a release: pick the SemVer level from the commits, write the CHANGELOG entry, push the `vX.Y.Z` tag that makes GitHub Actions deploy, then verify it. Use for «fai il rilascio», «rilascia», «cut a release».
- `cyi:delivery-ci-analyze` — Explain a GitHub Actions run: why it failed, which deprecation warnings it prints, where it wastes time. Use for red or slow CI, a pasted Actions run URL, flaky steps or cache misses.
- `cyi:code-bugs-hunt` — Bug hunt in the source code: find concrete, reproducible correctness defects and back them with CloseYourIt errors, metrics and logs. Use for «cerca bug», regressions, edge cases, or suspicious code to verify.
- `cyi:product-milestones-plan` — Plan from what waits on CloseYourIt: rank ideas, set milestones, group the backlog, convert ideas into tickets, find missing alert rules. Use for «cosa facciamo dopo», «pianifica la milestone», «prepara lo sprint», roadmap.
- `cyi:product-ideas-scout` — Scout outside sources (Product Hunt, Show HN, BetaList, competitor sites) for features and unmet needs a product tracked on CloseYourIt could build. Use for «cerca idee», «cosa fanno i concorrenti», competitor features.
- `cyi:product-audit` — End-to-end evidence audit of the current project: features, page cognitive load, persona task runs, KPIs, ticket drafts.
- `cyi:product-seo-audit` — SEO audit of a live site: indexability, structured data, hreflang, Core Web Vitals, on-page structure and content coverage. Use for SEO problems, pages not ranking or not indexed, meta tags, canonicals, sitemap or robots.
- `cyi:product-geo-audit` — GEO audit: how AI assistants (ChatGPT, Gemini, Claude, Perplexity, AI Overviews) see, retrieve and cite a site, from crawler access and llms.txt to measured brand mentions. Use for GEO, AEO, LLM visibility, «perché ChatGPT non cita il prodotto».
- `cyi:kb-init` — Snapshot the current repository into CloseYourIt knowledge pages: overview, module map, conventions, deploy.
- `cyi:kb-propose` — Propose durable knowledge from the work just done (a solved error with its symptom, a decision with its reason, a hidden trap) as a CloseYourIt KB page held for human review. Use at the end of a session, when an end-of-session hook asks, or when asked to save what was learned.
- `cyi:kb-consolidate` — File accepted CloseYourIt knowledge pages into the knowledge-base repo and record the consolidation.
- `cyi:setup-init` — One-time setup of a repository for the CloseYourIt skills: check the cyi login, find the project key, record branch, changelog, version files, release and test command in AGENTS.md or CLAUDE.md, report the machine variables.
- `cyi:setup-map` — Map of the CloseYourIt skills: which one fits your situation, and which ones start only by hand.
- `cyi:tickets-triage` — First step of the automated CloseYourIt ticket flow. Use to triage a single ticket by code: classify its area, risk and required capabilities, decide whether it needs human approval or a clarification question, and mark it workable. Input (the dispatch block, first line) is a ticket code such as CYRA-132. Read-only (planning): it inspects the ticket and, when a decision is missing, asks for it through the result; it does not implement changes, open PRs, or move the ticket past triage. Do not use to implement a fix (that is the autopilot skill) or to write the plan (that is plan).
- `cyi:tickets-plan` — Second step of the automated CloseYourIt ticket flow. Use to produce a structured decision packet for a triaged ticket: interventions, source references, risks, acceptance scenarios, and a verifiable Definition of Done, grounded in the actual source and local conventions, then submit it for CTO approval. Input (the dispatch block, first line) is a ticket code such as CYRA-132. Read-only (planning): it does not implement changes. Do not use to implement (that is the autopilot skill) or to classify (triage).
- `cyi:tickets-implement` — Third step of the automated CloseYourIt ticket flow. Use to implement an APPROVED ticket in the isolated worktree, run the repository quality gate, self-verify against the approved plan, iterate at most twice, then deliver: push the ticket/<CODE> branch and open a draft PR. The ticket status is not yours to move — the server writes it when it registers the delivery. Input (the dispatch block, first line) is a ticket code such as CYRA-132. Never merges into main and never marks the ticket Resolved. Do not use before the plan is CTO-approved, and do not use to release (that is the closer-staging / closer-production skills).
- `cyi:tickets-release-staging` — Fourth step of the automated CloseYourIt ticket flow. Use AFTER a human approves the PR: merge the ticket branch to main and cut the STAGING release. A PRERELEASE tag vX.Y.Z-beta.N is cut ONLY where a staging channel actually exists: a repo with config/deploy.yml (the tag deploys staging) or closeyourit-automator (the tag opens the beta channel). Everywhere else the branch is merged and nothing else — no tag: there the tag published to everyone, or moved the «latest» bookmark every machine follows, or did nothing at all without failing. Input (the dispatch block, first line) is a ticket code such as CYRA-132. A deterministic release action — it never deploys locally: tags trigger GitHub Actions. Do not use before human approval of the PR, and do not cut the production (stable) tag here (that is the closer-production skill).
- `cyi:tickets-release-production` — Fifth and last step of the automated CloseYourIt ticket flow. Use AFTER the staging release is green: cut the PRODUCTION release — a STABLE tag vX.Y.Z (no dash) on the same commit, which runs the production chain on a Kamal repo (staging redeploy → changelog → manual approval → prod) or publishes the stable channel on an artifact repo. Input (the dispatch block, first line) is a ticket code such as CYRA-132. A deterministic release action — it never deploys locally: tags trigger GitHub Actions, and a human still approves production. Do not use before the staging release is verified green.
- `cyi:code-deadcode-find` — Map the code nobody calls in a RAILS repository (only Rails: Nuxt auto-imports by convention, TS/oclif loads by path — the census would lie there). Runs scripts/dead_code_inventory.mjs, reads it with the three-axis model (family, static evidence, coverage), reports candidates WITH their proofs AND their blind spots, and never deletes anything. Ticket mode only on explicit request. Trigger: "codice morto", "dead code", "cosa non viene mai chiamato", "mappa del codice non usato".

## Withdrawing a version

Delete the GitHub Release, or mark it as a prerelease. Never reuse or move a tag.
