#!/usr/bin/env bash
# changes.sh [--cwd DIR] [--max-bytes N] — show the state of the work in the worktree.
#
# `git diff`, `git log` and the like are refused by the guardrails, like every Git command other than
# `git status` / `git rev-parse HEAD`. This is the read window: status, summary and full diff
# (staged + unstaged), truncated to --max-bytes so it does not flood the session.
set -uo pipefail

CWD="$(pwd)" MAX_BYTES="200000"
while [ $# -gt 0 ]; do
  case "$1" in
    --cwd) CWD="$2"; shift 2 ;;
    --max-bytes) MAX_BYTES="$2"; shift 2 ;;
    *) echo "changes: unknown arg: $1" >&2; exit 2 ;;
  esac
done

case "$MAX_BYTES" in
  ''|*[!0-9]*) echo "changes: --max-bytes must be a positive integer" >&2; exit 2 ;;
esac

git -C "$CWD" rev-parse --show-toplevel >/dev/null 2>&1 || { echo "changes: not a Git worktree: \"$CWD\"" >&2; exit 2; }

printf '### branch\n'
git -C "$CWD" rev-parse --abbrev-ref HEAD
printf '\n### status\n'
git -C "$CWD" status --porcelain=v1
printf '\n### diffstat (HEAD vs worktree)\n'
git -C "$CWD" --no-pager diff HEAD --stat
printf '\n### diff (HEAD vs worktree)\n'
DIFF="$(git -C "$CWD" --no-pager diff HEAD)"
printf '%s' "$DIFF" | head -c "$MAX_BYTES"
if [ "${#DIFF}" -gt "$MAX_BYTES" ]; then
  printf '\n\n[diff troncato a %s byte su %s: leggi i file interessati per il resto]\n' "$MAX_BYTES" "${#DIFF}"
fi
