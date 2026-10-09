#!/usr/bin/env python3
"""Raccolta deterministica dei dati di una run GitHub Actions.

Acquisisce e normalizza. Non diagnostica, non assegna severità, non crea ticket:
quelle restano decisioni della skill e della revisione umana.

Uso:
    ci_run_report.py <url-della-run>
    ci_run_report.py <owner/repo> <run-id>
    ci_run_report.py .                    # ultima run del repo nella cwd

Richiede `gh` autenticato. PyYAML è opzionale (senza, il grafo `needs` non viene
ricostruito e il percorso critico resta approssimato dagli slack).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover - dipendenza opzionale
    yaml = None

GH_TIMEOUT = 180

# Pattern ad alta precisione. Nessuna regex generica su "warning", "retry" o
# "timeout": su una suite di test producono decine di falsi positivi (i test che
# *testano* i timeout). Ogni voce qui deve corrispondere a una stringa emessa da
# un tool identificabile.
PATTERNS = [
    ("error_marker", r"##\[error\]", "marcatore di errore GitHub Actions"),
    ("rails_deprecation", r"\[DEPRECATION\]|DEPRECATION WARNING", "deprecation Ruby/Rails"),
    ("npm_deprecated", r"npm (?:warn|WARN) deprecated", "pacchetto npm deprecato"),
    ("dart_deprecated", r"deprecated_member_use", "API Dart/Flutter deprecata"),
    ("gradle_deprecated", r"Deprecated Gradle features", "feature Gradle deprecata"),
    ("cache_miss", r"Cache not found for input keys", "actions/cache: nessun hit"),
    ("cache_hit", r"Cache restored from key", "actions/cache: hit"),
    ("actions_runtime_deprecation", r"is deprecated\. The following actions", "runtime action deprecato"),
    ("dart_format_changed", r"^Changed .+\.dart$", "file non formattato (dart format)"),
]

RUN_URL_RE = re.compile(
    r"github\.com/(?P<owner>[^/]+)/(?P<repo>[^/]+)/actions/runs/(?P<id>\d+)"
    r"(?:/attempts/(?P<attempt>\d+))?"
)
# Remotes may use an SSH host alias (git@my-alias:owner/repo.git): the slug is
# always the last path pair, so matching "github.com" is not enough.
SLUG_RE = re.compile(r"(?:^|[:/])(?P<slug>[^/:]+/[^/:]+?)(?:\.git)?$")
REUSABLE_RE = re.compile(
    r"^\s*uses:\s*(?P<owner_repo>[\w.-]+/[\w.-]+)/(?P<path>\.github/workflows/[\w.-]+)@(?P<ref>\S+)",
    re.MULTILINE,
)
MATRIX_SUFFIX_RE = re.compile(r"\s*\([^()]*\)\s*$")


class GhError(RuntimeError):
    pass


def gh(args, *, check=True, parse_json=False):
    """Esegue gh e restituisce stdout (o il JSON decodificato)."""
    proc = subprocess.run(
        ["gh", *args], capture_output=True, text=True, timeout=GH_TIMEOUT
    )
    if proc.returncode != 0:
        if check:
            raise GhError(f"gh {' '.join(args)}: {proc.stderr.strip()}")
        return None
    if parse_json:
        try:
            return json.loads(proc.stdout or "null")
        except json.JSONDecodeError as exc:
            raise GhError(f"output non JSON da gh {' '.join(args)}: {exc}") from exc
    return proc.stdout


def parse_ts(value):
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def seconds_between(start, end):
    a, b = parse_ts(start), parse_ts(end)
    if not a or not b:
        return None
    return round((b - a).total_seconds(), 1)


def resolve_target(target, run_id):
    """Da URL, da owner/repo + id, o dal repo nella cwd."""
    match = RUN_URL_RE.search(target)
    if match:
        return (
            f"{match['owner']}/{match['repo']}",
            int(match["id"]),
            int(match["attempt"]) if match["attempt"] else None,
        )

    if target == ".":
        url = subprocess.run(
            ["git", "remote", "get-url", "origin"],
            capture_output=True, text=True,
        ).stdout.strip()
        slug_match = SLUG_RE.search(url)
        if not slug_match:
            raise GhError(f"impossibile ricavare owner/repo dal remote: {url!r}")
        repo = slug_match["slug"]
    else:
        slug_match = SLUG_RE.search(target)
        repo = slug_match["slug"] if slug_match else target

    if run_id:
        return repo, int(run_id), None

    latest = gh(
        ["run", "list", "-R", repo, "-L", "1", "--json", "databaseId"],
        parse_json=True,
    )
    if not latest:
        raise GhError(f"nessuna run trovata per {repo}")
    return repo, int(latest[0]["databaseId"]), None


def fetch_run(repo, run_id):
    fields = "attempt,conclusion,createdAt,databaseId,displayTitle,event,headBranch,headSha,name,number,startedAt,status,updatedAt,url,workflowName"
    meta = gh(["run", "view", str(run_id), "-R", repo, "--json", fields], parse_json=True)
    api = gh(["api", f"/repos/{repo}/actions/runs/{run_id}"], parse_json=True)
    meta["workflowPath"] = api.get("path")
    meta["runStartedAt"] = api.get("run_started_at")
    return meta


def fetch_jobs(repo, run_id, attempt):
    """Job di un tentativo, con paginazione esplicita (default API: 30/pagina)."""
    payload = gh(
        ["api", "--paginate",
         f"/repos/{repo}/actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100"],
        parse_json=False, check=False,
    )
    if payload is None:
        return []
    jobs = []
    # --paginate concatena più oggetti JSON: li separo sui confini di documento.
    for chunk in re.split(r"(?<=\})\s*(?=\{\s*\"total_count\")", payload.strip()):
        if not chunk.strip():
            continue
        jobs.extend(json.loads(chunk).get("jobs", []))
    return jobs


def fetch_annotations(repo, jobs):
    """Annotations per job, deduplicate per (livello, messaggio)."""
    seen = {}
    for job in jobs:
        check_url = job.get("check_run_url")
        if not check_url:
            continue
        check_id = check_url.rstrip("/").rsplit("/", 1)[-1]
        payload = gh(
            ["api", "--paginate", f"/repos/{repo}/check-runs/{check_id}/annotations?per_page=100"],
            parse_json=False, check=False,
        )
        if not payload:
            continue
        items = []
        for chunk in re.split(r"(?<=\])\s*(?=\[)", payload.strip()):
            if chunk.strip():
                items.extend(json.loads(chunk))
        for item in items:
            key = (item.get("annotation_level"), item.get("message"))
            entry = seen.setdefault(key, {
                "level": item.get("annotation_level"),
                "message": item.get("message"),
                "path": item.get("path"),
                "start_line": item.get("start_line"),
                "jobs": [],
                "count": 0,
            })
            entry["count"] += 1
            if job["name"] not in entry["jobs"]:
                entry["jobs"].append(job["name"])
    order = {"failure": 0, "warning": 1, "notice": 2}
    return sorted(seen.values(), key=lambda a: (order.get(a["level"], 9), -a["count"]))


def fetch_workflow_source(repo, workflow_path, head_sha):
    """Il workflow com'era a quella run, e da dove viene davvero la CI.

    Nell'organizzazione la logica sta quasi sempre in un reusable workflow
    condiviso: il file locale contiene solo i parametri. Sapere quale dei due si
    sta guardando decide su quale repo va aperto il ticket.
    """
    source = {"kind": "unknown", "workflow_path": workflow_path, "reusable": None, "content": None}
    if not workflow_path:
        return source
    payload = gh(
        ["api", f"/repos/{repo}/contents/{workflow_path}?ref={head_sha}",
         "-H", "Accept: application/vnd.github.raw"],
        check=False,
    )
    if payload is None:
        source["note"] = "workflow non leggibile al head_sha"
        return source
    source["content"] = payload
    source["bytes"] = len(payload)
    match = REUSABLE_RE.search(payload)
    if match:
        source["kind"] = "reusable"
        source["reusable"] = {
            "owner_repo": match["owner_repo"],
            "path": match["path"],
            "ref": match["ref"],
        }
    else:
        source["kind"] = "local"
    return source


def fetch_reusable_content(reusable):
    if not reusable:
        return None
    return gh(
        ["api",
         f"/repos/{reusable['owner_repo']}/contents/{reusable['path']}?ref={reusable['ref']}",
         "-H", "Accept: application/vnd.github.raw"],
        check=False,
    )


def find_siblings(repo, source, failed_steps, limit=100):
    """Cerca lo stesso workflow negli altri repo dell'owner.

    Serve solo quando la CI è definita localmente: in quel caso il file è stato
    copiato da un repo all'altro, quindi un problema visto qui è probabilmente
    aperto anche altrove — e il ticket va scritto una volta sola. Con un
    reusable workflow il problema non si pone: la fonte è già una.
    """
    owner, _, _ = repo.partition("/")
    workflow_path = source.get("workflow_path")
    if not workflow_path:
        return None
    repos = gh(
        ["repo", "list", owner, "--limit", str(limit), "--no-archived",
         "--json", "nameWithOwner", "-q", ".[].nameWithOwner"],
        check=False,
    )
    if not repos:
        return None
    candidates = [r.strip() for r in repos.splitlines() if r.strip() and r.strip() != repo]

    def probe(other):
        content = gh(
            ["api", f"/repos/{other}/contents/{workflow_path}",
             "-H", "Accept: application/vnd.github.raw"],
            check=False,
        )
        if not content:
            return None
        shared = [s for s in failed_steps if s and f"name: {s}" in content]
        return {"repo": other, "shared_failed_steps": shared} if shared else None

    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=8) as pool:
        hits = [h for h in pool.map(probe, candidates) if h]
    return {
        "scanned": len(candidates),
        "workflow_path": workflow_path,
        "matched_on": failed_steps,
        "repos": hits,
    }


def build_needs_graph(*contents):
    """Grafo `needs` dai workflow disponibili. Senza PyYAML si rinuncia."""
    if yaml is None:
        return None
    graph = {}
    for content in contents:
        if not content:
            continue
        try:
            doc = yaml.safe_load(content)
        except yaml.YAMLError:
            continue
        for name, body in (doc or {}).get("jobs", {}).items():
            if not isinstance(body, dict):
                continue
            needs = body.get("needs") or []
            graph[name] = [needs] if isinstance(needs, str) else list(needs)
    return graph or None


def job_key(name):
    """`ci / test (shard 1/4)` -> `test`, per agganciare il job al workflow."""
    tail = name.split(" / ")[-1]
    return MATRIX_SUFFIX_RE.sub("", tail).strip()


def summarize_jobs(jobs, run_created_at, run_end):
    out = []
    for job in jobs:
        steps = []
        for step in job.get("steps") or []:
            steps.append({
                "name": step.get("name"),
                "conclusion": step.get("conclusion"),
                "duration_s": seconds_between(step.get("started_at"), step.get("completed_at")),
            })
        exec_s = seconds_between(job.get("started_at"), job.get("completed_at"))
        out.append({
            "name": job.get("name"),
            "key": job_key(job.get("name") or ""),
            "conclusion": job.get("conclusion"),
            "status": job.get("status"),
            # Attesa prima che un runner prendesse il job: su pool self-hosted è
            # il numero che pesa di più sull'attesa percepita.
            "queue_s": seconds_between(job.get("created_at") or run_created_at, job.get("started_at")),
            "exec_s": exec_s,
            "slack_s": seconds_between(job.get("completed_at"), run_end),
            "runner_name": job.get("runner_name"),
            "runner_labels": job.get("labels") or [],
            "failed_steps": [s["name"] for s in steps if s["conclusion"] == "failure"],
            "steps": steps,
        })
    return out


def critical_path(jobs, graph):
    """Catena che determina la durata della run.

    Con il grafo `needs` è il cammino più lungo pesato sulle durate. Senza, si
    ripiega sui job che finiscono ultimi (slack minimo): approssimazione, e va
    dichiarata come tale.
    """
    # Più job possono ridursi alla stessa chiave (`test` e `test (shard 1/4)`).
    # Girando in parallelo, il peso della chiave è il massimo, non l'ultimo
    # incontrato: tenere l'ultimo azzererebbe il job vero con una shard skipped.
    by_key = {}
    for job in jobs:
        if job.get("exec_s") is None:
            continue
        current = by_key.get(job["key"])
        if current is None or job["exec_s"] > current["exec_s"]:
            by_key[job["key"]] = job
    # Un grafo che non copre i job osservati è peggio di nessun grafo: con un
    # reusable workflow il file chiamante dichiara un solo job (`ci`) mentre i
    # job reali arrivano dal template, e il cammino calcolato sarebbe finto.
    if graph and by_key:
        covered = sum(1 for key in by_key if key in graph)
        if covered < len(by_key) / 2:
            graph = None
    if graph:
        memo = {}

        def cost(key):
            if key in memo:
                return memo[key]
            job = by_key.get(key)
            own = job["exec_s"] if job else 0
            best_prev, best_chain = 0, []
            for dep in graph.get(key, []):
                dep_cost, dep_chain = cost(dep)
                if dep_cost > best_prev:
                    best_prev, best_chain = dep_cost, dep_chain
            memo[key] = (best_prev + own, best_chain + [key])
            return memo[key]

        best = max((cost(k) for k in by_key), default=(0, []))
        if best[1]:
            return {"method": "needs-graph", "total_s": round(best[0], 1), "chain": best[1]}

    finishers = sorted(
        (j for j in jobs if j.get("slack_s") is not None),
        key=lambda j: j["slack_s"],
    )[:3]
    return {
        "method": "slack-approximation",
        "note": "grafo needs non disponibile: elencati i job che finiscono per ultimi",
        "chain": [j["name"] for j in finishers],
    }


def scan_log(path):
    """Conteggi dei pattern noti, con due esempi ciascuno.

    Il log grezzo resta su file: qui si estrae solo l'indice. Formato riga:
    `job\\tstep\\ttimestamp messaggio`, con BOM sulla prima riga e step spesso
    valorizzato a UNKNOWN STEP (per questo le durate si prendono dal JSON).
    """
    found = {}
    compiled = [(name, re.compile(rx), desc) for name, rx, desc in PATTERNS]
    with open(path, "r", encoding="utf-8", errors="replace") as handle:
        for lineno, raw in enumerate(handle, 1):
            line = raw.lstrip("﻿").rstrip("\n")
            parts = line.split("\t", 2)
            job = parts[0] if len(parts) == 3 else None
            text = parts[2] if len(parts) == 3 else line
            text = re.sub(r"^\S+Z ", "", text)
            for name, rx, desc in compiled:
                if rx.search(text):
                    entry = found.setdefault(name, {"description": desc, "count": 0, "examples": []})
                    entry["count"] += 1
                    if len(entry["examples"]) < 2:
                        entry["examples"].append({
                            "job": job,
                            "line": lineno,
                            "text": text[:300],
                        })
    return found


def download_logs(repo, run_id, attempts, out_dir):
    """Log grezzi su disco, directory 0700 fuori dal repo."""
    out_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(out_dir, 0o700)
    files, notes = {}, {}
    for attempt in attempts:
        dest = out_dir / f"{repo.replace('/', '_')}-{run_id}-attempt{attempt}.log"
        proc = subprocess.run(
            ["gh", "run", "view", str(run_id), "-R", repo, "--attempt", str(attempt), "--log"],
            capture_output=True, text=True, timeout=GH_TIMEOUT,
        )
        if proc.returncode != 0 or not proc.stdout:
            notes[attempt] = (proc.stderr or "log non disponibile").strip()[:200]
            continue
        dest.write_text(proc.stdout, encoding="utf-8")
        os.chmod(dest, 0o600)
        files[attempt] = str(dest)
    return files, notes


def fetch_history(repo, meta, limit):
    """Solo run omogenee: stesso workflow, stesso evento, stesso branch.

    Mescolare `pull_request` di dependabot e `push` su main produce mediane
    prive di senso.
    """
    basis = {
        "workflow": meta.get("workflowName"),
        "event": meta.get("event"),
        "branch": meta.get("headBranch"),
    }
    args = ["run", "list", "-R", repo, "-L", str(limit + 5),
            "-w", meta.get("workflowName") or "",
            "-e", meta.get("event") or "",
            "-b", meta.get("headBranch") or "",
            "--json", "databaseId,conclusion,createdAt,updatedAt,attempt"]
    runs = gh(args, parse_json=True, check=False) or []
    samples = []
    for run in runs:
        if int(run["databaseId"]) == int(meta["databaseId"]):
            continue
        duration = seconds_between(run.get("createdAt"), run.get("updatedAt"))
        if duration is None:
            continue
        samples.append({
            "id": run["databaseId"],
            "conclusion": run.get("conclusion"),
            "attempt": run.get("attempt"),
            "duration_s": duration,
            "created_at": run.get("createdAt"),
        })
        if len(samples) >= limit:
            break

    failures = [s for s in samples if s["conclusion"] == "failure"]
    result = {
        "basis": basis,
        "runs": samples,
        "failure_rate": f"{len(failures)}/{len(samples)}" if samples else None,
    }
    if len(samples) < 3:
        result["omitted_reason"] = (
            f"solo {len(samples)} run omogenee disponibili: confronto non significativo"
        )
        return result

    # La mediana si calcola solo sulle run riuscite: una run fallita si ferma al
    # primo step rosso e la sua durata non dice nulla sulla velocità della CI.
    successes = [s["duration_s"] for s in samples if s["conclusion"] == "success"]
    if len(successes) < 3:
        result["omitted_reason"] = (
            f"solo {len(successes)} run omogenee riuscite: mediana non significativa"
        )
        return result
    durations = sorted(successes)
    mid = len(durations) // 2
    median = durations[mid] if len(durations) % 2 else (durations[mid - 1] + durations[mid]) / 2
    result["median_success_s"] = round(median, 1)
    result["median_basis"] = f"{len(successes)} run riuscite"

    current = seconds_between(meta.get("createdAt"), meta.get("updatedAt"))
    result["current_s"] = current
    if meta.get("conclusion") != "success":
        result["delta_note"] = (
            "run non riuscita: durata non confrontabile con la mediana (si ferma al primo errore)"
        )
    elif current and median:
        result["delta_pct"] = round((current - median) / median * 100, 1)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("target", help="URL della run, owner/repo, oppure '.' per il repo corrente")
    parser.add_argument("run_id", nargs="?", help="id della run (se target è owner/repo)")
    parser.add_argument("--history", type=int, default=10, help="run omogenee da confrontare (0 disattiva)")
    parser.add_argument("--out-dir", help="directory per i log grezzi (default: temp 0700)")
    parser.add_argument("--no-logs", action="store_true", help="salta il download dei log")
    parser.add_argument("--no-siblings", action="store_true",
                        help="non cercare lo stesso workflow negli altri repo dell'owner")
    args = parser.parse_args()

    repo, run_id, only_attempt = resolve_target(args.target, args.run_id)
    meta = fetch_run(repo, run_id)

    run_end = meta.get("updatedAt")
    total_attempts = int(meta.get("attempt") or 1)
    attempts = [only_attempt] if only_attempt else list(range(1, total_attempts + 1))

    source = fetch_workflow_source(repo, meta.get("workflowPath"), meta.get("headSha"))
    reusable_content = fetch_reusable_content(source.get("reusable"))
    graph = build_needs_graph(source.pop("content", None), reusable_content)

    out_dir = Path(args.out_dir) if args.out_dir else Path(
        os.environ.get("TMPDIR", "/tmp")) / f"ci-run-{repo.replace('/', '_')}-{run_id}"
    log_files, log_notes = ({}, {}) if args.no_logs else download_logs(repo, run_id, attempts, out_dir)

    attempts_out = []
    for attempt in attempts:
        jobs_raw = fetch_jobs(repo, run_id, attempt)
        jobs = summarize_jobs(jobs_raw, meta.get("createdAt"), run_end)
        entry = {
            "attempt": attempt,
            "jobs": jobs,
            "annotations": fetch_annotations(repo, jobs_raw),
            "critical_path": critical_path(jobs, graph),
            "log_file": log_files.get(attempt),
            "log_note": log_notes.get(attempt),
        }
        if log_files.get(attempt):
            entry["patterns"] = scan_log(log_files[attempt])
        attempts_out.append(entry)

    # Il confronto cross-repo ha senso solo con workflow locale (copiato) e con
    # qualcosa che è davvero fallito.
    failed_steps = sorted({
        step
        for attempt in attempts_out
        for job in attempt["jobs"]
        for step in job["failed_steps"]
    })
    siblings = None
    if not args.no_siblings and source.get("kind") == "local" and failed_steps:
        siblings = find_siblings(repo, source, failed_steps)

    report = {
        "run": {
            "repo": repo,
            "id": run_id,
            "workflow": meta.get("workflowName"),
            "workflow_path": meta.get("workflowPath"),
            "title": meta.get("displayTitle"),
            "event": meta.get("event"),
            "branch": meta.get("headBranch"),
            "head_sha": meta.get("headSha"),
            "status": meta.get("status"),
            "conclusion": meta.get("conclusion"),
            "attempts_total": total_attempts,
            "created_at": meta.get("createdAt"),
            "started_at": meta.get("runStartedAt") or meta.get("startedAt"),
            "updated_at": run_end,
            "wall_s": seconds_between(meta.get("createdAt"), run_end),
            "url": meta.get("url"),
        },
        "source": source,
        "siblings": siblings,
        "attempts": attempts_out,
        "history": fetch_history(repo, meta, args.history) if args.history else None,
        "logs": {"dir": str(out_dir) if log_files else None, "files": log_files, "notes": log_notes},
    }
    json.dump(report, sys.stdout, indent=2, ensure_ascii=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    try:
        main()
    except GhError as exc:
        print(f"errore: {exc}", file=sys.stderr)
        sys.exit(1)
    except subprocess.TimeoutExpired as exc:
        print(f"timeout su: {exc.cmd}", file=sys.stderr)
        sys.exit(1)
