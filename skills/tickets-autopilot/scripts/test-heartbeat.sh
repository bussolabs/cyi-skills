#!/usr/bin/env bash
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BEAT="$SCRIPT_DIR/heartbeat.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# I test non devono mai mandare notifiche vere ne' leggere i log delle run reali.
unset AUTOPILOT_NOTIFY_CMD
export AUTOPILOT_WORKDIR="$TMP"
export AUTOPILOT_BEAT_STEP=1

LOG="$TMP/ABC.driver.log"
LOG2="$TMP/XYZ.driver.log"
FAILED=0

fail(){ printf 'FAIL (%s): %s\n' "$1" "$2" >&2; FAILED=1; }

beat(){ # <secondi di attesa> <log...>
  local secs="$1"; shift
  AUTOPILOT_BEAT_SECONDS="$secs" bash "$BEAT" "$@" 2>&1
}

assert_has(){ # <etichetta> <output> <testo atteso>
  case "$2" in *"$3"*) : ;; *) fail "$1" "manca \"$3\" in:
$2" ;; esac
}

assert_hasnt(){ # <etichetta> <output> <testo non atteso>
  case "$2" in *"$3"*) fail "$1" "non doveva esserci \"$3\" in:
$2" ;; *) : ;; esac
}

# --- 1. Il difetto storico: un NOCHANGE gia' nel log non deve far uscire subito il battito -------
# Prima della correzione il conteggio era cumulativo, quindi dal primo fallimento in poi ogni battito
# ri-armato usciva a i=0 e l'aggiornamento arrivava di continuo invece che ogni 20 minuti.
cat >"$LOG" <<'EOF'
[ABC 20:19:53] DRIVER-START pid=999999 repo=/tmp/repo ticket=2 (ABC-440 ABC-423)
[ABC 20:39:43] TICKET-NOCHANGE ABC-440 (tentativo 1/2 - nessun commit) -> ticket torna Open
[ABC 20:39:45] TICKET-DONE ABC-440
EOF
START="$(date +%s)"
OUT="$(beat 3 "$LOG")"
ELAPSED=$(( $(date +%s) - START ))
[ "$ELAPSED" -ge 2 ] || fail 'nochange-non-sveglia' "uscito dopo ${ELAPSED}s invece di attendere"
assert_has 'nochange-non-sveglia' "$OUT" 'battito'

# --- 2. Il delta: al secondo battito si vede solo cio' che e' successo dopo il primo -------------
printf '[ABC 20:50:01] TICKET-START ABC-423\n' >>"$LOG"
printf '[ABC 21:17:30] TICKET-MERGED ABC-423 (1 commit) -> main\n' >>"$LOG"
printf '[ABC 21:17:31] TICKET-DONE ABC-423\n' >>"$LOG"
OUT="$(beat 0 "$LOG")"
assert_has 'delta' "$OUT" 'ABC-423'
assert_hasnt 'delta' "$OUT" 'ABC-440'

# Terzo battito senza novita': deve dirlo, non ristampare quello di prima.
OUT="$(beat 0 "$LOG")"
assert_has 'delta-vuoto' "$OUT" 'nessuna novità'
assert_hasnt 'delta-vuoto' "$OUT" 'ABC-423'

# --- 3. Cosa sta facendo adesso, e da quanto ----------------------------------------------------
NOW_HMS="$(date -v-12M '+%H:%M:%S' 2>/dev/null || date -d '12 minutes ago' '+%H:%M:%S')"
printf '[ABC %s] TICKET-START ABC-401\n' "$NOW_HMS" >>"$LOG"
OUT="$(beat 0 "$LOG")"
assert_has 'in-corso' "$OUT" 'adesso ABC-401'
assert_has 'in-corso' "$OUT" 'da 12 min'

# Un codice non deve essere chiuso dal codice di un altro: ABC-4010 non chiude ABC-401.
printf '[ABC 21:59:00] TICKET-DONE ABC-4010\n' >>"$LOG"
OUT="$(beat 0 "$LOG")"
assert_has 'in-corso-prefisso' "$OUT" 'adesso ABC-401'

# Chiuso il ticket, non c'e' piu' niente in lavorazione: "adesso" non deve mentire.
printf '[ABC 22:00:00] TICKET-DONE ABC-401\n' >>"$LOG"
OUT="$(beat 0 "$LOG")"
assert_hasnt 'in-corso-chiuso' "$OUT" 'adesso ABC-401'
assert_has 'in-corso-chiuso' "$OUT" 'nessun ticket in lavorazione'

