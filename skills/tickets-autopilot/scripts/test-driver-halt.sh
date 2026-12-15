#!/usr/bin/env bash
# Prova il ciclo del driver con `claude` e `cyi` finti: nessun ticket vero, nessun repository vero.
# E' l'unico modo di verificare il comportamento che conta davvero — che dopo il credito finito la
# coda resti intatta — senza aspettare di finire il credito per scoprirlo.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DRIVER="$SCRIPT_DIR/ticket-driver.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0
fail(){ printf 'FAIL (%s): %s\n' "$1" "$2" >&2; FAILED=1; }

mkdir -p "$TMP/bin"

# Il cyi finto tiene in $CYI_STATE i commenti scritti dal driver, e li rilegge come farebbe il
# server: cosi' il conteggio dei tentativi viene provato dove vive davvero, nei commenti.
cat >"$TMP/bin/cyi" <<'EOF'
#!/usr/bin/env bash
# I commenti sono per ticket, come sul server: un file unico farebbe leggere a un ticket i marcatori
# di un altro, e il conteggio dei tentativi sarebbe sbagliato senza che nessun test se ne accorga.
STATE="${CYI_STATE:?}.$3"
case "$*" in
  *"tickets comments"*)
    touch "$STATE"
    printf '{"data":['
    sep=""
    while IFS= read -r line; do
      [ -z "$line" ] && continue
      printf '%s{"id":"c","body":"%s"}' "$sep" "$line"
      sep=","
    done <"$STATE"
    printf ']}\n'
    ;;
  *"tickets comment "*)
    # Registra solo il marcatore: e' l'unica parte che il parser legge, e non contiene virgolette.
    printf '%s\n' "$*" | grep -oE '<!--[^>]*-->' >>"$STATE"
    printf '%s\n' "$*" >>"${CYI_STATE}.calls"
    printf 'ok\n'
    ;;
  *"tickets lease claim"*)   printf '{"ok":true}\n' ;;
  *"tickets lease renew"*)   printf '{"ok":true}\n' ;;
  *"tickets lease release"*) echo "$4" >>"${CYI_STATE}.released"; printf '{"ok":true}\n' ;;
  *"tickets show"*)   printf 'code: X\nstatus %s\n' "${CYI_SHOW_STATUS:-In Progress}" ;;
  *"tickets status"*) printf 'ok\n' ;;
  *) printf '{}\n' ;;
esac
exit 0
EOF

# La sessione muore come muore davvero quando finisce il credito: messaggio noto, rc=1, zero commit.
cat >"$TMP/bin/claude-limite" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$PWD" >>"$CLAUDE_CWD_LOG"
printf "You've hit your session limit · resets 03:00\n"
exit 1
EOF

# Una sessione che fallisce senza limite: e' un tentativo sterile, e la coda deve proseguire.
cat >"$TMP/bin/claude-sterile" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$PWD" >>"$CLAUDE_CWD_LOG"
printf 'Error: non sono riuscito a capire il ticket\n'
exit 1
EOF

# Una sessione che lavora davvero: un commit sul branch del ticket, che il driver deve mergiare.
cat >"$TMP/bin/claude-commit" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$PWD" >>"$CLAUDE_CWD_LOG"
# A unique file per run: several cases commit on the same ticket, and equal content means no commit.
f="lavoro-$$-$RANDOM.txt"
printf 'lavoro\n' >"$f"
git add "$f" && git commit --quiet -m "lavoro del ticket"
exit 0
EOF

# A session that finishes cleanly (rc 0) without commits, whose answer talks about usage limits:
# the model's words are not the CLI's limit signal and must never halt the queue.
cat >"$TMP/bin/claude-talks-limit" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$PWD" >>"$CLAUDE_CWD_LOG"
printf "You've hit your weekly limit · resets Aug 19 is the banner text the ticket asks for.\n"
printf 'Usage limit banner checked: nothing to change.\n'
exit 0
EOF

# Records the prompt it received, then behaves like a sterile session.
cat >"$TMP/bin/claude-prompt" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$PWD" >>"$CLAUDE_CWD_LOG"
for arg in "$@"; do last="$arg"; done
printf '%s\n' "$last" >"$CLAUDE_PROMPT_LOG"
exit 1
EOF

cat >"$TMP/bin/claude-stop" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$PWD" >>"$CLAUDE_CWD_LOG"
kill -s "$STOP_SIGNAL" "$PPID"
exit 0
EOF

