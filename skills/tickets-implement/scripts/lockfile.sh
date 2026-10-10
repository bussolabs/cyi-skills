#!/usr/bin/env bash
# lockfile.sh --cwd DIR — regenerate pnpm-lock.yaml after a dependency change, without running repository code.
#
# The guardrails refuse `pnpm` in a session: it can run package scripts and .pnpmfile.cjs hooks, which
# would escape the command checks. A dependency bump then could not update its lockfile and the work
# blocked. This trusted script runs one form only: resolve versions from the registry and write the
# lockfile, with scripts and pnpmfile hooks off and the store in the temporary directory.
#
# Prints one JSON object on stdout. Exit: 0 lockfile written · 2 invalid input · 1 pnpm failed.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

CWD="$(pwd)"
while [ $# -gt 0 ]; do
  case "$1" in
    --cwd) CWD="$2"; shift 2 ;;
    *) echo "lockfile: unknown arg: $1" >&2; exit 2 ;;
  esac
done

die() { echo "lockfile: $2" >&2; exit "$1"; }

BRANCH="$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null)" || die 2 "not a Git worktree: \"$CWD\""
is_deliverable_branch "$BRANCH" || die 2 "lockfile refresh allowed only on ticket/<code>, current branch is \"$BRANCH\""
[ -f "$CWD/pnpm-lock.yaml" ] || die 2 "no pnpm-lock.yaml in \"$CWD\": only pnpm projects are supported"

BEFORE="$(cksum < "$CWD/pnpm-lock.yaml")"
SCRATCH="${TMPDIR:-/tmp}/closeyourit-pnpm"
mkdir -p "$SCRATCH" || die 1 "cannot create $SCRATCH"
( cd "$CWD" && npm_config_cache="$SCRATCH/cache" pnpm install --lockfile-only --ignore-scripts --ignore-pnpmfile \
    --config.store-dir="$SCRATCH/store" >&2 ) || die 1 "pnpm install --lockfile-only failed"
AFTER="$(cksum < "$CWD/pnpm-lock.yaml")"

if [ "$BEFORE" = "$AFTER" ]; then CHANGED=false; else CHANGED=true; fi
printf '{"refreshed":true,"changed":%s}\n' "$CHANGED"
