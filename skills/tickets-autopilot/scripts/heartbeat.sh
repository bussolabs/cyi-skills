#!/usr/bin/env bash
# heartbeat.sh [--interval MIN] [--release-every N] [--mark-release] <DRIVER_LOG...>
#
# Watcher unico da lanciare in run_in_background. Attende l'intervallo (20 minuti di default) ma si
# sveglia subito su un evento NUOVO che riguarda una persona, poi stampa un aggiornamento pronto da
# riferire all'utente.
#
# Due regole che sono la ragione di questa riscrittura:
#
#   1. Si guardano solo le righe NUOVE. La versione precedente contava con `grep -c` su tutto il log
#      dall'inizio della run: dal primo fallimento in poi ogni battito ri-armato usciva subito, e
#      l'aggiornamento arrivava di continuo invece che ogni 20 minuti.
#   2. Lo stato sta in un file accanto al log (`<LOG>.beat`), non negli argomenti. Ripassare a mano
#      "quanti ne aveva mergiati" a ogni ri-armo era la causa del falso REL-READY: bastava leggere il
#      log di una run precedente per credere che ci fosse da rilasciare.
#
# L'orchestratore lo ri-arma a ogni firing, finche' i driver non sono finiti.
#
# ENV:
#   AUTOPILOT_RELEASE_EVERY  soglia di mergiati per progetto (default 5; 0 disabilita)
#   AUTOPILOT_NOTIFY_CMD     optional command that receives the alert text as its last argument
#                            (e.g. a script that pushes it to a phone); unset = no notification
#   AUTOPILOT_BEAT_SECONDS   attesa in secondi, scavalca --interval (per i test)
#   AUTOPILOT_BEAT_STEP      granularita' del sonno in secondi (default 20)
set -uo pipefail

INTERVAL_MIN=20
RELEASE_EVERY="${AUTOPILOT_RELEASE_EVERY:-5}"
MARK_RELEASE=0
LOGS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --interval)       INTERVAL_MIN="$2"; shift 2 ;;
    --release-every)  RELEASE_EVERY="$2"; shift 2 ;;
    --mark-release)   MARK_RELEASE=1; shift ;;
    -h|--help)        sed -n '2,4p' "$0"; exit 0 ;;
    *)                LOGS+=("$1"); shift ;;
  esac
done

if [ "${#LOGS[@]}" -eq 0 ]; then
  printf 'Uso: heartbeat.sh [--interval MIN] [--release-every N] [--mark-release] <DRIVER_LOG...>\n' >&2
  exit 2
fi

STEP="${AUTOPILOT_BEAT_STEP:-20}"
WAIT="${AUTOPILOT_BEAT_SECONDS:-$(( INTERVAL_MIN * 60 ))}"

# A ticket code: the server allows digits in project keys (`AB1-7`), not only letters.
CODE_RE='[A-Z0-9]+-[0-9]+'

ATTENTION='TICKET-(CONFLICT|ESCALATED|STATE-ERROR|WAITING|STERILE)|DRIVER-HALTED|DRIVER-END'

# --- stato per log ------------------------------------------------------------------------------
state_file(){ printf '%s.beat' "$1"; }

state_get(){ # <log> <chiave> <default>
  local value
  value="$(grep -E "^$2=" "$(state_file "$1")" 2>/dev/null | tail -1 | cut -d= -f2-)"
  printf '%s' "${value:-$3}"
}

state_put(){ # <log> <offset> <mergiati-all-ultimo-rilascio>
  printf 'offset=%s\nmerged_at_last_release=%s\n' "$2" "$3" >"$(state_file "$1")"
}

