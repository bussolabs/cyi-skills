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
| `CLOSEYOURIT_MEMORY_ROOT` | Folder of your agent's file memories, if it keeps them | `kb-supersede` says so and skips them |
| `CLOSEYOURIT_LANG` | Language for replies, reports and ticket text (`en`, `it`, `de`…) | The conversation's language; the ticket's when unattended |
| `CLOSEYOURIT_SECRETS_SYNC` | `ask` or `auto`: whether `cyi secrets sync` asks first | `ask` |
| `AUTOPILOT_NOTIFY_CMD` | Command that receives autopilot alerts as its last argument | No notifications |

## Skills

- `cyi:tickets-manage` — CloseYourIt tickets and signals through the `cyi` CLI: create, deduplicate, inspect, update or comment on a ticket, or look up one error, log or monitor already identified. Use whenever the user says ticket without naming Jira or GitHub, or mentions closeyour.it or `cyi`.
- `cyi:tickets-autopilot` — Work a CloseYourIt ticket autonomously, from claim to pull request. The steps ship with the cyi CLI: this skill only points to `cyi skills get autopilot`.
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
- `cyi:kb-supersede` — When a new decision replaces an old choice (provider, library, rule), find and fix stale knowledge in the knowledge-base repo, the CloseYourIt KB and agent memories, and record the change. Use for «da X a Y», «passiamo a», «non usiamo più», or when an end-of-session hook asks.
- `cyi:setup-init` — One-time setup of a repository for the CloseYourIt skills: check the cyi login, find the project key, record branch, changelog, version files, release and test command in AGENTS.md or CLAUDE.md, report the machine variables.
- `cyi:setup-map` — Map of the CloseYourIt skills: which one fits your situation, and which ones start only by hand.
- `cyi:tickets-triage` — Triage a CloseYourIt ticket before anyone works it: read it, classify it, ask only the missing decisions. The steps ship with the cyi CLI: this skill only points to `cyi skills get triage`.
- `cyi:tickets-plan` — Write the technical plan of a CloseYourIt ticket from the code and the project knowledge. The steps ship with the cyi CLI: this skill only points to `cyi skills get plan`.
- `cyi:tickets-implement` — Step 3 of the automated CloseYourIt ticket flow, run by the agent host on an APPROVED ticket (code on the dispatch's first line): implements in the worktree, runs the quality gate, pushes ticket/<CODE> and opens a draft PR. Never merges into main, never moves the status. Not to release.
- `cyi:tickets-release-staging` — Step 4 of the automated CloseYourIt ticket flow, run by the agent host after a person approves the work: merges ticket/<CODE> into main and, only where a staging channel exists, pushes a prerelease tag vX.Y.Z-beta.N. CI deploys; never a local deploy. Not for the stable tag.
- `cyi:tickets-release-production` — Step 5 of the automated CloseYourIt ticket flow, run by the agent host after a green staging: puts the STABLE tag vX.Y.Z on the sealed commit (code on the dispatch's first line). The project's CI deploys or publishes; never a local deploy. Not before staging is verified green.
- `cyi:code-deadcode-find` — Map the code nobody calls in a Rails repository: census, three-axis reading (family, static evidence, coverage), candidates with proofs and blind spots. Never deletes; tickets only on explicit request. Trigger: "codice morto", "dead code", "cosa non viene mai chiamato".
- `cyi:closeyourit-design-system` — Design system for closeyourit-rails member and Valhalla pages: tables, cards, kanban boards, forms, detail pages, page headers, empty, loading and error states, Ui:: components. Use when creating, rebuilding or reviewing such a page or editing ERB under app/views; also «rifai la pagina».

## Withdrawing a version

Delete the GitHub Release, or mark it as a prerelease. Never reuse or move a tag.
