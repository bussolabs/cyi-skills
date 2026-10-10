#!/usr/bin/env bash
# state.sh CODE [KEY] [--cwd DIR] — everything the closer needs to decide, in one JSON object.
#
# The guardrails refuse every Git command other than `git status` or `git rev-parse HEAD`, and every
# command with expansions or parentheses: reading the tags, the branch or the PR outcome from the command
# line is not possible. The reads therefore live in here, where no hook is watching.
#
# Prints: {code, project, branch, stagingChannel, latestTag, prApproved, prGate, changelogVersions}. Exit 2 on bad input.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

CODE="" KEY="" CWD="$(pwd)"
while [ $# -gt 0 ]; do
  case "$1" in
    --cwd) CWD="$2"; shift 2 ;;
    --*) echo "state: unknown arg: $1" >&2; exit 2 ;;
    *) if [ -z "$CODE" ]; then CODE="$1"; else KEY="$1"; fi; shift ;;
  esac
done

[ -n "$CODE" ] || { echo "state: usage: state.sh CODE [KEY] [--cwd DIR]" >&2; exit 2; }
[ -n "$KEY" ] || KEY="$(project_key "$CODE")"

BRANCH="ticket/$CODE"
# CYSK-4 — not «what type of repository is this» but «where does a prerelease tag go, here»: deploy, beta or none.
STAGING_CHANNEL="$(staging_channel "$CWD" 2>/dev/null || printf 'unknown')"
LATEST_TAG="$(latest_semver_tag "$CWD" 2>/dev/null || printf '')"
# CYSK-1 — `prApproved` says whether to go ahead, `prGate` says why. Both are needed:
# «releasable» is true both when the checks are green and when they do not exist, and whoever reads
# the report must be able to tell the two apart. The name `prApproved` stays: changing it would break
# its readers, and the shortcut that made it lie is already gone inside the gate.
PR_GATE="$(pr_gate "$BRANCH" "$CWD" 2>/dev/null || printf 'unknown')"
case "$PR_GATE" in green|unverified|merged) PR_RELEASABLE="true" ;; *) PR_RELEASABLE="false" ;; esac

# The versions already in the CHANGELOG: they are used to choose the next one without grepping it
# from the command line (the pattern would contain square brackets, forbidden).
CHANGELOG_VERSIONS=""
if [ -s "$CWD/CHANGELOG.md" ]; then
  CHANGELOG_VERSIONS="$(grep -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+\]' "$CWD/CHANGELOG.md" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n 5 | tr '\n' ' ')"
fi

# CYSK-4 — `stagingChannel` replaces `repoKind`: the useful question is not what type of repository it is,
# but where a prerelease tag goes HERE. The old name disappears on purpose: whoever read it concluded
# «artifact = beta channel», which was true for one repository out of seven.
printf '{"code":"%s","project":"%s","branch":"%s","stagingChannel":"%s","latestTag":"%s","prApproved":%s,"prGate":"%s","changelogVersions":"%s"}\n' \
  "$CODE" "$KEY" "$BRANCH" "$STAGING_CHANNEL" "$LATEST_TAG" "$PR_RELEASABLE" "$PR_GATE" "${CHANGELOG_VERSIONS% }"
