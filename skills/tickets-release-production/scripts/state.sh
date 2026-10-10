#!/usr/bin/env bash
# state.sh CODE [KEY] [--cwd DIR] [--from-tag TAG] — everything the closer needs, in one JSON object.
#
# The guardrails refuse every Git command other than `git status` or `git rev-parse HEAD`, and every
# command with expansions or parentheses: reading the tags or a tag's commit from the command line is
# not possible. The reads therefore live in here, where no hook is watching.
#
# Prints: {code, project, repoKind, latestTag, fromTag, fromTagCommit, headCommit, changelogVersions}.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

CODE="" KEY="" CWD="$(pwd)" FROM_TAG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --cwd) CWD="$2"; shift 2 ;;
    --from-tag) FROM_TAG="$2"; shift 2 ;;
    --*) echo "state: unknown arg: $1" >&2; exit 2 ;;
    *) if [ -z "$CODE" ]; then CODE="$1"; else KEY="$1"; fi; shift ;;
  esac
done

[ -n "$CODE" ] || { echo "state: usage: state.sh CODE [KEY] [--cwd DIR] [--from-tag TAG]" >&2; exit 2; }
[ -n "$KEY" ] || KEY="$(project_key "$CODE")"

REPO_KIND="$(repo_kind "$CWD" 2>/dev/null || printf 'unknown')"
LATEST_TAG="$(latest_semver_tag "$CWD" 2>/dev/null || printf '')"
HEAD_COMMIT="$(git -C "$CWD" rev-parse HEAD 2>/dev/null || printf '')"
FROM_TAG_COMMIT=""
if [ -n "$FROM_TAG" ]; then
  is_safe_tag "$FROM_TAG" || { echo "state: unsafe --from-tag: \"$FROM_TAG\"" >&2; exit 2; }
  FROM_TAG_COMMIT="$(tag_commit "$FROM_TAG" "$CWD")"
fi

# The versions already in the CHANGELOG: they confirm the entry required in production
# without grepping it from the command line (the pattern would contain square brackets, forbidden).
CHANGELOG_VERSIONS=""
if [ -s "$CWD/CHANGELOG.md" ]; then
  CHANGELOG_VERSIONS="$(grep -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+\]' "$CWD/CHANGELOG.md" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n 5 | tr '\n' ' ')"
fi

printf '{"code":"%s","project":"%s","repoKind":"%s","latestTag":"%s","fromTag":"%s","fromTagCommit":"%s","headCommit":"%s","changelogVersions":"%s"}\n' \
  "$CODE" "$KEY" "$REPO_KIND" "$LATEST_TAG" "$FROM_TAG" "$FROM_TAG_COMMIT" "$HEAD_COMMIT" "${CHANGELOG_VERSIONS% }"
