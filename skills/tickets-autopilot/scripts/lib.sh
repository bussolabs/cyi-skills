#!/usr/bin/env bash
# lib.sh — helper deterministici per cyi:tickets-autopilot. Sourcearlo: `. lib.sh`
#
# Richiede: cyi autenticato e gh con accesso ai repository pertinenti.
# Non legge mai token o file di credenziali.

if [ -n "${BASH_SOURCE[0]:-}" ]; then
  AUTOPILOT_LIB_FILE="${BASH_SOURCE[0]}"
elif [ -n "${ZSH_VERSION:-}" ]; then
  # La skill viene spesso sourceata dall'orchestratore zsh; %x e l'equivalente di BASH_SOURCE.
  eval 'AUTOPILOT_LIB_FILE=${(%):-%x}'
else
  AUTOPILOT_LIB_FILE="$0"
fi
AUTOPILOT_LIB_DIR="$(cd "$(dirname "$AUTOPILOT_LIB_FILE")" && pwd)"

# --- parametri della lavorazione ----------------------------------------------------------------
# Il modello non sta inchiodato nel driver: quando esce una versione nuova si cambia qui o si esporta
# la variabile, senza toccare il codice. Il branch base non e' sempre `main`: `discover-repositories`
# restituisce il `default_branch` del mapping, e il rilascio deve pushare quello giusto.
AUTOPILOT_MODEL="${AUTOPILOT_MODEL:-claude-opus-5[1m]}"
# Whether the caller chose the base branch: when not, base_branch prefers the repository's own
# origin/HEAD over the generic `main`. `-` (not `:-`) keeps the first answer when sourced twice.
AUTOPILOT_BASE_BRANCH_EXPLICIT="${AUTOPILOT_BASE_BRANCH_EXPLICIT-${AUTOPILOT_BASE_BRANCH:+1}}"
AUTOPILOT_BASE_BRANCH="${AUTOPILOT_BASE_BRANCH:-main}"
AUTOPILOT_STERILE_MAX="${AUTOPILOT_STERILE_MAX:-2}"

# resolve_status_ids — esporta gli stati ticket usati dal driver. Sono i CODICI (open, in_progress,
# in_review, resolved): `cyi tickets status --status` accetta codice, etichetta o UUID, e il codice
# è uguale in ogni organizzazione, mentre gli UUID che c'erano prima cambiavano da org a org e
# nessuno se ne accorgeva. Gli override AUTOPILOT_ST_* restano per organizzazioni con stati custom.
resolve_status_ids(){
  export ST_OPEN="${AUTOPILOT_ST_OPEN:-open}"
  export ST_IN_PROGRESS="${AUTOPILOT_ST_IN_PROGRESS:-in_progress}"
  export ST_IN_REVIEW="${AUTOPILOT_ST_IN_REVIEW:-in_review}"
  export ST_RESOLVED="${AUTOPILOT_ST_RESOLVED:-resolved}"
  # ST_OPEN serve quanto gli altri due: senza, il ticket di una sessione finita a vuoto resta
  # "In Progress" con nessuno che ci lavora, e sulla board sembra preso.
  [ -n "$ST_OPEN" ] && [ -n "$ST_IN_PROGRESS" ] && [ -n "$ST_IN_REVIEW" ]
}

