#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# La soglia dei tentativi la legge dall'ambiente: fissata qui, il test non dipende da come e' avviato.
export AUTOPILOT_STERILE_MAX=2

# Un ticket per categoria: se una regola di classificazione cambia, qui si vede subito.
cat > "$TMP/fixture.json" <<'JSON'
{
  "statuses": [
    {"label": "Open", "code": "open"},
    {"label": "In Progress", "code": "in_progress"},
    {"label": "In Review", "code": "in_review"},
    {"label": "Resolved", "code": "resolved"}
  ],
  "projects": {
    "TEST": {
      "list": [
        {"code": "TEST-1", "status": "Open"},
        {"code": "TEST-2", "status": "Open"},
        {"code": "TEST-3", "status": "In Review"},
        {"code": "TEST-4", "status": "Open"},
        {"code": "TEST-5", "status": "Open"},
        {"code": "TEST-6", "status": "Open"},
        {"code": "TEST-7", "status": "In Progress"},
        {"code": "TEST-8", "status": "Open"},
        {"code": "TEST-9", "status": "Resolved"},
        {"code": "TEST-10", "status": "Open"},
        {"code": "TEST-11", "status": "Open"},
        {"code": "TEST-12", "status": "Open"},
        {"code": "TEST-13", "status": "Open"},
        {"code": "TEST-14", "status": "Open"}
      ],
      "dependencies": {
        "TEST-12": [{"id": "d1", "hidden": false, "code": "TEST-1", "title": "pronto low", "done": false,
                     "status": {"code": "open", "category": "open", "label": "Open"}},
                    {"id": "d2", "hidden": false, "code": "TEST-9", "title": "gia fatto", "done": true,
                     "status": {"code": "resolved", "category": "done", "label": "Resolved"}},
                    {"id": "d3", "hidden": true, "code": null, "title": null, "done": false,
                     "status": {"code": "in_review", "category": "in_progress", "label": "In Review"}}],
        "TEST-13": [{"id": "d4", "hidden": false, "code": "TEST-8", "title": "pronto high bug", "done": false,
                     "status": {"code": "open", "category": "open", "label": "Open"}}],
        "TEST-14": [{"id": "d5", "hidden": false, "code": "TEST-9", "title": "gia fatto", "done": true,
                     "status": {"code": "resolved", "category": "done", "label": "Resolved"}}]
      },
      "show": {
        "TEST-1": {"code": "TEST-1", "title": "pronto low", "kind": "story", "priority": "Low",
                   "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                   "scenarios": [{"title": "s"}], "comments": []},
        "TEST-2": {"code": "TEST-2", "title": "in attesa", "kind": "bug", "priority": "High",
                   "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                   "scenarios": [{"title": "s"}],
                   "comments": [{"id": "c1", "body": "DOMANDE: quale? <!-- cyi:tickets-autopilot:waiting:v1 cycle=1 -->"}]},
        "TEST-3": {"code": "TEST-3", "title": "da approvare", "kind": "bug", "priority": "High",
                   "status": "In Review", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                   "scenarios": [{"title": "s"}], "comments": []},
        "TEST-4": {"code": "TEST-4", "title": "bloccato", "kind": "task", "priority": "High",
                   "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "blocked", "agent_eligibility_reason": "tocca la produzione",
                   "conditions": [{"text": "fatto"}], "scenarios": [{"title": "s"}], "comments": []},
        "TEST-5": {"code": "TEST-5", "title": "senza dod", "kind": "bug", "priority": "High",
                   "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [], "scenarios": [{"title": "s"}],
                   "comments": []},
        "TEST-6": {"code": "TEST-6", "title": "rientrato", "kind": "bug", "priority": "High",
                   "status": "Open", "reviewer": "Chi Rivede", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                   "scenarios": [{"title": "s"}],
                   "comments": [{"id": "c1", "body": "Manca il caso limite", "author": "Chi Rivede"}]},
        "TEST-7": {"code": "TEST-7", "title": "escalato", "kind": "bug", "priority": "High",
                   "status": "In Progress", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                   "scenarios": [{"title": "s"}],
                   "comments": [{"id": "c1", "body": "serve il team <!-- cyi:tickets-autopilot:escalated:v1 cycle=2 -->"}]},
        "TEST-8": {"code": "TEST-8", "title": "pronto high bug", "kind": "bug", "priority": "High",
                   "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                   "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                   "scenarios": [{"title": "s"}], "comments": []},
        "TEST-10": {"code": "TEST-10", "title": "epic", "kind": "epic", "priority": "High",
                    "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                    "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                    "scenarios": [{"title": "s"}], "comments": []},
        "TEST-11": {"code": "TEST-11", "title": "messo da parte", "kind": "bug", "priority": "High",
                    "status": "Open", "created_at": "2026-01-01T00:00:00+01:00",
                    "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                    "scenarios": [{"title": "s"}],
                    "comments": [{"id": "c1", "body": "Ci ho provato. <!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
                                 {"id": "c2", "body": "Lo lascio al team. <!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"}]},
        "TEST-12": {"code": "TEST-12", "title": "con prerequisiti", "kind": "bug", "priority": "High",
                    "status": "Open", "created_at": "2026-01-01T00:00:00+01:00", "blocked": true,
                    "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                    "scenarios": [{"title": "s"}], "comments": []},
        "TEST-13": {"code": "TEST-13", "title": "prerequisiti e senza dod", "kind": "bug", "priority": "High",
                    "status": "Open", "created_at": "2026-01-01T00:00:00+01:00", "blocked": true,
                    "agent_eligibility": "allowed", "conditions": [], "scenarios": [{"title": "s"}],
                    "comments": []},
        "TEST-14": {"code": "TEST-14", "title": "prerequisito finito", "kind": "story", "priority": "Medium",
                    "status": "Open", "created_at": "2026-01-01T00:00:00+01:00", "blocked": false,
                    "agent_eligibility": "allowed", "conditions": [{"text": "fatto"}],
                    "scenarios": [{"title": "s"}], "comments": []}
      }
    }
  }
}
JSON

node "$SCRIPT_DIR/census.js" TEST --fixture "$TMP/fixture.json" > "$TMP/out.json"

node -e '
  const project = require(process.argv[1]).projects[0];
  const category = Object.fromEntries(project.tickets.map((t) => [t.code, t.category]));
  const fail = (message) => { console.error(message); process.exit(1); };

  // Il Resolved non entra: si censiscono solo i lavorabili.
  if (project.workable !== 13) fail(`lavorabili attesi 13, trovati ${project.workable}`);
  if (project.tickets.some((t) => t.code === "TEST-9")) fail("un ticket Resolved e finito nel censimento");

  const expected = {
    "TEST-1": "pronto", "TEST-2": "in-attesa-di-risposta", "TEST-3": "da-approvare",
    "TEST-4": "bloccato-per-agenti", "TEST-5": "incompleto", "TEST-6": "rientrato-da-review",
    "TEST-7": "escalato", "TEST-8": "pronto", "TEST-10": "epic", "TEST-11": "messo-da-parte",
    "TEST-12": "in-attesa-di-prerequisiti", "TEST-13": "in-attesa-di-prerequisiti", "TEST-14": "pronto",
  };
  for (const [code, want] of Object.entries(expected)) {
    if (category[code] !== want) fail(`${code}: attesa "${want}", ottenuta "${category[code]}"`);
  }

  // Nessun ticket perso per strada: la somma delle categorie e il totale dei lavorabili.
  const sum = Object.values(project.counts).reduce((a, b) => a + b, 0);
  if (sum !== project.workable) fail(`somma categorie ${sum} diversa da lavorabili ${project.workable}`);

  // Il bug High precede la story Low.
  if (project.order[0] !== "TEST-8") fail(`ordine: atteso TEST-8 per primo, trovato ${project.order[0]}`);
  if (project.order.at(-1) !== "TEST-1") fail(`ordine: attesa TEST-1 per ultima, trovata ${project.order.at(-1)}`);

  // Il motivo del rifiuto e riportato, ma dichiarato come inferenza dal chiamante.
  const back = project.tickets.find((t) => t.code === "TEST-6");
  if (!back.review || !back.review.motivo_presunto.includes("caso limite")) fail("motivo presunto non estratto");
  if (!back.flags.rientrato_da_review) fail("flag rientrato_da_review non impostato");

  // I flag sopravvivono alla categoria unica: TEST-5 e incompleto E senza DoD.
  const incomplete = project.tickets.find((t) => t.code === "TEST-5");
  if (!incomplete.flags.senza_dod || incomplete.flags.senza_scenari) fail("flag DoD/scenari sbagliati");

  // Un messo da parte resta Open sulla board ma il driver lo salta: se finisse in coda, il piano
  // prometterebbe lavoro che non verra fatto.
  if (project.order.includes("TEST-11")) fail("un ticket messo da parte e finito nella coda");
  if (project.order_then.includes("TEST-11")) fail("un ticket messo da parte e finito tra i successivi");
  const aside = project.tickets.find((t) => t.code === "TEST-11");
  if (aside.clarification.attempts !== 2) fail(`tentativi attesi 2, trovati ${aside.clarification.attempts}`);

  // A ticket with unfinished prerequisites is never queued, not even among the follow-ups; a ticket
  // whose prerequisites are all finished is queued like any other.
  for (const code of ["TEST-12", "TEST-13"]) {
    if (project.order.includes(code) || project.order_then.includes(code)) fail(`${code} has open prerequisites but was queued`);
  }
  if (!project.order.includes("TEST-14")) fail("TEST-14 has only finished prerequisites but was not queued");

  // Only the unfinished blockers are listed; a hidden one stays visible as a fact, without a code.
  const waiting = project.tickets.find((t) => t.code === "TEST-12");
  const blockers = (waiting.prerequisites || []).map((p) => p.code);
  if (JSON.stringify(blockers) !== JSON.stringify(["TEST-1", null])) fail(`open prerequisites expected [TEST-1, null], got ${JSON.stringify(blockers)}`);
  if (!waiting.prerequisites[1].hidden) fail("hidden prerequisite lost its hidden flag");
' "$TMP/out.json"

# The human plan names the blockers, so the user knows what to finish first.
node "$SCRIPT_DIR/census.js" TEST --fixture "$TMP/fixture.json" --human > "$TMP/out.txt"
grep -q "TEST-12 aspetta: TEST-1, (nascosto)" "$TMP/out.txt" || { echo "human plan does not list the open prerequisites of TEST-12"; cat "$TMP/out.txt"; exit 1; }

# Il censimento deve usare la STESSA soglia del driver: con due valori diversi mostrerebbe come
# messo da parte un ticket che poi verrebbe lavorato lo stesso.
AUTOPILOT_STERILE_MAX=3 node "$SCRIPT_DIR/census.js" TEST --fixture "$TMP/fixture.json" > "$TMP/out3.json"
node -e '
  const project = require(process.argv[1]).projects[0];
  const t = project.tickets.find((x) => x.code === "TEST-11");
  if (t.category !== "pronto") {
    console.error(`con soglia 3 TEST-11 doveva tornare lavorabile, invece e "${t.category}"`);
    process.exit(1);
  }
' "$TMP/out3.json"

printf 'OK: census\n'