# --- 4. Driver vivo o morto per davvero, non "qualcuno e' attivo" -------------------------------
assert_has 'driver-morto' "$OUT" 'driver spento'

# --- 5. Due progetti, un solo aggiornamento -----------------------------------------------------
cat >"$LOG2" <<'EOF'
[XYZ 09:00:00] DRIVER-START pid=999998 repo=/tmp/repo2 ticket=1 (XYZ-10)
[XYZ 09:00:01] TICKET-START XYZ-10
EOF
OUT="$(beat 0 "$LOG" "$LOG2")"
assert_has 'multi-log' "$OUT" 'ABC ·'
assert_has 'multi-log' "$OUT" 'XYZ ·'
assert_has 'multi-log' "$OUT" 'adesso XYZ-10'

# --- 6. Soglia di rilascio, per progetto e non globale ------------------------------------------
for n in 1 2 3 4 5; do
  printf '[ABC 22:%02d:00] TICKET-MERGED ABC-5%02d (1 commit) -> main\n' "$n" "$n" >>"$LOG"
done
OUT="$(beat 0 "$LOG" "$LOG2")"
assert_has 'rilascio' "$OUT" 'RILASCIO: ABC sì'
assert_hasnt 'rilascio' "$OUT" 'XYZ sì'

# Dopo il rilascio la soglia riparte da capo.
bash "$BEAT" --mark-release "$LOG" >/dev/null 2>&1
OUT="$(beat 0 "$LOG")"
assert_hasnt 'rilascio-azzerato' "$OUT" 'RILASCIO: ABC sì'

# --- 7. Alerts: silence on routine beats, a line when a person is needed ------------------------
OUT="$(beat 0 "$LOG")"
assert_has 'alert-silent' "$OUT" 'AVVISI: -'

printf '[ABC 22:30:00] TICKET-WAITING ABC-390 (ciclo=1 domanda=q1) -> continuo la coda\n' >>"$LOG"
OUT="$(beat 5 "$LOG")"
assert_has 'alert-question' "$OUT" 'ABC-390'
assert_hasnt 'alert-question' "$OUT" 'AVVISI: -'
assert_has 'alert-question' "$OUT" 'motivo: domanda al cliente'

# --- 7b. The notification hook runs only when set, and only when there is an alert ---------------
NOTIFIED="$TMP/notified.txt"
cat >"$TMP/notify.sh" <<'SH'
#!/usr/bin/env bash
printf '%s|%s\n' "$1" "$2" >>"$NOTIFIED_FILE"
SH
chmod +x "$TMP/notify.sh"
NOTIFIED_FILE="$NOTIFIED" AUTOPILOT_NOTIFY_CMD="$TMP/notify.sh --title" beat 0 "$LOG" >/dev/null
[ -s "$NOTIFIED" ] && fail 'notify-routine' "notified on a routine beat: $(cat "$NOTIFIED")"
printf '[ABC 22:40:00] TICKET-CONFLICT ABC-391 -> lascio worktree+branch\n' >>"$LOG"
NOTIFIED_FILE="$NOTIFIED" AUTOPILOT_NOTIFY_CMD="$TMP/notify.sh --title" beat 5 "$LOG" >/dev/null
grep -q '^--title|ABC-391: conflitto' "$NOTIFIED" 2>/dev/null \
  || fail 'notify-alert' "hook not called with the alert as one argument: $(cat "$NOTIFIED" 2>/dev/null)"

# --- 8. Credito finito: motivo dedicato, ora di ripartenza, coda dichiarata intatta -------------
printf '[ABC 23:00:00] DRIVER-HALTED reason=session-limit resets=03:00 restanti=12 (ABC-376 ABC-374)\n' >>"$LOG"
OUT="$(beat 5 "$LOG")"
assert_has 'limite' "$OUT" 'motivo: credito finito'
assert_has 'limite' "$OUT" '03:00'
assert_has 'limite' "$OUT" '12 ticket'

# --- 9. Log azzerato tra due battiti: nessun crash, nessun delta inventato ----------------------
: >"$LOG"
printf '[ABC 08:00:00] DRIVER-START pid=999997 repo=/tmp/repo ticket=1 (ABC-1)\n' >>"$LOG"
OUT="$(beat 0 "$LOG")"
assert_has 'log-azzerato' "$OUT" 'ABC ·'