chmod +x "$TMP/bin/"*

# The machine running the tests may export its own settings: none of them may leak in.
unset AUTOPILOT_CLAUDE AUTOPILOT_BASE_BRANCH AUTOPILOT_WORKTREES_ROOT CLOSEYOURIT_LANG AUTOPILOT_ST_OPEN AUTOPILOT_ST_IN_PROGRESS AUTOPILOT_ST_IN_REVIEW

REPO="$TMP/apps/demo/demo-app"
mkdir -p "$(dirname "$REPO")"
git init --quiet -b main "$REPO"
git -C "$REPO" config user.email test@example.com
git -C "$REPO" config user.name Test
printf 'ciao\n' >"$REPO/README.md"
git -C "$REPO" add -A
git -C "$REPO" commit --quiet -m "primo"

export PATH="$TMP/bin:$PATH"
export AUTOPILOT_WORKDIR="$TMP/work"
export AUTOPILOT_LEASE_RENEW_EVERY=3600
export ST_OPEN=aaa ST_IN_PROGRESS=bbb ST_IN_REVIEW=ccc
export CYI_STATE="$TMP/commenti"
export CLAUDE_CWD_LOG="$TMP/claude-cwd.log"
rm -f "$CYI_STATE".*
LOG="$TMP/work/logs/ABC.driver.log"
COMMENTI="$CYI_STATE.ABC-1"   # i commenti del ticket che seguiamo per tutto il test

# --- 1. Credito finito: si ferma al primo, i due dopo non vengono nemmeno guardati ---------------
AUTOPILOT_CLAUDE="$TMP/bin/claude-limite" bash "$DRIVER" "$REPO" ABC ABC-1 ABC-2 ABC-3 >/dev/null 2>&1

grep -q 'DRIVER-HALTED reason=session-limit' "$LOG" || fail 'halt' "manca DRIVER-HALTED:
$(cat "$LOG")"
grep -q 'resets=03:00' "$LOG" || fail 'halt' 'ora di reset non riportata'
grep -q 'restanti=2 (ABC-2 ABC-3)' "$LOG" || fail 'halt' "coda residua non dichiarata:
$(grep DRIVER-HALTED "$LOG")"
grep -q 'DRIVER-END' "$LOG" && fail 'halt' 'ha scritto DRIVER-END: la coda e sospesa, non finita'
grep -q 'TICKET-START ABC-2' "$LOG" && fail 'halt' 'ha toccato il ticket successivo'
grep -q 'TICKET-INTERRUPTED ABC-1' "$LOG" || fail 'halt' 'il ticket interrotto non e segnalato'
grep -q 'TICKET-NOCHANGE ABC-1' "$LOG" && fail 'halt' 'ha speso un tentativo sterile sul ticket interrotto'
grep -q "sterile" "$COMMENTI" 2>/dev/null && fail 'halt' 'ha segnato un tentativo su un ticket interrotto dal credito'
# The repo sits under an `apps/` folder on purpose: no folder name changes the layout, the default
# is always `<repo>.worktrees/<CODE>` next to the repo.
EXPECTED_WORKTREE="$(cd "$REPO" && pwd -P).worktrees/ABC-1"
grep -qx "$EXPECTED_WORKTREE" "$CLAUDE_CWD_LOG" \
  || fail 'layout' "worktree creato fuori dal contenitore canonico: $(cat "$CLAUDE_CWD_LOG")"
[ -d "$REPO.worktrees/ABC-1" ] && fail 'halt' 'worktree non rimosso'

# --- 2. Fallimento vero: il tentativo si segna sul ticket e la coda prosegue ---------------------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 ABC-2 >/dev/null 2>&1

grep -q 'TICKET-NOCHANGE ABC-1 (tentativo 1/2' "$LOG" || fail 'sterile' "tentativo non contato:
$(cat "$LOG")"
grep -q 'cyi:tickets-autopilot:sterile:v1 attempt=1' "$COMMENTI" \
  || fail 'sterile' "il tentativo non e finito nei commenti del ticket:
$(cat "$COMMENTI")"
grep -q 'TICKET-START ABC-2' "$LOG" || fail 'sterile' 'la coda si e fermata senza motivo'
grep -q 'DRIVER-END' "$LOG" || fail 'sterile' 'manca DRIVER-END a coda finita'

