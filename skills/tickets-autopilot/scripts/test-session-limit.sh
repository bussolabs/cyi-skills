#!/usr/bin/env bash
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
. "$SCRIPT_DIR/lib.sh"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
LOG="$TMP/session.log"
FAILED=0

assert_limit(){ # <etichetta> <ora attesa> <contenuto del log>
  printf '%s\n' "$3" >"$LOG"
  local out rc
  out="$(session_limit_reset "$LOG" 1)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    printf 'FAIL (%s): limite non riconosciuto in "%s"\n' "$1" "$3" >&2; FAILED=1; return
  fi
  if [ "$out" != "$2" ]; then
    printf 'FAIL (%s): attesa ora "%s", ottenuta "%s"\n' "$1" "$2" "$out" >&2; FAILED=1
  fi
}

assert_no_limit(){ # <etichetta> <contenuto del log> [exit code, default 1]
  printf '%s\n' "$2" >"$LOG"
  if session_limit_reset "$LOG" "${3:-1}" >/dev/null; then
    printf 'FAIL (%s): falso limite su "%s"\n' "$1" "$2" >&2; FAILED=1
  fi
}

assert_limit 'sessione'      '03:00'      "You've hit your session limit · resets 03:00"
assert_limit 'uso'           '3am (UTC)'  "Claude usage limit reached. Your limit will reset at 3am (UTC)"
assert_limit 'cinque ore'    '3am'        "5-hour limit reached ∙ resets 3am"
assert_limit 'settimanale'   'Aug 19 at 10pm (Europe/Rome)' "You've hit your weekly limit · resets Aug 19 at 10pm (Europe/Rome)"
assert_limit 'senza orario'  '?'          "You've hit your session limit"

# Un fallimento vero non deve essere scambiato per credito finito: il driver si fermerebbe con la
# coda ancora piena e nessun motivo per farlo.
assert_no_limit 'errore normale' "Error: spec/models/user_spec.rb failed with 3 examples"
assert_no_limit 'log vuoto'      ""
assert_no_limit 'parola limite'  "the rate is within the configured limit of 100 req/s"
# "limit reached" da solo fermava la coda per qualunque limite: un rate limit di un servizio terzo,
# una quota di upload, un messaggio del progetto. Serve la formula del credito, non la parola.
assert_no_limit 'limite altrui'  "Acme API: monthly limit reached for this account"
assert_no_limit 'limite di test' "RSpec: retry limit reached after 3 attempts"
# Only the CLI's own signal counts: a clean exit is never a limit, and a limit phrase quoted inside
# the model's answer is not the CLI's error line.
assert_no_limit 'clean exit' "You've hit your weekly limit · resets Aug 19 at 10pm" 0
assert_no_limit 'quoted in an answer' "The banner now reads: You've hit your usage limit · resets 3am"
assert_no_limit 'limit line not last' "You've hit your session limit · resets 03:00
Then I fixed the tests
and wrote the summary
of the work
across several
lines of text"

# Le altre variabili nuove di lib.sh devono avere un default utilizzabile.
[ -n "${AUTOPILOT_MODEL:-}" ]       || { printf 'FAIL: AUTOPILOT_MODEL senza default\n' >&2; FAILED=1; }
[ -n "${AUTOPILOT_BASE_BRANCH:-}" ] || { printf 'FAIL: AUTOPILOT_BASE_BRANCH senza default\n' >&2; FAILED=1; }
[ -n "${AUTOPILOT_STERILE_MAX:-}" ] || { printf 'FAIL: AUTOPILOT_STERILE_MAX senza default\n' >&2; FAILED=1; }

# ST_OPEN serve quanto gli altri: senza, un ticket finito a vuoto resta "In Progress" con nessuno che
# ci lavora, e il driver non ha come rimetterlo a posto.
# base_branch: an explicit AUTOPILOT_BASE_BRANCH wins; otherwise origin/HEAD; otherwise main.
BB_REPO="$TMP/bb"
git init --quiet -b trunk "$BB_REPO"
git -C "$BB_REPO" -c user.email=t@example.com -c user.name=T commit --quiet --allow-empty -m first
git -C "$BB_REPO" remote add origin "$TMP/nowhere.git"
git -C "$BB_REPO" update-ref refs/remotes/origin/trunk HEAD
git -C "$BB_REPO" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
[ "$(env -u AUTOPILOT_BASE_BRANCH bash -c '. "$0/lib.sh"; base_branch "$1"' "$SCRIPT_DIR" "$BB_REPO")" = trunk ] \
  || { printf 'FAIL: base_branch ignores origin/HEAD\n' >&2; FAILED=1; }
[ "$(AUTOPILOT_BASE_BRANCH=release bash -c '. "$0/lib.sh"; base_branch "$1"' "$SCRIPT_DIR" "$BB_REPO")" = release ] \
  || { printf 'FAIL: base_branch ignores AUTOPILOT_BASE_BRANCH\n' >&2; FAILED=1; }
[ "$(env -u AUTOPILOT_BASE_BRANCH bash -c '. "$0/lib.sh"; base_branch "$1"' "$SCRIPT_DIR" "$TMP")" = main ] \
  || { printf 'FAIL: base_branch without origin/HEAD is not main\n' >&2; FAILED=1; }

# claude_bin: AUTOPILOT_CLAUDE first, then PATH, and a failure (not a made-up name) when missing.
mkdir -p "$TMP/cbin"; printf '#!/bin/sh\n' >"$TMP/cbin/claude"; chmod +x "$TMP/cbin/claude"
[ "$(PATH="$TMP/cbin:/usr/bin:/bin" env -u AUTOPILOT_CLAUDE bash -c '. "$0/lib.sh"; claude_bin' "$SCRIPT_DIR")" = "$TMP/cbin/claude" ] \
  || { printf 'FAIL: claude_bin does not resolve from PATH\n' >&2; FAILED=1; }
PATH="/usr/bin:/bin" env -u AUTOPILOT_CLAUDE bash -c '. "$0/lib.sh"; claude_bin' "$SCRIPT_DIR" >/dev/null 2>&1 \
  && { printf 'FAIL: claude_bin succeeds without a claude binary\n' >&2; FAILED=1; }
AUTOPILOT_CLAUDE="$TMP/cbin/missing" PATH="$TMP/cbin:/usr/bin:/bin" bash -c '. "$0/lib.sh"; claude_bin' "$SCRIPT_DIR" >/dev/null 2>&1 \
  && { printf 'FAIL: a broken AUTOPILOT_CLAUDE silently falls back to PATH\n' >&2; FAILED=1; }

resolve_status_ids || { printf 'FAIL: resolve_status_ids non risolve\n' >&2; FAILED=1; }
[ -n "${ST_OPEN:-}" ] || { printf 'FAIL: ST_OPEN non esportato\n' >&2; FAILED=1; }

[ "$FAILED" -eq 0 ] || exit 1
printf 'OK: session-limit\n'
