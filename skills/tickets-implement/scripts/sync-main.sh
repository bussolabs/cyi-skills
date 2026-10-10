#!/usr/bin/env bash
# sync-main.sh [--cwd DIR] — merge freshly fetched origin/main INTO the current ticket/<code> branch.
#
# The guardrails refuse `git fetch` and `git merge` to the model. Without this script a branch that fell
# behind main can only be "synced" by copying main's files by hand, and that loses Git's ancestry: the
# release then sees the same CHANGELOG lines written twice and stops (LAB-154). Merging only ever goes
# INTO the ticket branch; conflicts are never resolved here — the merge is aborted and reported.
#
# Prints one JSON object on stdout.
# Exit: 0 merged or already up to date · 3 conflict (merge aborted, branch untouched) · 2 invalid input
# · 1 command failed.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

CWD="$(pwd)"
while [ $# -gt 0 ]; do
  case "$1" in
    --cwd) CWD="$2"; shift 2 ;;
    *) echo "sync-main: unknown arg: $1" >&2; exit 2 ;;
  esac
done

die() { echo "sync-main: $2" >&2; exit "$1"; }

BRANCH="$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null)" || die 2 "not a Git worktree: \"$CWD\""
is_deliverable_branch "$BRANCH" || die 2 "sync allowed only on ticket/<code>, current branch is \"$BRANCH\""

# Uncommitted work would be mixed into the merge commit or lost on abort: commit it first (commit.sh).
if ! git -C "$CWD" diff --quiet || ! git -C "$CWD" diff --cached --quiet; then
  die 2 "uncommitted changes in \"$CWD\": commit them with commit.sh before syncing"
fi

git -C "$CWD" fetch --quiet origin main || die 1 "git fetch origin main failed"

if git -C "$CWD" merge-base --is-ancestor origin/main HEAD; then
  printf '{"merged":false,"branch":"%s","sha":"%s"}\n' "$BRANCH" "$(git -C "$CWD" rev-parse HEAD)"
  exit 0
fi

# CYAU-255 — the one conflict resolved here: CHANGELOG.md alone, where both sides only ADDED lines (no
# ancestor line in any hunk). The ticket's unreleased entry goes first, main's new version section after.
fold_changelog_additions() {
  [ "$(git -C "$CWD" diff --name-only --diff-filter=U)" = "CHANGELOG.md" ] || return 1
  local dir; dir="$(mktemp -d)" || return 1
  git -C "$CWD" show :1:CHANGELOG.md > "$dir/base" 2>/dev/null \
    && git -C "$CWD" show :2:CHANGELOG.md > "$dir/ours" \
    && git -C "$CWD" show :3:CHANGELOG.md > "$dir/theirs" || { rm -rf "$dir"; return 1; }
  git merge-file -p --diff3 "$dir/ours" "$dir/base" "$dir/theirs" > "$dir/diff3"
  awk '
    /^<<<<<<< /  { side = "o"; ours = ""; theirs = ""; next }
    /^\|\|\|\|\|\|\| / { side = "a"; next }
    /^=======$/  { side = "t"; next }
    /^>>>>>>> /  {
      printf "%s", ours
      if (ours != "" && ours !~ /\n\n$/ && theirs ~ /^## /) print ""
      printf "%s", theirs; side = ""; next }
    side == "a" { bad = 1 }
    side == "o" { ours = ours $0 "\n"; next }
    side == "t" { theirs = theirs $0 "\n"; next }
    { print }
    END { exit bad }' "$dir/diff3" > "$dir/merged" || { rm -rf "$dir"; return 1; }
  cp "$dir/merged" "$CWD/CHANGELOG.md" && rm -rf "$dir"
  git -C "$CWD" add CHANGELOG.md && git -C "$CWD" commit --no-edit --quiet >/dev/null 2>&1
}

if ! git -C "$CWD" merge --no-edit --quiet origin/main >/dev/null 2>&1; then
  if fold_changelog_additions; then
    printf '{"merged":true,"branch":"%s","sha":"%s","changelog":"both-added"}\n' "$BRANCH" "$(git -C "$CWD" rev-parse HEAD)"
    exit 0
  fi
  CONFLICTS="$(git -C "$CWD" diff --name-only --diff-filter=U | jq -R . | jq -sc .)"
  git -C "$CWD" merge --abort >/dev/null 2>&1 || die 1 "merge failed and could not be aborted"
  printf '{"merged":false,"branch":"%s","conflicts":%s}\n' "$BRANCH" "${CONFLICTS:-[]}"
  exit 3
fi

printf '{"merged":true,"branch":"%s","sha":"%s"}\n' "$BRANCH" "$(git -C "$CWD" rev-parse HEAD)"
