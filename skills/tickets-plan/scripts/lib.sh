#!/usr/bin/env bash
# lib.sh — deterministic cyi + guidance helpers for the plan skill. Source it: `. lib.sh`
#
# Requires: cyi authenticated. Read-only (the plan is emitted, not written to the ticket here).
# Never reads token or credential files.
set -uo pipefail

# cyi_bin — resolve the cyi binary path.
cyi_bin() { command -v cyi 2>/dev/null || echo "${HOME}/.local/bin/cyi"; }

# project_key CODE — the project key is the prefix before the first dash (CYRA-132 -> CYRA).
project_key() { printf '%s' "${1%%-*}"; }

# ticket_json CODE KEY — full ticket as JSON (title/description/technical_analysis/scenarios/conditions/...).
ticket_json() { "$(cyi_bin)" tickets show "$1" -p "$2" --json; }

# kb_search QUERY KEY — search project Knowledge as JSON (scoped, read-only). QUERY is one argument.
kb_search() { "$(cyi_bin)" kb search "$1" -p "$2" --json; }

# local_guidance [DIR] — print CLAUDE.md/AGENTS.md from the git root down to DIR (default: cwd),
# general first, specific last, best-effort. Portable guidance for Codex too (Claude also
# auto-discovers CLAUDE.md).
local_guidance() {
  local start root cur parent d f
  local files=(CLAUDE.md AGENTS.md)
  start="${1:-$(pwd)}"
  root="$(git -C "$start" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$start")"
  local dirs=() cur="$start"
  while :; do
    dirs=("$cur" "${dirs[@]}")
    [ "$cur" = "$root" ] && break
    parent="$(dirname "$cur")"
    [ "$parent" = "$cur" ] && break
    cur="$parent"
  done
  for d in "${dirs[@]}"; do
    for f in "${files[@]}"; do
      if [ -s "$d/$f" ]; then
        printf '### %s\n\n' "$d/$f"
        cat "$d/$f"
        printf '\n'
      fi
    done
  done
}
