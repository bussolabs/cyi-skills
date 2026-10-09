#!/usr/bin/env node

// Legge da stdin il JSON di `cyi tickets comments --json` e determina se un ticket
// puo essere lavorato. I commenti CloseYourIt sono la fonte di verita: nessuno
// stato locale da sincronizzare o ripulire.
//
// Eseguibile (il driver lo usa cosi) E modulo: census.js importa `classify` per
// classificare i ticket senza duplicare le regex dei marcatori — due copie che
// divergono sono esattamente il modo in cui un ticket resta in attesa per sempre.
//
// With --language it reads `tickets show --json` (or the comments array) and prints the ticket's
// language, `it` or `en`: see ticketLanguage below.

const fs = require("node:fs");

const markerPattern = /<!--\s*cyi:tickets-autopilot:(waiting|resumed|escalated|sterile):v1(?:\s+(?:cycle|attempt)=(\d+))?\s*-->/i;
const anyAutopilotMarker = /<!--\s*cyi:tickets-autopilot:[a-z-]+:v\d+[^>]*-->/i;

// Quanti tentativi a vuoto bastano per lasciare il ticket a una persona. Il driver passa la sua
// AUTOPILOT_STERILE_MAX; il censimento usa questo default. Il numero vive in un posto solo.
const DEFAULT_STERILE_MAX = 2;

const isHuman = (comment) => {
  const body = typeof comment?.body === "string" ? comment.body : "";
  return !anyAutopilotMarker.test(body);
};

// classify(comments, options) — comments e l'array di `cyi tickets comments --json` (oppure
// il campo `comments` di `tickets show --json`, che ha la stessa forma).
function classify(comments, { sterileMax = DEFAULT_STERILE_MAX } = {}) {
  let cycles = 0;
  let latestControl = null;

  // I tentativi si contano DOPO l'ultima risposta umana, non dall'inizio dei tempi: ogni volta che
  // una persona interviene il ticket si riprende i suoi tentativi, senza contatori da azzerare a
  // mano e senza comandi da ricordare.
  let lastHuman = -1;
  comments.forEach((comment, index) => {
    if (isHuman(comment)) lastHuman = index;
  });

  let attempts = 0;
  comments.forEach((comment, index) => {
    const body = typeof comment?.body === "string" ? comment.body : "";
    const marker = body.match(markerPattern);
    if (!marker) return;

    const type = marker[1].toLowerCase();
    const cycle = marker[2] ? Number(marker[2]) : null;
    if (type === "waiting") cycles = Math.max(cycles, cycle || cycles + 1);
    if (type === "sterile" && index > lastHuman) attempts += 1;
    latestControl = { type, cycle, index, id: comment.id || "" };
  });

  let state = "ready";
  let hasReply = false;
  let questionId = "";

  if (latestControl?.type === "escalated") {
    state = "escalated";
  } else if (latestControl?.type === "waiting") {
    questionId = latestControl.id;
    hasReply = comments.slice(latestControl.index + 1).some(isHuman);
    state = hasReply ? "ready" : "waiting";
  } else if (latestControl?.type === "sterile") {
    hasReply = comments.slice(latestControl.index + 1).some(isHuman);
    state = !hasReply && attempts >= sterileMax ? "sterile" : "ready";
  }

  return { state, cycles, has_reply: hasReply, question_id: questionId, attempts };
}

// Cheap, deterministic guess of a ticket's language (it/en) for the text the driver itself writes to
// the customer. Stopwords only: the two languages share almost none, and a short ticket body is
// enough. Undecidable text gives null, and the caller falls back to English.
const STOPWORDS = {
  it: new Set(["il", "lo", "la", "gli", "le", "un", "una", "di", "che", "non", "per", "con", "è", "e", "sono", "del", "della", "nel", "nella", "quando", "come", "anche", "ma", "perché", "più", "questo", "questa", "ci", "si", "ho", "abbiamo", "noi", "niente", "ancora", "dopo", "se", "da"]),
  en: new Set(["the", "an", "of", "that", "not", "for", "with", "is", "are", "was", "when", "how", "also", "but", "this", "it", "we", "our", "you", "does", "nothing", "still", "any", "and", "to", "on", "after", "if", "from"]),
};

function detectLanguage(text) {
  const words = String(text || "").toLowerCase().match(/[\p{L}']+/gu) || [];
  let it = 0;
  let en = 0;
  for (const word of words) {
    if (STOPWORDS.it.has(word)) it += 1;
    if (STOPWORDS.en.has(word)) en += 1;
  }
  if (Math.max(it, en) < 2 || it === en) return null;
  return it > en ? "it" : "en";
}

// ticketLanguage(data) — `data` is either `tickets show --json` data (an object with description,
// title and comments) or the `tickets comments --json` array. The latest human comment speaks
// first: it is how the customer writes today; then the description and the title.
function ticketLanguage(data) {
  const comments = Array.isArray(data) ? data : Array.isArray(data?.comments) ? data.comments : [];
  const texts = comments.filter(isHuman).map((comment) => comment.body).reverse();
  if (!Array.isArray(data)) texts.push(data?.description, data?.title);
  for (const text of texts) {
    const language = detectLanguage(text);
    if (language) return language;
  }
  return "en";
}

module.exports = { classify, markerPattern, anyAutopilotMarker, DEFAULT_STERILE_MAX, detectLanguage, ticketLanguage };

if (require.main === module) {
  const fail = (message) => {
    process.stderr.write(`${message}\n`);
    process.exit(2);
  };

  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch (error) {
    fail(`JSON commenti non valido: ${error.message}`);
  }

  if (process.argv.includes("--language")) {
    process.stdout.write(`${ticketLanguage(payload?.data ?? [])}\n`);
    process.exit(0);
  }

  if (!payload || !Array.isArray(payload.data)) {
    fail("Il JSON commenti non contiene data[]");
  }

  const maxIndex = process.argv.indexOf("--sterile-max");
  const sterileMax = maxIndex >= 0 ? Number(process.argv[maxIndex + 1]) : DEFAULT_STERILE_MAX;
  if (!Number.isInteger(sterileMax) || sterileMax < 1) fail("--sterile-max vuole un intero >= 1");

  const result = classify(payload.data, { sterileMax });

  if (process.argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    process.stdout.write(
      `${result.state}\t${result.cycles}\t${result.has_reply ? "1" : "0"}\t${result.question_id}\t${result.attempts}\n`,
    );
  }
}