# session_limit_reset <SESSION_LOG> <EXIT_CODE> — when the session died on the Anthropic usage
# limit, prints the reset time (or `?` when the CLI does not state it); otherwise prints nothing and
# returns non-zero. Telling this apart from a real failure is what stops the driver from burning the
# rest of the queue.
#
# Only the CLI's own signal counts, never the model's free text: the CLI exits non-zero and its
# limit message opens one of the last lines of output. A ticket about usage limits makes the
# worker write those very words in a clean (rc 0) answer, and that used to halt the whole queue.
session_limit_reset(){
  local log="$1" rc="${2:-1}" hit
  [ "$rc" = "0" ] && return 1
  hit="$(grep -v '^[[:space:]]*$' "$log" 2>/dev/null | tail -n 3 \
    | grep -iE "^[[:space:]]*(Claude( AI)? usage limit reached|You've hit your [a-z0-9 -]*limit|[0-9]+-hour limit reached)" \
    | head -1)"
  [ -z "$hit" ] && return 1
  # The wording changes between versions: "resets 03:00", "reset at 3am (UTC)", or nothing at all.
  printf '%s\n' "$hit" | grep -oiE 'resets?( at)?[^,;.]{0,32}' | head -1 \
    | sed -e 's/[Rr]esets*//' -e 's/^[[:space:]]*[Aa]t//' -e 's/^[[:space:]:]*//' -e 's/[[:space:]]*$//' \
    | grep -E '.' || printf '?'
  return 0
}

# enumerate_open_codes <PROJECT_KEY> — stampa i codici ticket ANCORA da lavorare (Open/In Progress),
# ordinati per numero. `cyi tickets list` mostra CODE+TITLE (senza status) e pagina a 10; per lo
# stato interroghiamo /cli/v1 filtrando. Qui usiamo l'output testuale (robusto senza jq).
enumerate_all_codes(){
  local key="$1" pg out
  for pg in $(seq 1 40); do
    out="$(cyi tickets list -p "$key" --page "$pg" 2>/dev/null | grep -oE "^${key}-[0-9]+")"
    [ -z "$out" ] && break
    printf '%s\n' "$out"
  done | sort -t- -k2 -n -u
}

# code_status <CODE> <KEY> — stampa lo stato leggibile (Open / In Progress / In Review / ...).
code_status(){ cyi tickets show "$1" -p "$2" 2>/dev/null | grep -i '^status' | awk '{$1="";sub(/^ /,"");print}'; }

# --- Presa in carico (lease) -------------------------------------------------------------------
# Mutua esclusione server-side sul ticket, la STESSA che usano gli agent host: finché il driver
# tiene il lease, nessun altro — altro autopilot, agente o persona — può prendere quel ticket.
#
# TTL corto + rinnovo, non un TTL lungo: se la macchina muore, il ticket torna libero in un'ora invece di
# restare bloccato per l'intera durata dichiarata.
AUTOPILOT_LEASE_TTL="${AUTOPILOT_LEASE_TTL:-3600}"
AUTOPILOT_LEASE_RENEW_EVERY="${AUTOPILOT_LEASE_RENEW_EVERY:-1200}"

# lease_run_id <CODE> — identità della lavorazione, UNICA per tentativo.
# Un run_id stabile sarebbe una trappola: al release il server scrive un tombstone su
# (ticket, titolare, run_id) e un acquire successivo con lo stesso run_id viene respinto per sempre
# con R409-LEASE-002. Col timestamp ogni giro della coda è un run nuovo e il ticket resta ripassabile.
lease_run_id(){ printf 'autopilot-%s-%s' "$1" "$(date +%s)"; }

# lease_claim <CODE> <KEY> <RUN_ID> — 0 preso · 10 già tenuto da altri · 1 errore.
# Il 10 NON è un errore: è la coda che fa il suo lavoro, il driver passa al ticket successivo.
lease_claim(){
  local out rc
  out="$(cyi tickets lease claim "$1" -p "$2" --run-id "$3" --ttl "$AUTOPILOT_LEASE_TTL" --json 2>&1)"
  rc=$?
  printf '%s' "$out"
  [ $rc -eq 0 ] && return 0
  case "$out" in *R409-LEASE-001*) return 10 ;; esac
  return 1
}

lease_renew(){ cyi tickets lease renew "$1" -p "$2" --run-id "$3" --ttl "$AUTOPILOT_LEASE_TTL" >/dev/null 2>&1; }

# Il release è best-effort: un lease che non si riesce a rilasciare scade da solo, e fallire qui non
# deve far saltare la chiusura del ticket in corso.
lease_release(){ cyi tickets lease release "$1" -p "$2" --run-id "$3" >/dev/null 2>&1 || true; }

