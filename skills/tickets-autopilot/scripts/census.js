#!/usr/bin/env node

// census.js — legge la coda PRIMA di lavorarla.
//
// Senza questo, l'autopilot parte alla cieca: enumera i codici e comincia, senza sapere
// quanti ticket sono davvero lavorabili, quali sono bloccati per gli agenti, quali sono
// tornati indietro da una review e quali non hanno nemmeno una Definition of Done da
// soddisfare. Il censimento risponde a quelle domande prima che nasca il primo worktree.
//
// Uso:
//   node census.js ABC XYZ             → JSON completo su stdout
//   node census.js ABC --human          → il piano di lavorazione, da relayare all'utente
//
// SOLA LETTURA: usa esclusivamente `tickets statuses`, `tickets list`, `tickets show` e
// `tickets dependencies list`.
// Non cambia stati, non commenta, non prende in carico niente.

const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { classify, anyAutopilotMarker } = require("./clarification-state.js");
const { medians } = require("./timings.js");

const run = promisify(execFile);

// Gli stati sono lookup per-organizzazione: le label si rinominano, i code no. Filtrare
// per label e la trappola che ha gia morso i reset di stato del driver (vedi gotchas).
const WORKABLE = new Set(["open", "in_progress", "in_review"]);
const CONCURRENCY = 6;
const PRIORITY_ORDER = { High: 0, Medium: 1, Low: 2 };
const KIND_ORDER = { bug: 0, story: 1, task: 1, epic: 3 };

const CATEGORIES = [
  "escalato",
  "messo-da-parte",
  "in-attesa-di-risposta",
  "da-approvare",
  "bloccato-per-agenti",
  "da-decidere",
  "in-attesa-di-prerequisiti",
  "epic",
  "incompleto",
  "rientrato-da-review",
  "pronto",
  "errore-lettura",
];

const LABELS = {
  "pronto": "pronti da lavorare",
  "rientrato-da-review": "rientrati da una review",
  "incompleto": "senza scenari o Definition of Done",
  "epic": "epic (contenitori, si lavorano i figli)",
  "da-decidere": "in attesa di una decisione sugli agenti",
  "in-attesa-di-prerequisiti": "in attesa di prerequisiti non ancora finiti (Resolved o Closed)",
  "bloccato-per-agenti": "riservati a una persona",
  "da-approvare": "in attesa della tua approvazione",
  "in-attesa-di-risposta": "in attesa di una tua risposta",
  "escalato": "escalati, serve il team",
  "messo-da-parte": "messi da parte dopo piu' tentativi a vuoto (rispondi al ticket per rimetterli in coda)",
  "errore-lettura": "non leggibili",
};

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

// --fixture serve ai test: la classificazione va provata senza un backend vivo, altrimenti
// le categorie derivano finche' nessuno se ne accorge. Stesso ruolo di --mapping-file in
// discover-repositories.js.
let fixture = null;