line_count(){ awk 'END { print NR + 0 }' "$1" 2>/dev/null || printf '0'; }
# Con `grep -c` questa funzione rispondeva "0\n0" su un log senza merge: grep stampa 0 ED esce 1,
# quindi scattava anche il ramo di fallback. Il risultato finiva in un'espressione aritmetica e la
# rompeva, in silenzio, proprio sui progetti che non avevano ancora mergiato niente.
merged_count(){ awk '/TICKET-MERGED / { n++ } END { print n + 0 }' "$1" 2>/dev/null || printf '0'; }
key_of(){ basename "$1" .driver.log; }

# L'offset puo' superare le righe del log: succede quando l'orchestratore lo azzera prima di
# rilanciare il driver. Ripartire da zero e' l'unica lettura onesta.
offset_of(){
  local log="$1" offset lines
  offset="$(state_get "$log" offset 0)"
  lines="$(line_count "$log")"
  [ "${offset:-0}" -gt "$lines" ] && offset=0
  printf '%s' "${offset:-0}"
}

new_lines(){ awk -v n="$(offset_of "$1")" 'NR > n' "$1" 2>/dev/null; }

# Il delta si legge tra due confini fissati: dall'offset dell'ultimo battito alla riga in cui siamo
# arrivati ADESSO. Senza il confine superiore, le righe che il driver scrive tra la lettura e il
# salvataggio dello stato finirebbero sotto il nuovo offset senza essere mai riferite: una domanda al
# cliente sparita, e nessuno che aspetta una risposta.
lines_between(){ awk -v a="$1" -v b="$2" 'NR > a && NR <= b' "$3" 2>/dev/null; }

# --- --mark-release: il rilascio e' avvenuto, la soglia riparte da qui --------------------------
if [ "$MARK_RELEASE" -eq 1 ]; then
  for log in "${LOGS[@]}"; do
    m="$(merged_count "$log")"
    state_put "$log" "$(state_get "$log" offset 0)" "$m"
    printf 'RILASCIO segnato: %s a %s mergiati\n' "$(key_of "$log")" "$m"
  done
  exit 0
fi

# --- attesa, con sveglia sugli eventi nuovi -----------------------------------------------------
iters=0
[ "$WAIT" -gt 0 ] && [ "$STEP" -gt 0 ] && iters=$(( WAIT / STEP ))
i=0
woke=""
while :; do
  for log in "${LOGS[@]}"; do
    hit="$(new_lines "$log" | grep -oE "$ATTENTION" | head -1)"
    [ -n "$hit" ] && { woke="$hit"; break; }
  done
  [ -n "$woke" ] && break
  [ "$i" -ge "$iters" ] && break
  sleep "$STEP"
  i=$(( i + 1 ))
done