# --- 3. Il secondo tentativo si spende, il terzo no ---------------------------------------------
AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'TICKET-NOCHANGE ABC-1 (tentativo 2/2' "$LOG" || fail 'secondo-tentativo' "il secondo tentativo non e stato speso:
$(grep ABC-1 "$LOG" | tail -5)"
grep -q "attempt=2" "$COMMENTI" || fail 'secondo-tentativo' 'il secondo marcatore non e sul ticket'

CLAIMS_PRIMA="$(grep -c 'TICKET-CLAIMED ABC-1' "$LOG")"
AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'TICKET-STERILE ABC-1' "$LOG" || fail 'salto' "il ticket non e stato messo da parte:
$(grep ABC-1 "$LOG" | tail -5)"
CLAIMS_DOPO="$(grep -c 'TICKET-CLAIMED ABC-1' "$LOG")"
[ "$CLAIMS_PRIMA" -eq "$CLAIMS_DOPO" ] \
  || fail 'salto' "ha preso il lease su un ticket che doveva saltare ($CLAIMS_PRIMA -> $CLAIMS_DOPO)"

# --- 4. Una risposta di una persona lo rimette in coda, senza nessun comando --------------------
PRIMI_TENTATIVI="$(grep -c 'ABC-1 (tentativo 1/2' "$LOG")"
printf "Ho chiarito la descrizione, riprova pure.\n" >>"$COMMENTI"
AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
CLAIMS_FINE="$(grep -c 'TICKET-CLAIMED ABC-1' "$LOG")"
[ "$CLAIMS_FINE" -gt "$CLAIMS_DOPO" ] \
  || fail 'sblocco' 'dopo la risposta il ticket non e tornato in coda'
# Il conteggio riparte da capo: la risposta gli ridà i suoi tentativi, non solo un giro in più.
[ "$(grep -c 'ABC-1 (tentativo 1/2' "$LOG")" -gt "$PRIMI_TENTATIVI" ] \
  || fail 'sblocco' 'la risposta non ha ridato al ticket i suoi tentativi'

# --- 5. Il commento di una sessione bloccata non vale come risposta -----------------------------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
printf '<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->\n<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->\n<!-- cyi:tickets-autopilot:blocked:v1 -->\n' >"$COMMENTI"
AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'TICKET-STERILE ABC-1' "$LOG" \
  || fail 'blocked' "un commento dell autopilot ha sbloccato il ticket:
$(grep ABC-1 "$LOG" | tail -3)"

# --- 6. Nessun commit ma ticket gia' In Review: e' una verifica riuscita, non un tentativo sterile --
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
CYI_SHOW_STATUS="In Review" AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'TICKET-VERIFIED ABC-1' "$LOG" || fail 'verificato' "manca TICKET-VERIFIED:
$(grep ABC-1 "$LOG" | tail -3)"
grep -q 'TICKET-NOCHANGE ABC-1' "$LOG" && fail 'verificato' 'ha contato un tentativo su un ticket In Review'
grep -q 'sterile' "$COMMENTI" 2>/dev/null && fail 'verificato' 'ha scritto il commento sterile su un ticket In Review'
grep -q 'TICKET-DONE ABC-1' "$LOG" || fail 'verificato' 'manca TICKET-DONE'

# --- 7. Il file non tracciato del checkout principale sopravvive al merge ------------------------
# Lo STASH-GUARD lo parcheggia per mergiare: se non lo rimette, sparisce dal working tree in silenzio.
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
printf 'scratch notes\n' >"$REPO/local-notes.txt"
AUTOPILOT_CLAUDE="$TMP/bin/claude-commit" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'TICKET-MERGED ABC-1' "$LOG" || fail 'stash' "il lavoro non e stato mergiato:
$(grep ABC-1 "$LOG" | tail -3)"
[ -f "$REPO/local-notes.txt" ] || fail 'stash' 'il file non tracciato e sparito dal checkout principale'
[ -z "$(git -C "$REPO" stash list)" ] || fail 'stash' "lo stash del guard e rimasto: $(git -C "$REPO" stash list)"
rm -f "$REPO/local-notes.txt"

