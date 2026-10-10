#!/usr/bin/env bash
# lib.sh — read-only release helpers for the cyi:tickets-release-production skill. Source it: `. lib.sh`
#
# The tag push happens IN HERE, not on the model's command line: the guardrails allow the model
# only `git push origin ticket/…`. Never force-push, never a local deploy: tags only.
# Every function here is read-only/pure; the mutating actions live in release.sh behind --execute.
set -uo pipefail

cyi_bin() { command -v cyi 2>/dev/null || echo "${HOME}/.local/bin/cyi"; }

# project_key CODE — prefix before the first dash (ABC-12 -> ABC).
project_key() { printf '%s' "${1%%-*}"; }

# ticket_json CODE KEY — full ticket JSON.
ticket_json() { "$(cyi_bin)" tickets show "$1" -p "$2" --json; }

# repo_kind [CWD] — 'deploy' if config/deploy.yml exists (the project deploys from CI on a tag), else
# 'artifact' (the tag publishes a package or a channel).
repo_kind() {
  local cwd="${1:-$(pwd)}"
  if [ -f "$cwd/config/deploy.yml" ]; then echo deploy; else echo artifact; fi
}

# latest_semver_tag [CWD] — the highest v* tag, or empty.
latest_semver_tag() {
  local cwd="${1:-$(pwd)}"
  git -C "$cwd" tag --list 'v*' --sort=-v:refname 2>/dev/null | head -1
}

# is_stable_tag TAG — vX.Y.Z with no dash (→ production / stable channel).
is_stable_tag() {
  case "$1" in *-*) return 1 ;; esac
  case "$1" in v[0-9]*.[0-9]*.[0-9]*) return 0 ;; *) return 1 ;; esac
}

# is_safe_tag TAG — a tag safe to put in argv/refs.
is_safe_tag() {
  local t="$1"
  case "$t" in *..*) return 1 ;; esac
  [[ "$t" =~ ^v[0-9A-Za-z][0-9A-Za-z.+-]*$ ]]
}

# changelog_has_version REF VERSION [CWD] — true if the CHANGELOG *at the commit being tagged* has
# `## [VERSION]` (VERSION = tag without leading v). Required when the project's CI checks the changelog:
# that job runs on that commit, not on whatever happens to sit in a working tree.
#
# It used to read a FILE from the worktree, which is the wrong thing to look at: the closer works from
# the ticket worktree, still on `ticket/<CODE>`, whose CHANGELOG predates the release. The check could
# therefore fail on a release that CI would accept, or pass on one CI would reject — in both directions
# it was answering a different question from the one that matters.
# NO PIPE into `grep -q` here. `grep -q` exits as soon as it finds the line and closes the pipe; `git show`
# then dies of SIGPIPE (141) and the `set -o pipefail` at the top of this file propagates it as the
# pipeline's result. The gate therefore failed EXACTLY when the entry was there: the good case was the only
# one producing an error, and the longer the CHANGELOG, the more certain it was to happen. The verdict now
# comes from a here-string, which has no pipe at all.
#
# The form searched is EXACTLY the CI's: a literal `## [X.Y.Z]`, with a single space.
# The old `^##[[:space:]]*\[` also accepted `##   [1.4.0]`, which the CI (`grep -Fq "## [$v]"`)
# does not accept: the gate said yes to a release that then stopped at the automatic check, with the tag
# already pushed — exactly the case where the system declares «released» and nothing reaches
# production. The extra start-of-line anchor here makes the gate STRICTER than the CI, never
# looser: at worst it stops earlier, which is the right direction to be wrong in.
changelog_has_version() {
  local ref="$1" version="$2" cwd="${3:-$(pwd)}" body
  body="$(git -C "$cwd" show "$ref:CHANGELOG.md" 2>/dev/null)" || return 1
  grep -qF -- "## [$version]" <<<"$(grep -E '^## \[' <<<"$body")"
}