# --- 10. Un progetto senza nessun merge non deve rompere il conteggio ----------------------------
# `grep -c` stampa 0 ED esce 1: il fallback scattava lo stesso e il valore diventava "0\n0", che
# mandava in errore l'espressione aritmetica della soglia di rilascio. In silenzio, su stderr.
LOG3="$TMP/NOP.driver.log"
cat >"$LOG3" <<'EOF'
[NOP 07:00:00] DRIVER-START pid=999996 repo=/tmp/repo3 ticket=1 (NOP-1)
[NOP 07:00:01] TICKET-START NOP-1
EOF
ERR="$(AUTOPILOT_BEAT_SECONDS=0 bash "$BEAT" "$LOG3" 2>&1 >/dev/null)"
[ -z "$ERR" ] || fail 'zero-merge' "ha scritto errori su stderr: $ERR"
OUT="$(beat 0 "$LOG3")"
assert_has 'zero-merge' "$OUT" 'NOP no (0 su 5)'

# --- 11. Coda finita su tutti i log: riepilogo e motivo dedicato --------------------------------
printf '[ABC 08:10:00] TICKET-MERGED ABC-1 (1 commit) -> main\n' >>"$LOG"
printf '[ABC 08:10:01] DRIVER-END repo=ABC\n' >>"$LOG"
OUT="$(beat 5 "$LOG")"
assert_has 'fine-coda' "$OUT" 'motivo: coda finita'
assert_has 'fine-coda' "$OUT" 'AVVISI:'
assert_hasnt 'fine-coda' "$OUT" 'AVVISI: -'

# --- 12. Project keys with digits (the server allows [A-Z0-9]+, e.g. AB1) ------------------------
LOG4="$TMP/AB1.driver.log"
NOW_HMS="$(date -v-3M '+%H:%M:%S' 2>/dev/null || date -d '3 minutes ago' '+%H:%M:%S')"
cat >"$LOG4" <<EOF
[AB1 08:00:00] DRIVER-START pid=999995 repo=/tmp/repo4 ticket=2 (AB1-7 AB1-8)
[AB1 08:00:01] TICKET-START AB1-7
[AB1 08:20:00] TICKET-WAITING AB1-7 (ciclo=1 domanda=q1) -> continuo la coda
[AB1 08:20:01] TICKET-DONE AB1-7
[AB1 $NOW_HMS] TICKET-START AB1-8
EOF
OUT="$(beat 5 "$LOG4")"
assert_has 'digit-key' "$OUT" 'AB1-7 aspetta una tua risposta'
assert_has 'digit-key' "$OUT" 'adesso AB1-8'

# timings.js measures the same keys.
TLOGS="$TMP/timings/logs"; mkdir -p "$TLOGS"
printf '[AB1 08:00:00] TICKET-START AB1-7\n[AB1 08:30:00] TICKET-MERGED AB1-7 (1 commit) -> main\n' >"$TLOGS/AB1.driver.log"
TIMES="$(AUTOPILOT_WORKDIR="$TMP/timings" CLAUDE_CONFIG_DIR="$TMP/no-config" node "$SCRIPT_DIR/timings.js")"
assert_has 'digit-key-timings' "$TIMES" '"AB1":30'

# --- 13. A halt that is not the usage limit is not reported as "credit finished" ----------------
LOG5="$TMP/BIN.driver.log"
printf "[BIN 09:00:00] DRIVER-HALTED reason=claude-missing (worker binary 'claude' not found: install it or set AUTOPILOT_CLAUDE) restanti=2 (BIN-1 BIN-2)\n" >"$LOG5"
OUT="$(beat 5 "$LOG5")"
assert_hasnt 'halt-reason' "$OUT" 'credito finito'
assert_has 'halt-reason' "$OUT" 'claude-missing'
assert_hasnt 'halt-reason' "$OUT" 'AVVISI: -'

# --- 14. Notification command: a path with spaces works, and the text is also in the environment -
mkdir -p "$TMP/my tools"
cat >"$TMP/my tools/notify.sh" <<'SH'
#!/usr/bin/env bash
printf 'arg=%s env=%s\n' "$1" "$AUTOPILOT_NOTIFY_TEXT" >>"$NOTIFIED_FILE"
SH
chmod +x "$TMP/my tools/notify.sh"
: >"$NOTIFIED"
printf '[ABC 23:10:00] TICKET-CONFLICT ABC-392 -> lascio worktree+branch\n' >>"$LOG"
NOTIFIED_FILE="$NOTIFIED" AUTOPILOT_NOTIFY_CMD="$TMP/my tools/notify.sh" beat 5 "$LOG" >/dev/null
grep -q '^arg=ABC-392: conflitto.* env=ABC-392: conflitto' "$NOTIFIED" \
  || fail 'notify-spaces' "path with spaces not run, or text missing: $(cat "$NOTIFIED")"

[ "$FAILED" -eq 0 ] || exit 1
printf 'OK: heartbeat\n'