# --- 8. Missing worker binary: halt before any ticket, non-zero exit, nothing posted --------------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
AUTOPILOT_CLAUDE="$TMP/bin/does-not-exist" bash "$DRIVER" "$REPO" ABC ABC-1 ABC-2 >/dev/null 2>&1
RC=$?
[ "$RC" -ne 0 ] || fail 'no-binary' 'exit code 0 with no worker binary'
grep -q 'DRIVER-HALTED reason=claude-missing' "$LOG" 2>/dev/null || fail 'no-binary' "missing DRIVER-HALTED:
$(cat "$LOG" 2>/dev/null)"
grep -q 'TICKET-' "$LOG" 2>/dev/null && fail 'no-binary' "touched a ticket: $(grep TICKET- "$LOG")"
[ -e "$CYI_STATE.calls" ] && fail 'no-binary' "posted a comment: $(cat "$CYI_STATE.calls")"

# Without AUTOPILOT_CLAUDE the binary comes from PATH.
mkdir -p "$TMP/pathbin"
cp "$TMP/bin/claude-commit" "$TMP/pathbin/claude"
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
PATH="$TMP/pathbin:$PATH" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'TICKET-MERGED ABC-1' "$LOG" || fail 'path-binary' "claude from PATH not used:
$(cat "$LOG")"

# --- 9. A clean exit (rc 0) whose answer mentions a limit is not a session limit -----------------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
AUTOPILOT_CLAUDE="$TMP/bin/claude-talks-limit" bash "$DRIVER" "$REPO" ABC ABC-1 ABC-2 >/dev/null 2>&1
grep -q 'DRIVER-HALTED' "$LOG" && fail 'limit-text' "halted on the model's text: $(grep DRIVER-HALTED "$LOG")"
grep -q 'TICKET-START ABC-2' "$LOG" || fail 'limit-text' 'the queue stopped'

# --- 10. Status codes resolved by the driver itself when the caller did not export them ----------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
export CLAUDE_PROMPT_LOG="$TMP/prompt.txt"
env -u ST_OPEN -u ST_IN_PROGRESS -u ST_IN_REVIEW AUTOPILOT_CLAUDE="$TMP/bin/claude-prompt" \
  bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q -- '--status in_progress' "$CLAUDE_PROMPT_LOG" 2>/dev/null \
  || fail 'status-ids' "prompt without the In Progress status: $(grep -o -- '--status [^ ]*' "$CLAUDE_PROMPT_LOG" 2>/dev/null | head -2)"
grep -q 'TICKET-STATUS-RESET-SKIPPED' "$LOG" && fail 'status-ids' 'status reset skipped: ST_* not resolved'

# --- 11. Base branch: the prompt names it, the merge lands on it and only on it ------------------
REPO2="$TMP/projects/trunk-repo"
git init --quiet -b trunk "$REPO2"
git -C "$REPO2" config user.email test@example.com
git -C "$REPO2" config user.name Test
printf 'hello\n' >"$REPO2/README.md"
git -C "$REPO2" add -A && git -C "$REPO2" commit --quiet -m "first"
LOG_T="$TMP/work/logs/TRK.driver.log"
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
AUTOPILOT_BASE_BRANCH=trunk AUTOPILOT_CLAUDE="$TMP/bin/claude-prompt" bash "$DRIVER" "$REPO2" TRK TRK-1 >/dev/null 2>&1
grep -q 'ticket/TRK-1 trunk' "$CLAUDE_PROMPT_LOG" || fail 'base-prompt' 'prompt does not name the base branch'
grep -qw 'main' "$CLAUDE_PROMPT_LOG" && fail 'base-prompt' "prompt still hardcodes main: $(grep -ow '.\{20\}main.\{20\}' "$CLAUDE_PROMPT_LOG" | head -3)"

# The base comes from origin/HEAD when AUTOPILOT_BASE_BRANCH is not set.
git -C "$REPO2" remote add origin "$TMP/nowhere.git"
git -C "$REPO2" update-ref refs/remotes/origin/trunk HEAD
git -C "$REPO2" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
AUTOPILOT_CLAUDE="$TMP/bin/claude-commit" bash "$DRIVER" "$REPO2" TRK TRK-1 >/dev/null 2>&1
grep -q 'TICKET-MERGED TRK-1 (1 commit) -> trunk' "$LOG_T" || fail 'base-origin-head' "not merged into trunk:
$(cat "$LOG_T")"

