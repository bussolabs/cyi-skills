#!/usr/bin/env bash
# ticket-driver.sh <REPO_ABS> <PROJECT_KEY> <TICKET_CODE...>
#
# Fan-out driver: for each ticket it creates an isolated git worktree and runs a headless `claude -p`
# session (model from AUTOPILOT_MODEL, effort max) that works ONLY that ticket and stops; then the
# DRIVER merges the branch into the local base branch. No push and no full suite: the orchestrator
# does those (scripts/release.sh) at release cadence.
#
# Serial per-repo, un ticket alla volta. Per il parallelismo tra repo, lancia un driver per repo.
#
# ENV richieste:
#   AUTOPILOT_WORKDIR      dir di lavoro per i log (default: /tmp/cyi-tickets-autopilot)
#   AUTOPILOT_TEMPLATE     path del prompt-template.txt (default: accanto a questo script)
#   AUTOPILOT_CLAUDE       claude binary path or name (default: `claude` from PATH; missing = DRIVER-HALTED, exit 3)
#   AUTOPILOT_CONFIG       CLAUDE_CONFIG_DIR per le sessioni (default: non impostato, login standard)
#   AUTOPILOT_MODEL        modello delle sessioni (default in lib.sh)
#   AUTOPILOT_BASE_BRANCH  branch da cui si branca e su cui si mergia (default: origin/HEAD, poi main)
#   AUTOPILOT_STERILE_MAX  tentativi a vuoto oltre i quali un ticket si salta (default: 2)
#   ST_OPEN               codice stato "open"        (da lib.sh; se assenti li risolve il driver)
#   ST_IN_PROGRESS        codice stato "in_progress" (idem)
#   ST_IN_REVIEW          codice stato "in_review"   (idem)
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
. "$SCRIPT_DIR/lib.sh"

REPO="$(cd "$1" 2>/dev/null && pwd -P)" || {
  printf 'Repository non trovato: %s\n' "$1" >&2
  exit 2
}
KEY="$2"; shift 2
CODES=("$@")

# One worktree per ticket under WORKTREE_ROOT/<CODE>: next to the repo by default, or wherever
# AUTOPILOT_WORKTREES_ROOT points when the repository prescribes another place.
WORKTREE_ROOT="${AUTOPILOT_WORKTREES_ROOT:-${REPO}.worktrees}"
mkdir -p "$WORKTREE_ROOT"

WORKDIR="${AUTOPILOT_WORKDIR:-/tmp/cyi-tickets-autopilot}"
TEMPLATE="${AUTOPILOT_TEMPLATE:-$(cd "$(dirname "$0")" && pwd)/prompt-template.txt}"
STATE_HELPER="$SCRIPT_DIR/clarification-state.js"
# Vuoto di default: impostare CLAUDE_CONFIG_DIR, anche sul valore standard, fa cercare il login in
# un'altra voce del portachiavi e la sessione esce subito con «Not logged in».
CONFIG_DIR="${AUTOPILOT_CONFIG:-}"
BASE="$(base_branch "$REPO")"
LOGDIR="$WORKDIR/logs/$KEY"; mkdir -p "$LOGDIR"
DLOG="$WORKDIR/logs/$KEY.driver.log"

log(){ printf '[%s %s] %s\n' "$KEY" "$(date '+%H:%M:%S')" "$*" | tee -a "$DLOG"; }

# Preflight, before any ticket is touched: without a worker binary every session fails at once, each
# ticket gets a customer-visible "could not finish it" comment, and the queue ends up set aside.
if ! CLAUDE_BIN="$(claude_bin)"; then
  log "DRIVER-HALTED reason=claude-missing (worker binary '${AUTOPILOT_CLAUDE:-claude}' not found: install it or set AUTOPILOT_CLAUDE) restanti=${#CODES[@]} (${CODES[*]})"
  exit 3
fi

# The status codes are needed by the prompt and by the resets below: resolve them here when the
# caller did not export them, instead of sending the worker an empty `--status`.
if [ -z "${ST_OPEN:-}" ] || [ -z "${ST_IN_PROGRESS:-}" ] || [ -z "${ST_IN_REVIEW:-}" ]; then
  resolve_status_ids
fi

