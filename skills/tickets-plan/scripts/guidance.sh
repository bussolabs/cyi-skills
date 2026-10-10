#!/usr/bin/env bash
# guidance.sh [DIR] — print CLAUDE.md/AGENTS.md from the git root down to DIR (default: cwd).
#
# Entrypoint for `local_guidance`: the skill can no longer source lib.sh (sourcing needs an
# expansion, which guardrails reject), so the shared implementation is reached through here.
set -uo pipefail
. "$(dirname "$0")/lib.sh"

local_guidance "${1:-$(pwd)}"