# --- lettura del delta e composizione del rapporto ----------------------------------------------
now_seconds(){
  local h m s
  read -r h m s <<<"$(date '+%H %M %S')"
  printf '%s' $(( 10#$h * 3600 + 10#$m * 60 + 10#$s ))
}

# I log portano l'ora ma non la data: a cavallo di mezzanotte la differenza sarebbe negativa.
minutes_since(){ # <HH:MM:SS>
  local h m s then delta
  IFS=: read -r h m s <<<"$1"
  [ -z "${s:-}" ] && { printf '0'; return; }
  then=$(( 10#$h * 3600 + 10#$m * 60 + 10#$s ))
  delta=$(( $(now_seconds) - then ))
  [ "$delta" -lt 0 ] && delta=$(( delta + 86400 ))
  printf '%s' $(( delta / 60 ))
}

time_of(){ printf '%s' "$1" | grep -oE '[0-9]{2}:[0-9]{2}:[0-9]{2}' | head -1; }
hm_of(){ printf '%s' "$(time_of "$1")" | cut -c1-5; }

# Una lista di ventuno codici non e' un aggiornamento, e' un muro. Sopra i sei si dice quanti sono.
codes_of(){ # <testo> <evento>
  printf '%s\n' "$1" | grep -oE "$2 $CODE_RE" | awk '{ print $2 }' | awk '!seen[$0]++' \
    | awk 'NR <= 6 { printf "%s ", $0 } END { if (NR > 6) printf "+%d ", NR - 6 }' | sed 's/ *$//'
}

# Mediane misurate sulle run passate: senza un numero vero la riga "da quanto" non dice niente.
MEDIANS="$(node "$(cd "$(dirname "$0")" && pwd)/timings.js" 2>/dev/null | node -e '
  let raw = ""; process.stdin.on("data", d => raw += d).on("end", () => {
    let data = {}; try { data = JSON.parse(raw); } catch {}
    for (const [k, v] of Object.entries(data)) if (!k.startsWith("_")) process.stdout.write(`${k} ${v}\n`);
    process.stdout.write(`_default ${data._default ?? 30}\n`);
  });' 2>/dev/null)"

median_for(){
  local m
  m="$(printf '%s\n' "$MEDIANS" | awk -v k="$1" '$1 == k { print $2 }' | head -1)"
  [ -z "$m" ] && m="$(printf '%s\n' "$MEDIANS" | awk '$1 == "_default" { print $2 }' | head -1)"
  printf '%s' "${m:-30}"
}

BODY=""
RELEASE=""
ALERTS=""
ALL_ENDED=1
ENDED_NOW=0
attn(){ ALERTS="${ALERTS:+$ALERTS · }$1"; }

SNAP=()
for log in "${LOGS[@]}"; do
  KEY="$(key_of "$log")"
  UPTO="$(line_count "$log")"
  SNAP+=("$UPTO")
  DELTA="$(lines_between "$(offset_of "$log")" "$UPTO" "$log")"
  ALL="$(cat "$log" 2>/dev/null)"
  # Azzerate a ogni giro: senza, l'ora di reset di un progetto fermato finirebbe nel messaggio di
  # un altro progetto che si e' fermato dopo, e direbbe l'ora sbagliata.
  RESETS=""
  LEFT=""

  # --- stato del driver -------------------------------------------------------------------------
  HALTED="$(printf '%s\n' "$ALL" | grep 'DRIVER-HALTED' | tail -1)"
  ENDED="$(printf '%s\n' "$ALL" | grep 'DRIVER-END' | tail -1)"
  PID="$(printf '%s\n' "$ALL" | grep 'DRIVER-START' | tail -1 | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p')"
  [ -z "$ENDED" ] && [ -z "$HALTED" ] && ALL_ENDED=0

  REASON=""
  if [ -n "$HALTED" ]; then
    REASON="$(printf '%s' "$HALTED" | sed -n 's/.*reason=\([^ ]*\).*/\1/p')"
    RESETS="$(printf '%s' "$HALTED" | sed -n 's/.*resets=\([^ ]*\).*/\1/p')"
    LEFT="$(printf '%s' "$HALTED" | sed -n 's/.*restanti=\([0-9][0-9]*\).*/\1/p')"
    if [ "$REASON" = "session-limit" ]; then
      STATO="fermato alle $(hm_of "$HALTED") · credito finito, riparte alle ${RESETS:-?} · ${LEFT:-0} ticket ancora in coda, intatti"
    else
      # Any other halt happens before a ticket is touched and does not resume by itself.
      STATO="fermato alle $(hm_of "$HALTED") · motivo ${REASON:-?}, serve una mano · ${LEFT:-0} ticket ancora in coda, intatti"
    fi
  elif [ -n "$ENDED" ]; then
    STATO="coda finita alle $(hm_of "$ENDED")"
  elif [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    STATO="driver attivo"
  else
    STATO="driver spento"
  fi

  # --- cosa sta facendo adesso ------------------------------------------------------------------
  ADESSO="nessun ticket in lavorazione"
  LAST_START="$(grep -n 'TICKET-START ' "$log" 2>/dev/null | tail -1)"
  if [ -n "$LAST_START" ]; then
    LINENO_START="${LAST_START%%:*}"
    CUR="$(printf '%s' "$LAST_START" | grep -oE "$CODE_RE\$")"
    # Anchored at end of line: otherwise "TICKET-DONE ABC-10" would also mark ABC-1 as closed.
    if [ -n "$CUR" ] && ! tail -n "+$(( LINENO_START + 1 ))" "$log" 2>/dev/null | grep -qE "TICKET-DONE $CUR\$"; then
      ADESSO="adesso $CUR da $(minutes_since "$(time_of "$LAST_START")") min (mediana $(median_for "$KEY") min)"
    fi
  fi

  # --- le novita' del periodo -------------------------------------------------------------------
  NUOVI=""
  add(){ [ -n "$2" ] && NUOVI="${NUOVI:+$NUOVI · }$1 $2"; return 0; }
  add "mergiati"             "$(codes_of "$DELTA" TICKET-MERGED)"
  add "in attesa di risposta" "$(codes_of "$DELTA" TICKET-WAITING)"
  add "ripresi"              "$(codes_of "$DELTA" TICKET-RESUMED)"
  add "in conflitto"         "$(codes_of "$DELTA" TICKET-CONFLICT)"
  add "da guardare"          "$(codes_of "$DELTA" TICKET-ESCALATED)"
  add "messi da parte"       "$(codes_of "$DELTA" TICKET-STERILE)"
  add "interrotti"           "$(codes_of "$DELTA" TICKET-INTERRUPTED)"
  add "senza risultato"      "$(codes_of "$DELTA" TICKET-NOCHANGE)"
  add "verificati senza modifiche" "$(codes_of "$DELTA" TICKET-VERIFIED)"
  add "tentativo non registrato" "$(codes_of "$DELTA" TICKET-STERILE-MARK-FAILED)"
  add "presi da altri"       "$(codes_of "$DELTA" TICKET-HELD)"
  add "stato non leggibile"  "$(codes_of "$DELTA" TICKET-STATE-ERROR)"
  [ -z "$NUOVI" ] && NUOVI="nessuna novità"

  BODY="$BODY$KEY · $ADESSO · $STATO
   nuovi: $NUOVI
"

  # --- soglia di rilascio, per progetto ---------------------------------------------------------
  if [ "${RELEASE_EVERY:-0}" -gt 0 ]; then
    M_TOT="$(merged_count "$log")"
    M_LAST="$(state_get "$log" merged_at_last_release 0)"
    SINCE=$(( M_TOT - M_LAST ))
    if [ "$SINCE" -ge "$RELEASE_EVERY" ]; then
      RELEASE="${RELEASE:+$RELEASE · }$KEY sì ($SINCE mergiati dall'ultimo rilascio, soglia $RELEASE_EVERY)"
    else
      RELEASE="${RELEASE:+$RELEASE · }$KEY no ($SINCE su $RELEASE_EVERY)"
    fi
  fi

  # --- what deserves a notification -------------------------------------------------------------
  C="$(codes_of "$DELTA" TICKET-WAITING)";     [ -n "$C" ] && attn "$C aspetta una tua risposta"
  C="$(codes_of "$DELTA" TICKET-CONFLICT)";    [ -n "$C" ] && attn "$C: conflitto sul merge, serve una mano"
  C="$(codes_of "$DELTA" TICKET-ESCALATED)";   [ -n "$C" ] && attn "$C: due giri di domande e ancora fermo, serve il team"
  C="$(codes_of "$DELTA" TICKET-STERILE)";     [ -n "$C" ] && attn "$C messo da parte: tentativi finiti senza risultato"
  C="$(codes_of "$DELTA" TICKET-STATE-ERROR)"; [ -n "$C" ] && attn "$C: non riesco a leggere i commenti del ticket"
  if printf '%s\n' "$DELTA" | grep -q 'DRIVER-HALTED'; then
    if [ "$REASON" = "session-limit" ]; then
      attn "$KEY: credito finito, riparte alle ${RESETS:-?}, ${LEFT:-0} ticket ancora in coda"
      HALT_MOTIVO="${HALT_MOTIVO:-credito finito}"
    else
      attn "$KEY: driver fermato ($REASON), ${LEFT:-0} ticket ancora in coda"
      HALT_MOTIVO="${HALT_MOTIVO:-driver fermato ($REASON)}"
    fi
  fi
  printf '%s\n' "$DELTA" | grep -q 'DRIVER-END' && ENDED_NOW=1
done

# --- motivo del battito -------------------------------------------------------------------------
case "$woke" in
  DRIVER-HALTED)       MOTIVO="${HALT_MOTIVO:-driver fermato}" ;;
  TICKET-CONFLICT)     MOTIVO="conflitto" ;;
  TICKET-ESCALATED)    MOTIVO="serve il team" ;;
  TICKET-STATE-ERROR)  MOTIVO="stato non leggibile" ;;
  TICKET-STERILE)      MOTIVO="ticket messo da parte" ;;
  TICKET-WAITING)      MOTIVO="domanda al cliente" ;;
  DRIVER-END)          MOTIVO="coda finita" ;;
  *)                   MOTIVO="battito $INTERVAL_MIN min" ;;