# Rinnovo del lease per tutta la durata della sessione: il TTL è corto apposta (una macchina che muore
# libera il ticket in un'ora), quindi finché il worker lavora qualcuno deve tenerlo vivo.
# Niente `nohup ... &` annidato: il doppio background fa perdere il processo di vista.
start_lease_renewer(){
  ( while sleep "$AUTOPILOT_LEASE_RENEW_EVERY"; do lease_renew "$1" "$2" "$3" || true; done ) &
  RENEWER_PID=$!
}

stop_lease_renewer(){
  [ -n "${RENEWER_PID:-}" ] || return 0
  kill "$RENEWER_PID" 2>/dev/null || true
  wait "$RENEWER_PID" 2>/dev/null || true
  RENEWER_PID=""
}

# Rimette nel working tree ciò che lo STASH-GUARD ha parcheggiato. Per SHA e non `stash pop`: lo
# stack è condiviso con gli altri worktree e con altre sessioni, e stash@{0} può non essere il nostro.
restore_stash(){ # <sha> <CODE>
  local ref
  if git -C "$REPO" stash apply "$1" >>"$DLOG" 2>&1; then
    ref="$(git -C "$REPO" stash list --format='%gd %H' | awk -v s="$1" '$2 == s { print $1; exit }')"
    [ -z "$ref" ] || git -C "$REPO" stash drop "$ref" >>"$DLOG" 2>&1
    log "STASH-RESTORED $2"
  else
    log "STASH-ORPHANED $2 ($1): i file parcheggiati restano nello stash, ripristino a mano"
  fi
}

# Il worker porta il ticket In Progress (step 2) e In Review (step 9). Quando la lavorazione finisce
# senza produrre commit, quello stato mente: dice "in lavorazione" o "da rivedere" per un lavoro che
# non esiste. Riportarlo indietro è ciò che lo rende ripassabile al giro successivo.
reset_status_if(){ # <CODE> <label attesa> <codice stato di destinazione> <etichetta log>
  if [ -z "$3" ]; then
    log "TICKET-STATUS-RESET-SKIPPED $1 (stato '$4' non risolto: esporta le AUTOPILOT_ST_* o chiama resolve_status_ids)"
    return 0
  fi
  local current; current="$(code_status "$1" "$KEY")"
  case "$(printf '%s' "$current" | tr '[:upper:]' '[:lower:]')" in
    *"$2"*)
      if cyi tickets status "$1" -p "$KEY" --status "$3" >/dev/null 2>&1; then
        log "TICKET-STATUS-RESET $1 ($current -> $4)"
      else
        log "TICKET-STATUS-RESET-FAILED $1 (resta '$current', richiede intervento)"
      fi
      ;;
  esac
}

build_prompt(){
  sed -e "s|__CODE__|$1|g" -e "s|__KEY__|$2|g" -e "s|__STATE_HELPER__|$STATE_HELPER|g" -e "s|__BASE__|$BASE|g" \
      -e "s/__IN_PROGRESS__/${ST_IN_PROGRESS:-}/g" -e "s/__IN_REVIEW__/${ST_IN_REVIEW:-}/g" \
      "$TEMPLATE"
}

# Un driver ucciso (Ctrl-C, kill, riavvio) lascerebbe orfano il rinnovatore, che continuerebbe a
# tenere vivo il lease per sempre: il ticket resterebbe occupato senza nessuno che ci lavora, e il TTL
# corto non lo salverebbe. Il trap chiude il rinnovatore e rilascia il lease del ticket in corso.
cleanup_on_exit(){
  stop_lease_renewer
  [ -n "${CURRENT_CODE:-}" ] && [ -n "${RUN_ID:-}" ] && lease_release "$CURRENT_CODE" "$KEY" "$RUN_ID"
  return 0
}
trap cleanup_on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Il pid nel log e' come l'heartbeat sa se QUESTO driver e' vivo: `pgrep -f ticket-driver.sh` e'
# globale e con piu' repository in parallelo direbbe solo "qualcuno e' attivo".
log "DRIVER-START pid=$$ repo=$REPO ticket=${#CODES[@]} (${CODES[*]})"