# lease_holder <JSON di un claim fallito> — estrae "nome (scadenza)" dal 409, per il log.
lease_holder(){
  printf '%s' "$1" | node -e '
    let raw = ""; process.stdin.on("data", d => raw += d).on("end", () => {
      try {
        const holder = JSON.parse(raw)?.error?.details?.holder ?? {};
        const name = holder.held_by?.name || holder.held_by?.kind || "ignoto";
        process.stdout.write(holder.expires_at ? `${name} (fino a ${holder.expires_at})` : name);
      } catch { process.stdout.write("ignoto"); }
    });' 2>/dev/null || printf 'ignoto'
}

# clarification_state <CODE> <KEY> — stampa cinque campi TSV:
# stato (ready/waiting/escalated/sterile), numero cicli, risposta presente (0/1), id domanda,
# tentativi a vuoto dopo l'ultima risposta umana.
# Un errore di rete/JSON restituisce exit non-zero: il driver deve fermare quel ticket,
# non assumere che sia pronto.
clarification_state(){
  local code="$1" key="$2" helper
  helper="$AUTOPILOT_LIB_DIR/clarification-state.js"
  cyi tickets comments "$code" -p "$key" --json 2>/dev/null \
    | node "$helper" --sterile-max "$AUTOPILOT_STERILE_MAX"
}

# tsv_field <RIGA> <N> — l'ennesimo campo di una riga TSV.
#
# NON si usa `IFS=$'\t' read`: il tab e' un carattere di spaziatura, e bash fonde le sequenze di
# spaziatura in un separatore solo. Con `question_id` vuoto i campi slittavano e il conteggio dei
# tentativi finiva in un'altra variabile — il ticket non arrivava mai alla soglia. `cut` invece
# rispetta i campi vuoti.
tsv_field(){ printf '%s' "$1" | cut -f"$2"; }

# lang_code <VALUE> — `it` for any Italian spelling (it, IT, it-IT, it_IT.UTF-8, italian, italiano),
# `en` for any other non-empty value (the only other language the driver writes), empty when empty.
lang_code(){
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in
    '') ;;
    it|it[-_.]*|italian*) printf 'it' ;;
    *) printf 'en' ;;
  esac
}

# project_ticket_language <REPO_ABS> — the `Ticket language:` line of the `## CloseYourIt` section of
# the repository's AGENTS.md, else CLAUDE.md (written by the cyi:setup-init skill). Empty when none.
project_ticket_language(){
  local file value
  [ -n "$1" ] || return 0
  for file in "$1/AGENTS.md" "$1/CLAUDE.md"; do
    [ -f "$file" ] || continue
    value="$(awk '
      /^## / { inside = ($0 ~ /^## CloseYourIt[[:space:]]*$/); next }
      inside && /^Ticket language:/ { sub(/^Ticket language:[[:space:]]*/, ""); sub(/[[:space:]]*$/, ""); print; exit }
    ' "$file")"
    [ -n "$value" ] && { printf '%s' "$value"; return 0; }
  done
}

# customer_language <CODE> <KEY> [REPO_ABS] — `it` or `en` for text the driver writes to the
# customer. One rule, the same the worker prompt states: CLOSEYOURIT_LANG when set; else the project's
# `Ticket language:` line; else the ticket's own language (latest human comment, then description);
# English when undecidable.
customer_language(){
  local lang
  lang="$(lang_code "${CLOSEYOURIT_LANG:-}")"
  [ -z "$lang" ] && lang="$(lang_code "$(project_ticket_language "${3:-}")")"
  if [ -z "$lang" ]; then
    lang="$(cyi tickets show "$1" -p "$2" --json 2>/dev/null \
      | node "$AUTOPILOT_LIB_DIR/clarification-state.js" --language 2>/dev/null)"
  fi
  case "$lang" in it|en) printf '%s' "$lang" ;; *) printf 'en' ;; esac
}