# changelog_present REF [CWD] — true if the commit about to be tagged CARRIES a CHANGELOG.md.
#
# The gate used to switch on the repository TYPE (deploys or not), which is the wrong thing to
# look at, and it was wrong in both directions. A deployed service without a CHANGELOG
# could NEVER reach production, for an entry nobody ever asked of it. A repository that does have a
# CHANGELOG but was not of that type got no question, tag pushed — and a tag cannot be taken back —
# then the CI read the CHANGELOG, the entry was missing, and nothing reached production while the
# work had already said «released».
#
# Now the question is about a fact observable in the commit itself, read from the object database: the
# ticket worktree is still on `ticket/<CODE>` and says nothing about what is about to be tagged.
changelog_present() {
  local ref="$1" cwd="${2:-$(pwd)}"
  git -C "$cwd" cat-file -e "$ref:CHANGELOG.md" 2>/dev/null
}

# tag_commit TAG [CWD] — the commit an existing tag points to (empty if the tag is absent).
tag_commit() {
  local tag="$1" cwd="${2:-$(pwd)}"
  git -C "$cwd" rev-list -n1 "$tag" 2>/dev/null
}

# manifest_present REF [CWD] — true if the commit about to be tagged CARRIES `.claude-plugin/plugin.json`.
#
# A repository that distributes a plugin declares its version twice: in the CHANGELOG,
# written by humans, and in the manifest, read by the machine that installs it. The tag compared
# only one of them. As for the CHANGELOG, the question is about the commit, not the repository type: a
# repository without a manifest must answer nothing, and one that has it must answer about the
# content the tag will actually mark.
manifest_present() {
  local ref="$1" cwd="${2:-$(pwd)}"
  git -C "$cwd" cat-file -e "$ref:.claude-plugin/plugin.json" 2>/dev/null
}

# manifest_version_fallback BODY — the top-level version read without `jq`, when `jq` is missing.
#
# A fallback, not a parser: it reads a HAND-WRITTEN, formatted manifest, the only form in which this
# file really exists. Outside that form — minified JSON on a single line — it does not guess: it
# prints nothing, and the caller stops. Better to stop a sound release than to publish one with the
# wrong version, which is the defect all this comes from.
#
# Brace depth is counted because `"version"` can also appear inside a nested object: only the
# top-level one is accepted, the same one `jq -r .version` would return.
# No pipe into `head`: `head` closes as soon as it has its line, the writer dies of SIGPIPE and the
# `set -o pipefail` at the top of the file propagates it — the defect the CHANGELOG gate already
# paid for, where the good case was the only one to fail.
manifest_version_fallback() {
  local body="$1" line opens closes depth=0
  while IFS= read -r line; do
    if [ "$depth" -eq 1 ] && [[ "$line" =~ ^[[:space:]]*\"version\"[[:space:]]*:[[:space:]]*\"([^\"]*)\"[[:space:]]*,?[[:space:]]*$ ]]; then
      printf '%s' "${BASH_REMATCH[1]}"
      return 0
    fi
    opens="${line//[!\{]/}"; closes="${line//[!\}]/}"
    depth=$(( depth + ${#opens} - ${#closes} ))
  done <<<"$body"
  return 1
}

# manifest_version REF [CWD] — the version the manifest declares at the commit (exit 1 if there is none).
#
# `jq` first, because it is the same command the publishing workflow reads that field with: two
# different readings of the same file would give two different verdicts, and the gate would stop saying
# anything about the release. If `jq` is there, its answer is final: a manifest it cannot read
# is a manifest that is not published, not a reason to retry with less.
manifest_version() {
  local ref="$1" cwd="${2:-$(pwd)}" body version
  body="$(git -C "$cwd" show "$ref:.claude-plugin/plugin.json" 2>/dev/null)" || return 1
  if command -v jq >/dev/null 2>&1; then
    version="$(jq -r '.version // empty' <<<"$body" 2>/dev/null)" || return 1
    [ -n "$version" ] || return 1
    printf '%s' "$version"
    return 0
  fi
  manifest_version_fallback "$body"
}

# manifest_matches REF VERSION [CWD] — true if the manifest at the commit declares EXACTLY VERSION
# (VERSION = tag without the leading v). Whole equality: `1.4.10` does not satisfy a request for
# `1.4.1`, and it is the same comparison the publishing workflow makes later, on the tag.
manifest_matches() {
  local ref="$1" version="$2" cwd="${3:-$(pwd)}" declared
  declared="$(manifest_version "$ref" "$cwd")" || return 1
  [ "$declared" = "$version" ]
}