# The main checkout sits on another branch: the driver must not merge the ticket there.
git -C "$REPO2" checkout --quiet -b feature
FEATURE_BEFORE="$(git -C "$REPO2" rev-parse feature)"
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
AUTOPILOT_CLAUDE="$TMP/bin/claude-commit" bash "$DRIVER" "$REPO2" TRK TRK-2 >/dev/null 2>&1
[ "$(git -C "$REPO2" rev-parse feature)" = "$FEATURE_BEFORE" ] || fail 'base-checkout' 'merged into the checked-out feature branch'
grep -q 'TICKET-MERGED TRK-2' "$LOG_T" && fail 'base-checkout' 'reported a merge into the wrong branch'
grep -q 'TICKET-CONFLICT TRK-2' "$LOG_T" || fail 'base-checkout' "no TICKET-CONFLICT for a checkout off base:
$(cat "$LOG_T")"
git -C "$REPO2" rev-parse --verify -q ticket/TRK-2 >/dev/null || fail 'base-checkout' 'ticket branch not preserved'

# CYSK-48: the next pass must preserve the branch, its commit and any local edits.
SAVED="$(git -C "$REPO2" rev-parse ticket/TRK-2)"
printf 'local edit\n' >"$REPO2.worktrees/TRK-2/local.txt"
AUTOPILOT_CLAUDE="$TMP/bin/claude-commit" bash "$DRIVER" "$REPO2" TRK TRK-2 >/dev/null 2>&1
[ "$(git -C "$REPO2" rev-parse ticket/TRK-2)" = "$SAVED" ] || fail 'retry' 'the saved commit was lost'
grep -q 'local edit' "$REPO2.worktrees/TRK-2/local.txt" 2>/dev/null || fail 'retry' 'the local edit was lost'
grep -q 'TICKET-CONFLICT TRK-2 (preserved' "$LOG_T" || fail 'retry' 'preserved work is not visible to the heartbeat'
[ "$(grep -c 'TICKET-DONE TRK-2$' "$LOG_T")" -eq 2 ] || fail 'retry' 'the heartbeat reports a skipped ticket as active'

# Signal the driver from its worker. A clean worker exit must not let it continue the queue.
for sig in TERM INT; do
  : >"$CLAUDE_CWD_LOG"
  : >"$CYI_STATE.released"
  [ "$sig" = TERM ] && status=143 || status=130
  STOP_SIGNAL="$sig" AUTOPILOT_CLAUDE="$TMP/bin/claude-stop" bash "$DRIVER" "$REPO" ABC "ABC-$status" ABC-900 >/dev/null 2>&1
  rc=$?
  [ "$rc" = "$status" ] || fail "$sig" "unexpected exit $rc"
  [ "$(wc -l <"$CLAUDE_CWD_LOG")" -eq 1 ] || fail "$sig" 'another ticket started'
  [ "$(cat "$CYI_STATE.released")" = "ABC-$status" ] || fail "$sig" 'the active lease was not released exactly once'
done

# --- 12. The sterile comment follows the project's `Ticket language:` line ----------------------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".*
printf '## CloseYourIt\n\nTicket language: it\n' >"$REPO/AGENTS.md"
AUTOPILOT_CLAUDE="$TMP/bin/claude-sterile" bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
grep -q 'Ci ho provato' "$CYI_STATE.calls" 2>/dev/null || fail 'language' "sterile comment ignores the project language: $(cat "$CYI_STATE.calls" 2>/dev/null)"
rm -f "$REPO/AGENTS.md"

# --- 9. AUTOPILOT_WORKTREES_ROOT moves the worktrees under the given folder ------------------------
rm -rf "$TMP/work"; rm -f "$CYI_STATE".* "$CLAUDE_CWD_LOG"
mkdir -p "$TMP/wt-root"
WT_ROOT="$(cd "$TMP/wt-root" && pwd -P)"
AUTOPILOT_WORKTREES_ROOT="$WT_ROOT" AUTOPILOT_CLAUDE="$TMP/bin/claude-limite" \
  bash "$DRIVER" "$REPO" ABC ABC-1 >/dev/null 2>&1
EXPECTED_WORKTREE="$WT_ROOT/ABC-1"
grep -qx "$EXPECTED_WORKTREE" "$CLAUDE_CWD_LOG" \
  || fail 'worktrees-root' "worktree not under AUTOPILOT_WORKTREES_ROOT: $(cat "$CLAUDE_CWD_LOG" 2>/dev/null)"

[ "$FAILED" -eq 0 ] || exit 1
printf 'OK: driver-halt\n'