IDX=0
for CODE in "${CODES[@]}"; do
  IDX=$(( IDX + 1 ))
  WT="$WORKTREE_ROOT/$CODE"
  BR="ticket/$CODE"
  TLOG="$LOGDIR/$CODE.session.log"
  log "TICKET-START $CODE"

  if ! CINFO="$(clarification_state "$CODE" "$KEY")" || [ -z "$CINFO" ]; then
    log "TICKET-STATE-ERROR $CODE (commenti non leggibili) -> non avvio il worker"
    continue
  fi
  CSTATE="$(tsv_field "$CINFO" 1)"
  CCYCLES="$(tsv_field "$CINFO" 2)"
  CHAS_REPLY="$(tsv_field "$CINFO" 3)"
  CQUESTION_ID="$(tsv_field "$CINFO" 4)"
  ATTEMPTS="$(tsv_field "$CINFO" 5)"
  case "$ATTEMPTS" in ''|*[!0-9]*) ATTEMPTS=0 ;; esac
  case "$CSTATE" in
    waiting)
      log "TICKET-WAITING $CODE (ciclo=$CCYCLES domanda=${CQUESTION_ID:-–}) -> continuo la coda"
      continue
      ;;
    escalated)
      log "TICKET-ESCALATED $CODE (cicli=$CCYCLES) -> richiede intervento umano"
      continue
      ;;
    # Un ticket che ha gia' bruciato i suoi tentativi non e' sfortunato: e' un lavoro che questa
    # macchina non sa fare da sola. Resta fermo finche' una persona non risponde sul ticket — e
    # quella risposta basta, non serve nessun comando.
    sterile)
      log "TICKET-STERILE $CODE ($ATTEMPTS tentativi senza risultato) -> salto, serve una risposta sul ticket"
      continue
      ;;
    ready)
      [ "$CHAS_REPLY" = "1" ] && log "TICKET-RESUMED $CODE (risposta ricevuta)"
      ;;
    *)
      log "TICKET-STATE-ERROR $CODE (stato sconosciuto: $CSTATE) -> non avvio il worker"
      continue
      ;;
  esac

  # CYSK-48: a failed merge leaves work for review. Never replace it on the next pass.
  if [ -e "$WT" ] || [ -L "$WT" ] || git -C "$REPO" show-ref --verify --quiet "refs/heads/$BR"; then
    log "TICKET-CONFLICT $CODE (preserved $WT or $BR, needs review) -> skipping"
    log "TICKET-DONE $CODE"
    continue
  fi

  # PRESA IN CARICO prima di qualsiasi lavoro: se il ticket è già di qualcun altro non si crea nemmeno
  # il worktree. Senza questo, la coda viene enumerata tutta in anticipo e consumata seriale, quindi
  # un ticket resta "libero" per ore mentre un altro lavoratore lo prende.
  RUN_ID="$(lease_run_id "$CODE")"
  CLAIM_OUT="$(lease_claim "$CODE" "$KEY" "$RUN_ID")"
  case $? in
    0) : ;;
    10)
      log "TICKET-HELD $CODE (detenuto da $(lease_holder "$CLAIM_OUT")) -> continuo la coda"
      continue
      ;;
    *)
      log "TICKET-CLAIM-ERROR $CODE -> non avvio il worker ($(printf '%s' "$CLAIM_OUT" | head -c 200))"
      continue
      ;;
  esac
  CURRENT_CODE="$CODE"   # letto dal trap di uscita per rilasciare il lease se il driver viene ucciso
  log "TICKET-CLAIMED $CODE (run=$RUN_ID ttl=${AUTOPILOT_LEASE_TTL}s)"

  if ! git -C "$REPO" worktree add "$WT" -b "$BR" "$BASE" >>"$DLOG" 2>&1; then
    log "TICKET-SKIP $CODE (worktree add fallito)"
    lease_release "$CODE" "$KEY" "$RUN_ID"
    CURRENT_CODE=""   # già rilasciato: il trap non deve riprovarci
    continue
  fi

  # sessione headless BLOCCANTE, cwd = worktree (niente --chrome in headless)
  start_lease_renewer "$CODE" "$KEY" "$RUN_ID"
  ( cd "$WT" && { [ -z "$CONFIG_DIR" ] || export CLAUDE_CONFIG_DIR="$CONFIG_DIR"; } && "$CLAUDE_BIN" \
      --dangerously-skip-permissions --model "$AUTOPILOT_MODEL" --effort max \
      -p "$(build_prompt "$CODE" "$KEY")" ) >"$TLOG" 2>&1
  RC=$?
  stop_lease_renewer
  log "TICKET-SESSION-EXIT $CODE rc=$RC"

  # La sessione puo essersi fermata correttamente per chiedere una decisione al cliente.
  # Ricontrolla CloseYourIt prima di classificare l'assenza di commit come errore/limite.
  if POST_INFO="$(clarification_state "$CODE" "$KEY")" && [ -n "$POST_INFO" ]; then
    POST_STATE="$(tsv_field "$POST_INFO" 1)"
    POST_CYCLES="$(tsv_field "$POST_INFO" 2)"
    POST_QUESTION_ID="$(tsv_field "$POST_INFO" 4)"
  else
    POST_STATE="unknown"
  fi

  AHEAD=$(git -C "$REPO" rev-list --count "$BASE..$BR" 2>/dev/null || echo 0)
  if [ "${AHEAD:-0}" -gt 0 ]; then
    # STASH-GUARD: if the main working tree is dirty (ignored .claude/ excluded), park it before the
    # merge to avoid "local changes would be overwritten" and the conflict cascade that follows.
    # It must be put back after the merge: untracked local files (a tool config, notes) used to
    # vanish from the working tree and survive only in the stash.
    # The merge happens in the main checkout, so it lands on whatever branch is checked out there:
    # off the base branch it would put the ticket on someone's feature branch.
    HEAD_BRANCH="$(git -C "$REPO" symbolic-ref --quiet --short HEAD 2>/dev/null)"
    STASH_SHA=""
    if [ "$HEAD_BRANCH" = "$BASE" ] && git -C "$REPO" status --porcelain 2>/dev/null | grep -qv '^?? .claude/'; then
      if git -C "$REPO" stash push -u -m "driver-guard-$KEY-$CODE" >>"$DLOG" 2>&1; then
        STASH_SHA="$(git -C "$REPO" rev-parse -q --verify refs/stash)"
        log "STASH-GUARD $CODE"
      fi
    fi
    if [ "$HEAD_BRANCH" != "$BASE" ]; then
      reset_status_if "$CODE" "in review" "${ST_IN_PROGRESS:-}" "In Progress"
      log "TICKET-CONFLICT $CODE (main checkout is on '${HEAD_BRANCH:-detached HEAD}', not on $BASE: not merged) -> worktree and branch kept, needs a person"
    elif git -C "$REPO" merge --no-ff -m "Merge $BR (ticket $CODE)" "$BR" >>"$DLOG" 2>&1; then
      log "TICKET-MERGED $CODE ($AHEAD commit) -> $BASE"
      git -C "$REPO" worktree remove --force "$WT" 2>/dev/null || true
      git -C "$REPO" branch -d "$BR" 2>/dev/null || git -C "$REPO" branch -D "$BR" 2>/dev/null || true
    else
      git -C "$REPO" merge --abort 2>/dev/null || true
      # Il worker ha già portato il ticket In Review (step 9), ma il lavoro NON è su main. Lasciandolo
      # lì si autoblocca: al giro successivo il worker si ferma da solo perché "già In Review", e il
      # ticket resta fermo finché non lo resetta un umano. Riportarlo indietro lo rende ripassabile.
      reset_status_if "$CODE" "in review" "${ST_IN_PROGRESS:-}" "In Progress"
      log "TICKET-CONFLICT $CODE -> worktree and branch kept, needs review"
    fi
    [ -z "$STASH_SHA" ] || restore_stash "$STASH_SHA" "$CODE"
  elif [ "$POST_STATE" = "waiting" ]; then
    log "TICKET-WAITING $CODE (ciclo=$POST_CYCLES domanda=${POST_QUESTION_ID:-–}) -> rimuovo worktree e continuo la coda"
    git -C "$REPO" worktree remove --force "$WT" 2>/dev/null || true
    git -C "$REPO" branch -D "$BR" 2>/dev/null || true
  elif [ "$POST_STATE" = "escalated" ]; then
    log "TICKET-ESCALATED $CODE (cicli=$POST_CYCLES) -> rimuovo worktree, richiede intervento umano"
    git -C "$REPO" worktree remove --force "$WT" 2>/dev/null || true
    git -C "$REPO" branch -D "$BR" 2>/dev/null || true
  elif RESETS="$(session_limit_reset "$TLOG" "$RC")"; then
    # Il credito è finito: non è colpa del ticket e non lo sarà del prossimo. Continuare significa
    # provare tutti i rimasti a venti secondi l'uno — per ognuno un lease, un worktree completo e uno
    # stato portato avanti e indietro — e ritrovarsi la coda consumata senza una riga di codice.
    reset_status_if "$CODE" "in progress" "${ST_OPEN:-}" "Open"
    git -C "$REPO" worktree remove --force "$WT" 2>/dev/null || true
    git -C "$REPO" branch -D "$BR" 2>/dev/null || true
    lease_release "$CODE" "$KEY" "$RUN_ID"
    CURRENT_CODE=""
    log "TICKET-INTERRUPTED $CODE (credito finito a metà lavoro) -> ticket torna Open, nessun tentativo speso"
    REMAINING=("${CODES[@]:$IDX}")
    log "DRIVER-HALTED reason=session-limit resets=${RESETS:-?} restanti=${#REMAINING[@]} (${REMAINING[*]:-})"
    HALTED=1
    break
  else
    # "resta Open" era una bugia quando il worker era già arrivato allo step 2: il ticket è In Progress
    # con nessuno che ci lavora, e sulla board sembra preso.
    reset_status_if "$CODE" "in progress" "${ST_OPEN:-}" "Open"
    # Zero commit con il ticket In Review o Resolved e' una verifica riuscita (CVE gia' chiuso, lavoro
    # gia' su main), non un fallimento: il commento "non ci sono riuscito" smentirebbe quelli veri.
    POST_STATUS="$(code_status "$CODE" "$KEY" | tr '[:upper:]' '[:lower:]')"
    case "$POST_STATUS" in
      *"in review"*|*resolved*|*closed*)
        log "TICKET-VERIFIED $CODE (nessun commit, ticket '$POST_STATUS') -> nessun tentativo segnato"
        git -C "$REPO" worktree remove --force "$WT" 2>/dev/null || true
        git -C "$REPO" branch -D "$BR" 2>/dev/null || true
        lease_release "$CODE" "$KEY" "$RUN_ID"
        CURRENT_CODE=""
        log "TICKET-DONE $CODE"
        continue
        ;;
    esac
    # Il tentativo si segna sul ticket, non in un file: è l'unico posto dove una persona lo vede e
    # dove basta una sua risposta per rimettere il ticket in coda.
    if sterile_mark "$CODE" "$KEY" "$(( ATTEMPTS + 1 ))" "$REPO"; then
      log "TICKET-NOCHANGE $CODE (tentativo $(( ATTEMPTS + 1 ))/$AUTOPILOT_STERILE_MAX - nessun commit) -> rimuovo worktree, ticket torna Open"
    else
      # Meglio un tentativo in più che un ticket fermo per un errore di rete: senza il commento il
      # conteggio non avanza e al giro dopo si riprova.
      log "TICKET-STERILE-MARK-FAILED $CODE (tentativo $(( ATTEMPTS + 1 )) non registrato sul ticket)"
    fi
    git -C "$REPO" worktree remove --force "$WT" 2>/dev/null || true
    git -C "$REPO" branch -D "$BR" 2>/dev/null || true
  fi
  # Il rilascio chiude SEMPRE il ticket in corso, qualunque sia stato l'esito: un lease non rilasciato
  # tiene occupato il ticket fino alla scadenza anche quando qui non lavora più nessuno.
  lease_release "$CODE" "$KEY" "$RUN_ID"
  CURRENT_CODE=""   # rilasciato qui: il trap non deve riprovarci
  log "TICKET-DONE $CODE"
done

# Un driver fermato dal credito NON scrive DRIVER-END: la coda non e' finita, e' sospesa. L'heartbeat
# distingue i due casi e l'orchestratore non deve archiviare una run che ha ancora ticket da fare.
if [ -z "${HALTED:-}" ]; then
  log "DRIVER-END repo=$KEY"
fi
exit 0
