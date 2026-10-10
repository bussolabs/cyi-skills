#!/usr/bin/env bash
# lib.sh — deterministic cyi + delivery guards for the cyi:tickets-implement skill. Source it: `. lib.sh`
#
# Requires: cyi + gh authenticated, git. The push/PR/comment are side-effecting (delivery); the guards
# below refuse anything outside the safe envelope BEFORE acting. Never reads token or credential files.
# The ticket STATUS is not among them: the server writes it when it registers the delivery (CYSK-2).
set -uo pipefail

cyi_bin() { command -v cyi 2>/dev/null || echo "${HOME}/.local/bin/cyi"; }

# project_key CODE — prefix before the first dash (CYRA-132 -> CYRA).
project_key() { printf '%s' "${1%%-*}"; }

# ticket_json CODE KEY — full ticket JSON.
ticket_json() { "$(cyi_bin)" tickets show "$1" -p "$2" --json; }

# is_safe_segment S — reject empty, . .. path separators and hostile keys; allow [A-Za-z0-9._-] only.
is_safe_segment() {
  local s="$1"
  case "$s" in
    ""|"."|".."|__proto__|prototype|constructor) return 1 ;;
    */*|*'\'*) return 1 ;;
  esac
  [[ "$s" =~ ^[A-Za-z0-9._-]+$ ]]
}

# is_deliverable_branch BRANCH — only `ticket/<safe-segment>` is pushable (guard-branch-push).
is_deliverable_branch() {
  case "$1" in
    ticket/*) is_safe_segment "${1#ticket/}" ;;
    *) return 1 ;;
  esac
}

