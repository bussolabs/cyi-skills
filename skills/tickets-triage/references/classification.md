# Ticket classification reference

Guidance for classifying a CloseYourIt ticket into **area**, **capabilities** and **risk**, with
explainable reasons. This encodes the deterministic heuristic the CloseYourIt agent host uses,
but you apply it with semantic judgement over the full ticket text (title + description + technical
analysis + labels). When keywords and meaning disagree, prefer meaning — and always record short
`reasons`. Bias toward flagging **more** risk, never less: an extra human approval is cheap, an
unsupervised dangerous action is not.

## Areas (pick one)

| Area | Signals (examples, IT/EN) |
|---|---|
| `ui` | ui, frontend, css, scss, tailwind, layout, responsive, component, page, form, button, dashboard, view, template, html, style, design, modal, icon, color, font |
| `backend` | backend, api, endpoint, controller, model, database, db, query, sql, table, record, serializer, service, job, worker, route, webhook, server, crud, orm, activerecord, rails, migration, schema, column, field |
| `testing` | test, spec, vitest, rspec, jest, coverage, e2e, mock, fixture, regression, edge case, unit/integration test, assert, stub |
| `ci` | ci/cd, pipeline, github actions, workflow, build, deploy, release, docker, kubernetes, helm, artifact, runner |
| `security` | security, auth, authentication, authorization, login, password, token, jwt, oauth, csrf, xss, injection, vulnerability, cve, encryption, permission, role, rate limit, secret, credentials, 2fa/mfa, gdpr, privacy |
| `performance` | performance, optimize, slow, latency, n+1, cache, memory, throughput, bottleneck, scalability, profiling, benchmark |
| `architecture` | architecture, refactor, design pattern, decouple, boundaries, dependency, coupling, cohesion, microservice, monolith, abstraction, solid, layering, ddd |
| `mixed` | choose when the ticket genuinely needs **both** frontend and backend work |

Rules:
- Score by distinct signals per area; the strongest wins.
- If both `ui` **and** `backend` are clearly present, the area is `mixed`.
- On a tie, the more specialized area wins, in this order:
  `security > performance > architecture > ci > testing > backend > ui`.
- No signal at all → default conservatively to `backend`, and say so in `reasons`.

## Capabilities (one or more)

`frontend, backend, database, testing, ci-cd, security, performance, architecture, deployment`.

Base capabilities from the area:
- ui → `frontend`; backend → `backend`; mixed → `frontend, backend`; testing → `testing`;
  ci → `ci-cd`; security → `security, backend`; performance → `performance`;
  architecture → `architecture`.

Then add **cross-cutting** capabilities whenever their signals appear, regardless of area:
- `database` — database, db, sql, query, migration, table, schema, column, orm, activerecord
- `deployment` — deploy, deploy command, pipeline, ci/cd, release, docker, kubernetes
- `security` — any security signal above
- `testing` — any testing signal above
- `performance` — any performance signal above

## Risk (low | medium | high)

`risk = max(area_base_risk, keyword_risk)`.

Area base risk:
- `security` → **high** (security goes through human review unless explicitly downgraded)
- `ci`, `performance`, `architecture` → **medium**
- `ui`, `backend`, `mixed`, `testing` → **low**

Keyword risk:
- **high** — production, deploy command, migration, irreversible, breaking change, drop table, truncate,
  delete from, data loss, sensitive data, gdpr, encryption, payment/stripe/billing, password,
  secret, credentials, token, authentication, authorization, vulnerability, sql injection, rollback
- **medium** — refactor, architecture, performance, concurrency, race condition, integration,
  deploy/release, cache, scalability, backward-compat, public api, webhook, cron, batch, import,
  export, bulk, reindex
- otherwise **low**

`requires_human_approval` = `risk == high` AND not explicitly approved by a human.

## Output (structured, explainable)

Emit exactly one JSON object, in a fenced `json` block, as the **last thing in the session** — not
through a command. The CloseYourIt agent host reads the final message; anything written after the block, or in
place of it, means the result is never delivered.

```json
{
  "contract_version": 2,
  "code": "ABC-12",
  "category": "backend",
  "capabilities": ["backend", "database"],
  "risk": "high",
  "requires_human_approval": true,
  "reasons": [
    "Area: backend — signals: migration, schema",
    "Capabilities: backend, database",
    "Risk: high — critical signals: migration; area backend base low",
    "High risk: requires human approval before proceeding"
  ],
  "state": "workable"
}
```

`state` is `workable`, `needs-clarification`, `waiting`, or `escalated` (see the clarification
step). Keep `reasons` short and human-readable — this is the explainable routing.

When `state` is `needs-clarification`, also include a `questions` array (1..3). Each question is a
plain-language string or, when the answer is a choice, an object with `body` and 2-3 `options`, at
most one `recommended`. The server records them as the `Clarification` **and** posts them on the ticket for the
person to answer — you never post the comment yourself, and there is no command with which you
could: a question ends with `?`, which guardrails reject on any command line.

```json
{
  "contract_version": 2,
  "code": "ABC-12",
  "category": "mixed",
  "capabilities": ["frontend", "backend"],
  "risk": "medium",
  "requires_human_approval": false,
  "reasons": ["Missing a required functional decision to plan responsibly"],
  "state": "needs-clarification",
  "questions": [
    "What should happen on logout?",
    {
      "body": "Does it apply to all roles?",
      "options": [
        {"label": "Yes, to every role", "recommended": true},
        {"label": "Only to administrators"}
      ]
    }
  ]
}
```
