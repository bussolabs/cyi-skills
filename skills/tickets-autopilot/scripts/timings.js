#!/usr/bin/env node

// timings.js — quanto e durato davvero un ticket, per progetto.
//
// Legge i driver log delle run passate e misura l'intervallo TICKET-START → TICKET-MERGED
// dello stesso codice. Serve al piano di lavorazione: senza un numero misurato la stima
// sarebbe inventata, e una stima inventata su una coda da decine di ticket e peggio di
// nessuna stima.
//
// Conta SOLO i mergiati: un NOCHANGE dura nove secondi (limite di sessione) e un WAITING
// finisce appena il worker fa la domanda. Mediarli col lavoro vero schiaccerebbe la
// mediana verso il basso e prometterebbe tempi che non esistono.
//
// Uso:
//   node timings.js            → JSON { "ABC": 41, ..., "_default": 26, "_samples": {...} }
//   node timings.js --human    → tabella leggibile

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Project keys may contain digits (`AB1-7`): the server allows [A-Z0-9]+.
const LINE = /^\[(\w+) (\d{2}):(\d{2}):(\d{2})\] TICKET-(START|MERGED) ([A-Z0-9]+-\d+)/;

function logDirectories() {
  const dirs = [];
  const workdir = process.env.AUTOPILOT_WORKDIR
    || path.join(process.env.SCRATCH || "/tmp", "cyi:tickets-autopilot");
  dirs.push(path.join(workdir, "logs"));

  // Runs launched as Claude Code jobs leave their logs under <config dir>/jobs/<id>/tmp/...
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  const jobs = path.join(configDir, "jobs");
  if (fs.existsSync(jobs)) {
    for (const entry of fs.readdirSync(jobs, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      dirs.push(path.join(jobs, entry.name, "tmp", "cyi:tickets-autopilot", "logs"));
    }
  }
  return dirs.filter((d) => fs.existsSync(d));
}

function driverLogs() {
  const files = [];
  for (const dir of logDirectories()) {
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith(".driver.log")) files.push(path.join(dir, name));
    }
  }
  return files;
}

// I log portano l'ora ma non la data: una run a cavallo di mezzanotte darebbe una durata
// negativa. Un giorno intero e il massimo recuperabile senza inventare la data.
function minutesBetween(startSeconds, endSeconds) {
  let delta = endSeconds - startSeconds;
  if (delta < 0) delta += 24 * 3600;
  return delta / 60;
}

function collect() {
  const durations = {};
  for (const file of driverLogs()) {
    const started = new Map();
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const m = line.match(LINE);
      if (!m) continue;
      const [, key, hh, mm, ss, event, code] = m;
      const seconds = Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
      if (event === "START") {
        started.set(code, seconds);
      } else if (started.has(code)) {
        (durations[key] ||= []).push(minutesBetween(started.get(code), seconds));
        started.delete(code);
      }
    }
  }
  return durations;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medians() {
  const durations = collect();
  const all = Object.values(durations).flat();
  const result = { _default: all.length ? Math.round(median(all)) : 30, _samples: {} };
  for (const [key, values] of Object.entries(durations)) {
    result[key] = Math.round(median(values));
    result._samples[key] = values.length;
  }
  result._samples._default = all.length;
  return result;
}

module.exports = { medians };

if (require.main === module) {
  const data = medians();
  if (process.argv.includes("--human")) {
    const keys = Object.keys(data).filter((k) => !k.startsWith("_")).sort();
    if (!keys.length) {
      process.stdout.write("Nessuna run passata nei log: uso 30 min come stima di partenza.\n");
    } else {
      process.stdout.write("PROGETTO  MEDIANA  TICKET MISURATI\n");
      for (const key of keys) {
        process.stdout.write(`${key.padEnd(9)} ${String(data[key]).padStart(4)} min ${String(data._samples[key]).padStart(9)}\n`);
      }
      process.stdout.write(`\nfallback  ${String(data._default).padStart(4)} min ${String(data._samples._default).padStart(9)} (tutti i progetti)\n`);
    }
  } else {
    process.stdout.write(`${JSON.stringify(data)}\n`);
  }
}