async function cyi(args) {
  if (fixture) return serveFromFixture(args);
  const { stdout } = await run("cyi", [...args, "--json"], { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

function serveFromFixture(args) {
  const [, command] = args;
  if (command === "statuses") return { data: fixture.statuses || [] };

  const key = args[args.indexOf("-p") + 1];
  const project = (fixture.projects || {})[key];
  if (!project) fail(`Fixture senza il progetto ${key}`);

  if (command === "list") {
    const perPage = fixture.per_page || 10;
    const page = Number(args[args.indexOf("--page") + 1] || 1);
    const all = project.list || [];
    return {
      data: all.slice((page - 1) * perPage, page * perPage),
      meta: { page, per: perPage, total: all.length, total_pages: Math.max(1, Math.ceil(all.length / perPage)) },
    };
  }

  if (command === "dependencies") {
    // The real CLI prints a bare array for `dependencies list --json`, not a `data` envelope.
    return (project.dependencies || {})[args[3]] || [];
  }

  if (command === "show") {
    const detail = (project.show || {})[args[2]];
    if (!detail) fail(`Fixture senza il ticket ${args[2]}`);
    return { data: detail };
  }

  fail(`Comando non previsto nella fixture: ${args.join(" ")}`);
}

async function statusCodeByLabel() {
  const payload = await cyi(["tickets", "statuses"]);
  const map = new Map();
  for (const status of payload.data || []) map.set(status.label, status.code);
  if (!map.size) fail("Nessuno stato ticket restituito: senza la mappa degli stati non so cosa e lavorabile");
  return map;
}

async function listAll(key) {
  const tickets = [];
  let page = 1;
  for (;;) {
    const payload = await cyi(["tickets", "list", "-p", key, "--page", String(page)]);
    tickets.push(...(payload.data || []));
    const meta = payload.meta || {};
    if (!meta.total_pages || page >= meta.total_pages) return { tickets, total: meta.total ?? tickets.length };
    page += 1;
  }
}

// Pool a concorrenza fissa: 85 `tickets show` in serie sono ~40 secondi di attesa prima
// ancora di mostrare il piano, sei alla volta li portano sotto i dieci.
async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

function backFromReview(ticket, comments, statusCode) {
  if (!ticket.reviewer) return null;
  if (statusCode !== "open" && statusCode !== "in_progress") return null;
  const last = comments[comments.length - 1];
  const body = typeof last?.body === "string" ? last.body : "";
  if (!body || anyAutopilotMarker.test(body)) return null;
  // Il rifiuto di review e un commento normale col solo testo del motivo: il dato
  // strutturato vive nell'evento `review_rejected`, che la CLI non espone. Quindi
  // questa e un'inferenza, e va detto a chi legge.
  return { author: last.author || "", at: last.created_at || "", motivo_presunto: body.slice(0, 240) };
}

// `blocked` comes from the server: true while at least one prerequisite is not in a status of
// category done (Resolved/Closed; In Review is not done). The list of blockers is only fetched for
// blocked tickets, so an unblocked queue costs no extra calls. A hidden blocker (another project
// this account cannot see) stays listed as a fact, with a null code.
async function openPrerequisites(code, key) {
  const payload = await cyi(["tickets", "dependencies", "list", code, "-p", key]);
  const rows = Array.isArray(payload) ? payload : payload.data || [];
  return rows
    .filter((row) => row.done !== true)
    .map((row) => ({
      code: row.hidden ? null : row.code || null,
      title: row.hidden ? null : row.title || null,
      status: row.status?.code || null,
      hidden: Boolean(row.hidden),
    }));
}

function categorize(ticket, statusCode, prerequisites) {
  const comments = Array.isArray(ticket.comments) ? ticket.comments : [];
  // La soglia e' la stessa che usera' il driver: con due valori diversi il piano mostrerebbe come
  // "messo da parte" un ticket che poi verrebbe lavorato lo stesso.
  const clarification = classify(comments, {
    sterileMax: Number(process.env.AUTOPILOT_STERILE_MAX) || undefined,
  });
  const review = backFromReview(ticket, comments, statusCode);
  const flags = {
    senza_dod: !(ticket.conditions || []).length,
    senza_scenari: !(ticket.scenarios || []).length,
    rientrato_da_review: Boolean(review),
  };

  let category;
  if (clarification.state === "escalated") category = "escalato";
  // Prima di "pronto", e prima ancora dello stato del ticket: sulla board resta Open, ma il driver
  // lo salta. Contarlo tra i pronti significherebbe promettere lavoro che non verra' fatto.
  else if (clarification.state === "sterile") category = "messo-da-parte";
  else if (clarification.state === "waiting") category = "in-attesa-di-risposta";
  else if (statusCode === "in_review") category = "da-approvare";
  else if (ticket.agent_eligibility === "blocked") category = "bloccato-per-agenti";
  else if (ticket.agent_eligibility === "pending") category = "da-decidere";
  // Before epic/incompleto/rientrato: those feed `order_then`, and a blocked ticket must never be
  // queued — the server refuses to move it to In Progress anyway.
  else if (ticket.blocked) category = "in-attesa-di-prerequisiti";
  else if (ticket.kind === "epic") category = "epic";
  else if (flags.senza_dod || flags.senza_scenari) category = "incompleto";
  else if (review) category = "rientrato-da-review";
  else category = "pronto";

  return {
    code: ticket.code,
    title: ticket.title,
    kind: ticket.kind,
    priority: ticket.priority,
    status: ticket.status,
    status_code: statusCode,
    parent: ticket.parent || null,
    assignee: ticket.assignee || null,
    reviewer: ticket.reviewer || null,
    created_at: ticket.created_at,
    updated_at: ticket.updated_at,
    agent_eligibility: ticket.agent_eligibility,
    agent_eligibility_reason: ticket.agent_eligibility === "blocked" ? ticket.agent_eligibility_reason : null,
    comments_count: comments.length,
    prerequisites: ticket.blocked ? prerequisites : [],
    clarification,
    review,
    flags,
    category,
  };
}

function workOrder(a, b) {
  const priority = (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9);
  if (priority) return priority;
  const kind = (KIND_ORDER[a.kind] ?? 2) - (KIND_ORDER[b.kind] ?? 2);
  if (kind) return kind;
  // I figli della stessa epic restano vicini: cambiare contesto a ogni ticket costa al
  // worker piu del riordino.
  const parent = (a.parent || "~").localeCompare(b.parent || "~");
  if (parent) return parent;
  return String(a.created_at).localeCompare(String(b.created_at));
}

async function censusProject(key, codeByLabel) {
  const { tickets, total } = await listAll(key);
  const workable = tickets.filter((t) => WORKABLE.has(codeByLabel.get(t.status)));

  const detailed = await pool(workable, CONCURRENCY, async (t) => {
    try {
      const payload = await cyi(["tickets", "show", t.code, "-p", key]);
      const prerequisites = payload.data?.blocked ? await openPrerequisites(t.code, key) : [];
      return categorize(payload.data, codeByLabel.get(t.status), prerequisites);
    } catch (error) {
      return {
        code: t.code,
        title: t.title,
        category: "errore-lettura",
        error: String(error.message || error).slice(0, 200),
      };
    }
  });

  const byCategory = {};
  for (const name of CATEGORIES) byCategory[name] = [];
  for (const t of detailed) byCategory[t.category].push(t);

  const order = [...byCategory.pronto].sort(workOrder);
  const then = [...byCategory["rientrato-da-review"], ...byCategory.incompleto].sort(workOrder);

  return {
    key,
    total_tickets: total,
    workable: detailed.length,
    counts: Object.fromEntries(CATEGORIES.map((c) => [c, byCategory[c].length])),
    order: order.map((t) => t.code),
    order_then: then.map((t) => t.code),
    tickets: detailed,
  };
}

function hours(minutes) {
  if (minutes < 90) return `${Math.round(minutes)} min`;
  return `${(minutes / 60).toFixed(1).replace(".", ",")} ore`;
}

function humanReport(projects, timings) {
  const lines = [];
  let longest = 0;
  let totalReady = 0;

  for (const project of projects) {
    const c = project.counts;
    const perTicket = timings[project.key] ?? timings._default;
    const samples = timings._samples[project.key] ?? 0;
    const queue = c.pronto + c["rientrato-da-review"] + c.incompleto;
    const estimate = queue * perTicket;
    longest = Math.max(longest, estimate);
    totalReady += queue;

    lines.push(`${project.key} — ${project.workable} lavorabili su ${project.total_tickets} totali`);
    if (!project.workable) {
      lines.push("  · nessun ticket lavorabile: non c'e' niente da mettere in coda");
      lines.push("");
      continue;
    }
    for (const name of CATEGORIES) {
      if (c[name]) lines.push(`  · ${c[name]} ${LABELS[name]}`);
    }
    if (project.order.length) {
      lines.push(`  · ordine di lavorazione: ${project.order.slice(0, 10).join(", ")}${project.order.length > 10 ? ` … (+${project.order.length - 10})` : ""}`);
    }
    if (project.order_then.length) {
      lines.push(`  · poi, se dai l'ok: ${project.order_then.slice(0, 6).join(", ")}${project.order_then.length > 6 ? ` … (+${project.order_then.length - 6})` : ""}`);
    }
    if (queue) {
      const basis = samples ? `mediana misurata su ${samples} ticket` : "nessun dato per questo progetto, uso la mediana generale";
      lines.push(`  · stima: ${queue} ticket × ${perTicket} min (${basis}) = ${hours(estimate)} in fila`);
    } else {
      lines.push("  · niente da mettere in coda qui: i lavorabili sono tutti in attesa di te");
    }

    const blocked = project.tickets.filter((t) => t.category === "bloccato-per-agenti").slice(0, 3);
    for (const t of blocked) {
      if (t.agent_eligibility_reason) lines.push(`  · ${t.code} riservato a te: ${t.agent_eligibility_reason.slice(0, 120)}`);
    }
    const aside = project.tickets.filter((t) => t.category === "messo-da-parte").slice(0, 3);
    for (const t of aside) {
      lines.push(`  · ${t.code} messo da parte dopo ${t.clarification.attempts} tentativi: rispondi sul ticket e torna in coda`);
    }
    const waiting = project.tickets.filter((t) => t.category === "in-attesa-di-prerequisiti").slice(0, 5);
    for (const t of waiting) {
      const blockers = t.prerequisites.map((p) => p.code || "(nascosto)").join(", ") || "prerequisiti non leggibili";
      lines.push(`  · ${t.code} aspetta: ${blockers}`);
    }
    const back = project.tickets.filter((t) => t.flags?.rientrato_da_review).slice(0, 3);
    for (const t of back) {
      lines.push(`  · ${t.code} sembra rientrato da una review — motivo presunto: "${t.review.motivo_presunto.slice(0, 100)}"`);
    }
    lines.push("");
  }

  if (!totalReady) {
    lines.push("TOTALE");
    lines.push("  · niente da lavorare: nessun ticket in coda, non serve avviare i driver");
    return lines.join("\n");
  }

  lines.push("TOTALE");
  lines.push(`  · ${totalReady} ticket in coda su ${projects.length} progetti`);
  lines.push(`  · i progetti girano in parallelo, quindi il tempo vero e' il piu' lungo: ~${hours(longest)}`);
  const waves = Math.ceil(totalReady / 30);
  if (waves > 1) {
    lines.push(`  · oltre le ~30 sessioni si tocca il limite: servono ~${waves} ondate, con l'attesa del reset in mezzo`);
  }
  if (longest > 8 * 60) {
    lines.push("  · e' piu' di una giornata di lavoro: conviene tagliare la coda ai primi N per priorita' invece di avviarla intera");
  }
  lines.push("  · le stime vengono dai tempi reali delle run passate, non da una previsione: valgono come ordine di grandezza");

  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const human = args.includes("--human");
  const fixtureIndex = args.indexOf("--fixture");
  if (fixtureIndex >= 0) {
    fixture = JSON.parse(require("node:fs").readFileSync(args[fixtureIndex + 1], "utf8"));
    args.splice(fixtureIndex, 2);
  }
  const keys = args.filter((a) => !a.startsWith("--"));
  if (!keys.length) fail("Uso: node census.js <PROJECT_KEY...> [--human] [--fixture <file>]");

  const codeByLabel = await statusCodeByLabel();
  const projects = [];
  for (const key of keys) {
    try {
      projects.push(await censusProject(key, codeByLabel));
    } catch (error) {
      fail(`Censimento fallito su ${key}: ${error.message || error}`);
    }
  }

  if (human) {
    process.stdout.write(`${humanReport(projects, medians())}\n`);
  } else {
    process.stdout.write(`${JSON.stringify({ projects, timings: medians() }, null, 2)}\n`);
  }
}

main().catch((error) => fail(`Censimento interrotto: ${error.message || error}`));