# sterile_mark <CODE> <KEY> <TENTATIVO> [REPO_ABS] — scrive sul ticket che il tentativo e' andato a vuoto.
#
# Il conteggio vive qui, nei commenti, non in un file dentro /tmp: e' l'unico posto dove sopravvive a
# un riavvio, si vede, e soprattutto si sblocca — una risposta di una persona rimette il ticket in
# coda senza nessun comando da ricordare.
#
# Il testo e' per il cliente e sta sotto i 240 caratteri col marcatore incluso (tetto del backend).
sterile_mark(){
  local code="$1" key="$2" attempt="$3" repo="${4:-}" body
  local last=0
  [ "$attempt" -ge "$AUTOPILOT_STERILE_MAX" ] && last=1
  case "$(customer_language "$code" "$key" "$repo")" in
    it)
      if [ "$last" -eq 1 ]; then
        body="Ci ho riprovato ma non sono riuscito a portarlo a termine. Lo lascio a una persona del team: se mi rispondi qui, ci riprovo."
      else
        body="Ci ho provato ma non sono riuscito a portarlo a termine. Ci riprovo al prossimo giro."
      fi ;;
    *)
      if [ "$last" -eq 1 ]; then
        body="I tried again but could not finish it. I am leaving it to someone on the team: reply here and I will try once more."
      else
        body="I tried but could not finish it. I will try again on the next round."
      fi ;;
  esac
  cyi tickets comment "$code" -p "$key" \
    --body "$body
<!-- cyi:tickets-autopilot:sterile:v1 attempt=$attempt -->" >/dev/null 2>&1
}

# git_push_repo <REPO_ABS> <ORG/REPO> <REF...> — usa il remote configurato e il credential helper;
# non estrae né incorpora token nei comandi o negli URL.
git_push_repo(){
  local repo="$1" slug="$2"; shift 2
  : "$slug"
  git -C "$repo" push origin "$@"
}

# origin_reconcile <REPO_ABS> <ORG/REPO> [BRANCH] [--check] — fetches origin/<branch> and, when it is
# ahead, merges it into the local branch (concurrent pushes such as Dependabot would otherwise make
# the release push non-fast-forward). Sets ORIGIN_AHEAD to the number of commits origin has more.
# With --check nothing is written: a read-only `merge-tree` only tells whether the merge would
# succeed (no MERGE_HEAD, no working tree change). A conflicting merge is aborted.
# Returns 0 = up to date, merged, or (with --check) mergeable; 1 = conflict, do not commit on top;
# 3 = (with --check) this git cannot test the merge without doing it.
origin_reconcile(){
  local repo="$1" slug="$2" branch="${3:-$AUTOPILOT_BASE_BRANCH}" mode="${4:-}"
  : "$slug"
  ORIGIN_AHEAD=0
  git -C "$repo" fetch origin "$branch" 2>/dev/null || return 0
  ORIGIN_AHEAD="$(git -C "$repo" rev-list --count "$branch..FETCH_HEAD" 2>/dev/null || echo 0)"
  [ "${ORIGIN_AHEAD:-0}" -gt 0 ] || return 0
  if [ "$mode" = "--check" ]; then
    git -C "$repo" merge-tree --write-tree "$branch" FETCH_HEAD >/dev/null 2>&1
    case $? in
      0) return 0 ;;
      1) return 1 ;;
      *) return 3 ;;
    esac
  fi
  if ! git -C "$repo" merge --no-edit FETCH_HEAD >/dev/null 2>&1; then
    git -C "$repo" merge --abort >/dev/null 2>&1
    return 1
  fi
  return 0
}

# claude_bin — prints the claude binary for the headless sessions: AUTOPILOT_CLAUDE when set (a path
# or a command name), else `claude` from PATH. Returns non-zero when it does not resolve to an
# executable: a made-up fallback name would fail every ticket instead of stopping the run once.
# A broken AUTOPILOT_CLAUDE never falls back to PATH: it would run a binary nobody chose.
claude_bin(){ command -v "${AUTOPILOT_CLAUDE:-claude}" 2>/dev/null; }

# base_branch <REPO_ABS> — the branch tickets start from and merge into: AUTOPILOT_BASE_BRANCH when
# the caller set it, else the repository's origin/HEAD, else `main`.
base_branch(){
  local head=""
  if [ -z "${AUTOPILOT_BASE_BRANCH_EXPLICIT:-}" ]; then
    head="$(git -C "$1" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null)"
  fi
  if [ -n "$head" ]; then printf '%s' "${head#origin/}"; else printf '%s' "$AUTOPILOT_BASE_BRANCH"; fi
}