esac

# --- riepilogo quando tutte le code sono chiuse -------------------------------------------------
# Only on the beat where the last queue ends: otherwise every later beat would send the same
# summary as a notification forever.
if [ "$ALL_ENDED" -eq 1 ] && [ "$ENDED_NOW" -eq 1 ]; then
  RIEPILOGO=""
  for log in "${LOGS[@]}"; do
    ALL="$(cat "$log" 2>/dev/null)"
    RIEPILOGO="${RIEPILOGO:+$RIEPILOGO · }$(key_of "$log"): $(printf '%s\n' "$ALL" | grep -c 'TICKET-MERGED ') mergiati, $(printf '%s\n' "$ALL" | grep -oE "TICKET-WAITING $CODE_RE" | awk '{print $2}' | sort -u | wc -l | tr -d ' ') in attesa, $(printf '%s\n' "$ALL" | grep -oE "TICKET-(ESCALATED|CONFLICT|STERILE) $CODE_RE" | awk '{print $2}' | sort -u | wc -l | tr -d ' ') da guardare"
  done
  attn "coda finita — $RIEPILOGO"
fi

# --- print and, when needed, notify ------------------------------------------------------------
printf 'AGGIORNAMENTO %s · motivo: %s\n' "$(date '+%H:%M')" "$MOTIVO"
printf '%s' "$BODY"
[ -n "$RELEASE" ] && printf 'RILASCIO: %s\n' "$RELEASE"
printf 'AVVISI: %s\n' "${ALERTS:--}"

# AUTOPILOT_NOTIFY_CMD is either the path of an executable (spaces allowed, no quoting needed), run
# directly, or a shell command line with its own flags. Either way the alert text arrives as the last
# argument, never spliced into the command line, and also as AUTOPILOT_NOTIFY_TEXT for commands that
# need it elsewhere (a pipeline, a JSON body). A failing notifier must not break the beat.
notify(){
  local cmd="$AUTOPILOT_NOTIFY_CMD"
  export AUTOPILOT_NOTIFY_TEXT="$1"
  if [ -f "$cmd" ] && [ -x "$cmd" ]; then
    "$cmd" "$1"
  else
    sh -c "$cmd"' "$1"' autopilot-notify "$1"
  fi
}
if [ -n "$ALERTS" ] && [ -n "${AUTOPILOT_NOTIFY_CMD:-}" ]; then
  notify "$(printf '%s' "$ALERTS" | cut -c1-280)" >/dev/null 2>&1 || true
fi

# --- l'offset avanza solo ora, e solo fino alla riga davvero letta ------------------------------
idx=0
for log in "${LOGS[@]}"; do
  state_put "$log" "${SNAP[$idx]}" "$(state_get "$log" merged_at_last_release 0)"
  idx=$(( idx + 1 ))
done
