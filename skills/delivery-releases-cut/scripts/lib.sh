#!/usr/bin/env bash
# lib.sh — deterministic helpers for release.sh. Source it: `. lib.sh`
#
# Never reads tokens or credential files.

# origin_reconcile <REPO_ABS> <ORG/REPO> <BRANCH> [--check] — fetches origin/<branch> and, when it is
# ahead, merges it into the local branch (concurrent pushes such as Dependabot would otherwise make
# the release push non-fast-forward). Sets ORIGIN_AHEAD to the number of commits origin has more.
# With --check nothing is written: a read-only `merge-tree` only tells whether the merge would
# succeed (no MERGE_HEAD, no working tree change). A conflicting merge is aborted.
# Returns 0 = up to date, merged, or (with --check) mergeable; 1 = conflict, do not commit on top;
# 3 = (with --check) this git cannot test the merge without doing it.
origin_reconcile(){
  local repo="$1" slug="$2" branch="$3" mode="${4:-}"
  : "$slug"
  ORIGIN_AHEAD=0
  git -C "$repo" fetch origin "$branch" 2>/dev/null || return 0
  ORIGIN_AHEAD="$(git -C "$repo" rev-list --count "$branch..FETCH_HEAD" 2>/dev/null || echo 0)"
  [ "${ORIGIN_AHEAD:-0}" -gt 0 ] || return 0
  if [ "$mode" = "--check" ]; then
    git -C "$repo" merge-tree --write-tree "$branch" FETCH_HEAD >/dev/null 2>&1
    case $? in
      0) return 0 ;;
      1) return 1 ;;
      *) return 3 ;;
    esac
  fi
  if ! git -C "$repo" merge --no-edit FETCH_HEAD >/dev/null 2>&1; then
    git -C "$repo" merge --abort >/dev/null 2>&1
    return 1
  fi
  return 0
}
