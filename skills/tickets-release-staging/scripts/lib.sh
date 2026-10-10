#!/usr/bin/env bash
# lib.sh — read-only release helpers for the cyi:tickets-release-staging skill. Source it: `. lib.sh`
#
# The push of main and of the tag happens IN HERE, not on the model's command line: the guardrails
# allow the model only `git push origin ticket/…`. Never force-push, never a local deploy: tags only.
# Every function here is read-only/pure; the mutating actions live in release.sh behind --execute.
set -uo pipefail

cyi_bin() { command -v cyi 2>/dev/null || echo "${HOME}/.local/bin/cyi"; }

# project_key CODE — prefix before the first dash (ABC-12 -> ABC).
project_key() { printf '%s' "${1%%-*}"; }

# ticket_json CODE KEY — full ticket JSON.
ticket_json() { "$(cyi_bin)" tickets show "$1" -p "$2" --json; }

# pr_gate BRANCH [CWD] — prints green | red | unverified | unknown. Never an invented verdict.
#
# The HUMAN stop is not here: the server dispatches closer_staging only when a person has already
# approved the work inside CloseYourIt (autopilot_approved_at). Requiring it again as
# `reviewDecision == APPROVED` was both redundant and UNSATISFIABLE: the CloseYourIt agent host opens the
# proposals with the operator's account, and GitHub forbids approving your own — no account
# could set it, and every release died with «not approved by a human» however many times the human
# approved. That lesson stands: the human stop is upstream, not here.
#
# But the opposite shortcut was worse, and it is the one removed now: `APPROVED` returned
# «green» WITHOUT looking at the checks. Approving means «I want this work», not «the checks
# passed»: they are two different things, and with the shortcut broken code went to staging anyway
# because someone had clicked approve.
#
# Four outcomes, each a different fact:
#   green       at least one check STARTED and SUCCEEDED, none red or running, mergeable.
#   red         a check went wrong, or is still running, or the proposal is not mergeable.
#   unverified  this repository has no automatic checks: release, but do NOT
#               call it green. Blocking would stop whole projects.
#   unknown     it was not possible to look (GitHub silent, erroring, or checks expected and missing).
#               It is not red: it is the absence of an answer, and it asks for a retry, not a person.
#
# The worst defect was the third case before: the FAILED checks were counted and zero meant
# green. But zero is also the number of checks when none started, and when that project has
# no checks at all. «Nobody looked» became «everybody looked and it is
# fine»: a green light wired to a disconnected cable. That is why green now demands at least one
# REAL success, not the absence of failures.
pr_gate() {
  local branch="$1" cwd="${2:-$(pwd)}" json mergeable failed succeeded
  json="$( ( cd "$cwd" && gh pr view "$branch" --json state,mergeable,statusCheckRollup 2>/dev/null ) )"
  # gh silent or erroring: we did not look. Before, this became a «no», and sound work
  # ended up in the list of things waiting for a decision that did not exist.
  if [ -z "$json" ] || ! printf '%s' "$json" | jq -e . >/dev/null 2>&1; then
    printf 'unknown\n'; return 0
  fi

  # An ALREADY MERGED proposal has `mergeable: UNKNOWN` forever: GitHub does not recompute
  # what is no longer there to merge. On a retry of a release already done the gate answered «I don't
  # know» about a gate already passed, and the phase stopped. Merged is merged: it is its own outcome.
  # A proposal closed WITHOUT being merged is not released, instead: it is a no.
  local state
  state="$(printf '%s' "$json" | jq -r '.state // ""')"
  case "$state" in
    MERGED) printf 'merged\n'; return 0 ;;
    CLOSED) printf 'red\n'; return 0 ;;
  esac

  # GitHub's UNKNOWN is «still computing», not «cannot be merged»: treating it as red rejects
  # sound work just because it was looked at too early.
  mergeable="$(printf '%s' "$json" | jq -r '.mergeable // ""')"
  case "$mergeable" in
    MERGEABLE) : ;;
    UNKNOWN|"") printf 'unknown\n'; return 0 ;;
    *) printf 'red\n'; return 0 ;;
  esac

  failed="$(printf '%s' "$json" | jq '[.statusCheckRollup // [] | .[]
    | select((.conclusion // "") != "SUCCESS" and (.conclusion // "") != "NEUTRAL" and (.conclusion // "") != "SKIPPED"
             and (.state // "") != "SUCCESS")] | length')"
  [ "$failed" = "0" ] || { printf 'red\n'; return 0; }

  succeeded="$(printf '%s' "$json" | jq '[.statusCheckRollup // [] | .[]
    | select((.conclusion // "") == "SUCCESS" or (.state // "") == "SUCCESS")] | length')"
  [ "$succeeded" = "0" ] || { printf 'green\n'; return 0; }

  # No successful check. Two opposite cases, told apart by the repository itself: if it has a workflow
  # running on proposals, those checks HAD to be there and are not — we do not know. If it does
  # not, it is a project without automatic checks, and that is a fact, not a doubt.
  if repo_has_pr_workflow "$cwd"; then printf 'unknown\n'; else printf 'unverified\n'; fi
}

# True if the repository runs something on change proposals. Read from the workflow files,
# not from GitHub: it is a property of the repository, and asking the network would add another way of
# getting no answer right while we are deciding what to do when no answer arrives.
repo_has_pr_workflow() {
  local cwd="${1:-$(pwd)}" dir="${1:-$(pwd)}/.github/workflows"
  [ -d "$dir" ] || return 1
  grep -rlE '^[[:space:]]*(pull_request|pull_request_target)[[:space:]]*:' "$dir" >/dev/null 2>&1
}

# pr_releasable BRANCH [CWD] — true when a release is possible. Keeps the name callers already
# use; pr_gate gives the detail of why.
pr_releasable() {
  case "$(pr_gate "$@")" in green|unverified) return 0 ;; *) return 1 ;; esac
}

# staging_channel [CWD] — where a prerelease tag really goes on THIS repository: `deploy`, `beta`, `none`.
#
# The procedure used to say a prerelease tag opens a channel reserved for testing everywhere. That is
# rarely true, and what it does elsewhere is worse than nothing: a package publishes it to everyone like a
# normal version, or publishes the number written inside the project instead of the tag's; a release
# workflow does nothing and does not fail, so it looks successful; a «latest version» bookmark every
# machine follows moves, and untested work becomes what everybody downloads; or the workflow just fails.
# In each case «released to staging» was written without anyone having tested anything.
#
# `deploy`: config/deploy.yml exists, the tag brings the staging environment online.
# `beta`: the repository declares a real beta channel, with the line `Staging channel: beta` in the
#         `## CloseYourIt` section of its AGENTS.md or CLAUDE.md (the section cyi:setup-init writes).
#         Declared, never guessed: a wrong guess publishes untested work to everyone.
# `none`: everything else — merge into the main branch and that is it, no tag, no surprise.
#
# The twin in tickets-release-production/scripts/lib.sh is NOT touched: there the tag is stable and the question is
# a different one.
# next_free_prerelease TAG [CWD] — returns TAG if nobody has used it yet, otherwise the
# same number with the final counter raised to the first free one. The number ALWAYS starts from the one
# the caller gave for THIS work: before, it started from the tag found in the history, which with two
# pieces of work released in a row is the OTHER ticket's, and the wrong number ended up on the ticket.
# Exits 2 without printing anything if TAG does not end with a numeric counter or if 50 attempts are
# not enough — the caller decides what to say, here no number is invented just to answer.
next_free_prerelease() {
  local tag="$1" cwd="${2:-$(pwd)}" attempts=0
  case "${tag##*.}" in
    ''|*[!0-9]*) return 2 ;;
  esac
  while git -C "$cwd" rev-parse -q --verify "refs/tags/$tag^{commit}" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    [ "$attempts" -le 50 ] || return 2
    tag="${tag%.*}.$(( ${tag##*.} + 1 ))"
  done
  printf '%s\n' "$tag"
}

staging_channel() {
  local cwd="${1:-$(pwd)}" file value=""
  [ -f "$cwd/config/deploy.yml" ] && { printf 'deploy\n'; return 0; }

  # Read from the repository's own instructions, not from its name, its remote or its folder: a worktree
  # can be called anything, and getting it wrong here would mean opening a channel that does not exist.
  for file in "$cwd/AGENTS.md" "$cwd/CLAUDE.md"; do
    [ -f "$file" ] || continue
    value="$(awk '
      /^## / { inside = ($0 ~ /^## CloseYourIt[[:space:]]*$/); next }
      inside && /^Staging channel:/ { sub(/^Staging channel:[[:space:]]*/, ""); sub(/[[:space:]]*$/, ""); print; exit }
    ' "$file")"
    [ -n "$value" ] && break
  done
  case "$value" in
    beta) printf 'beta\n' ;;
    *) printf 'none\n' ;;
  esac
}

# staging_proof REF [CWD] — goes and LOOKS at the automatic check started on REF and reports what it
# saw. Prints a readable line on stdout and returns the outcome as the exit code.
#
# Before, the procedure just wrote «released to staging»: nobody had verified anything,
# and whoever read the ticket believed a test had happened. Here the difference between the
# four outcomes is everything: two go ahead, for different reasons that must be stated; one calls a
# person; one calls nobody because there is nothing to decide.
#
#   0 + `staging-proof: <id> <name>`   the check finished well AND ran something
#   0 + `staging-proof: nessun controllo configurato`
#                                      no check exists here: go ahead, but say so plainly
#   3                                  finished badly, or finished without doing anything -> a person is needed
#   4                                  could not look -> retry, nobody to disturb
#
# «finished well but all jobs skipped» counts as red on purpose: a check that ran
# nothing is green by construction, and taking it at face value is the quietest way of
# declaring tested what nobody tested.
staging_proof() {
  local ref="$1" cwd="${2:-$(pwd)}" runs id status conclusion jobs active

  runs="$(cd "$cwd" && gh run list --commit "$ref" --limit 20 \
            --json databaseId,conclusion,status,event,headBranch 2>/dev/null || true)"
  # gh silent or unreadable answer: it is not «no check», it is «I could not look».
  [ -n "$runs" ] && printf '%s' "$runs" | jq -e . >/dev/null 2>&1 || return 4

  if [ "$(printf '%s' "$runs" | jq 'length')" = "0" ]; then
    printf 'staging-proof: nessun controllo configurato su questo repository\n'
    return 0
  fi

  id="$(printf '%s' "$runs" | jq -r '.[0].databaseId')"
  status="$(printf '%s' "$runs" | jq -r '.[0].status')"
  conclusion="$(printf '%s' "$runs" | jq -r '.[0].conclusion')"
  # Still running: retry, conclude nothing.
  [ "$status" = "completed" ] || return 4
  [ "$conclusion" = "success" ] || { printf 'staging-proof: il controllo %s e finito con esito %s\n' "$id" "$conclusion"; return 3; }

  jobs="$(cd "$cwd" && gh run view "$id" --json jobs 2>/dev/null || true)"
  [ -n "$jobs" ] && printf '%s' "$jobs" | jq -e . >/dev/null 2>&1 || return 4
  active="$(printf '%s' "$jobs" | jq '[.jobs[] | select(.conclusion != "skipped")] | length')"
  [ "${active:-0}" -ge 1 ] || {
    printf 'staging-proof: il controllo %s e verde ma non ha eseguito nessun lavoro\n' "$id"
    return 3
  }

  printf 'staging-proof: %s (%s lavori eseguiti, esito success)\n' "$id" "$active"
  return 0
}

# latest_semver_tag [CWD] — the highest v* tag, or empty.
latest_semver_tag() {
  local cwd="${1:-$(pwd)}"
  git -C "$cwd" tag --list 'v*' --sort=-v:refname 2>/dev/null | head -1
}

# is_prerelease_tag TAG — vX.Y.Z-<suffix> (has a dash → staging / beta channel).
is_prerelease_tag() { case "$1" in v[0-9]*.[0-9]*.[0-9]*-*) return 0 ;; *) return 1 ;; esac; }

# is_stable_tag TAG — vX.Y.Z with no dash (→ production / stable channel).
is_stable_tag() {
  case "$1" in *-*) return 1 ;; esac
  case "$1" in v[0-9]*.[0-9]*.[0-9]*) return 0 ;; *) return 1 ;; esac
}

# is_safe_tag TAG — a tag safe to put in argv/refs: v + [0-9A-Za-z.+-], no `..`, no leading dash beyond the v.
is_safe_tag() {
  local t="$1"
  case "$t" in *..*) return 1 ;; esac
  [[ "$t" =~ ^v[0-9A-Za-z][0-9A-Za-z.+-]*$ ]]
}

# Twins of those in tickets-release-production/scripts/lib.sh, for the same reason: the question
# is asked of the commit about to be published, not of a worktree file. The ticket worktree is
# still on `ticket/<CODE>`, whose CHANGELOG predates the release: reading it answered a different
# question. The file-based version that lived here did not even have a caller.
#
# NO PIPE into `grep -q`: `grep -q` exits as soon as it finds the line and closes the pipe, `git show` dies
# of SIGPIPE (141) and `set -o pipefail` propagates it — the gate would fail EXACTLY when the
# entry is there. Here-strings everywhere.

# changelog_present REF [CWD] — true if the commit about to be published CARRIES a CHANGELOG.md.
changelog_present() {
  local ref="$1" cwd="${2:-$(pwd)}"
  git -C "$cwd" cat-file -e "$ref:CHANGELOG.md" 2>/dev/null
}

# changelog_has_version REF VERSION [CWD] — a literal `## [VERSION]` at the start of a line, the EXACT form
# the CI looks for with `grep -Fq "## [$version]"`. The CI does not accept a `##   [1.4.0]`.
changelog_has_version() {
  local ref="$1" version="$2" cwd="${3:-$(pwd)}" body
  body="$(git -C "$cwd" show "$ref:CHANGELOG.md" 2>/dev/null)" || return 1
  grep -qF -- "## [$version]" <<<"$(grep -E '^## \[' <<<"$body")"
}

# changelog_ready REF VERSION [CWD] — what is enough to publish to staging: the entry for the tag's
# stable version, `## [X.Y.Z]`, exactly as production will ask it of the sealed commit.
#
# A non-empty `## [Unreleased]` used to be enough here, on the idea that staging did not
# know the number yet. It does: the server assigns it before the phase starts. Production requires the
# exact heading on a commit it cannot change, so accepting Unreleased here stopped every production run.
changelog_ready() {
  local ref="$1" version="$2" cwd="${3:-$(pwd)}"
  changelog_has_version "$ref" "$version" "$cwd"
}

# pr_head_oid BRANCH [CWD] — the branch tip AS GITHUB SEES IT, not the copy on disk.
#
# The distinction is the whole point. The machine asked GitHub whether the work was fine, and
# then merged what it found on its own copy. That copy is never realigned: the local branch
# is born once and from then on only the machine moves it, never the fixes arriving from the site. If the
# reviewer fixed a line on the site, the go-ahead came THANKS to that fix and then the
# fix was not published — and the proposal stayed open forever, because its code
# never entered the main line.
#
# Empty = «I could not look», which is not «it changed»: the caller must tell them apart.
pr_head_oid() {
  local branch="$1" cwd="${2:-$(pwd)}" json
  json="$(cd "$cwd" && gh pr view "$branch" --json headRefOid 2>/dev/null || true)"
  [ -n "$json" ] && printf '%s' "$json" | jq -e . >/dev/null 2>&1 || return 0
  printf '%s' "$json" | jq -r '.headRefOid // ""'
}

# manifest_present REF [CWD] — true if the commit about to be tagged CARRIES `.claude-plugin/plugin.json`.
#
# A repository that distributes a plugin declares its version twice: in the CHANGELOG,
# written by humans, and in the manifest, read by the machine that installs it. As for the
# CHANGELOG the question is about the commit, not the repository type. Here it is asked in staging, where the
# fix does not need a person yet: the number is written in the worktree and the release carries it
# in by itself. In production, if the manifest lags behind, the only thing still possible is to call
# someone — and by then the tag is already pushed.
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
  local ref="$1" cwd="${2:-$(pwd)}" body
  body="$(git -C "$cwd" show "$ref:.claude-plugin/plugin.json" 2>/dev/null)" || return 1
  manifest_body_version "$body"
}

# manifest_body_version BODY — the version a manifest text declares (exit 1 if there is none).
# Same reading as manifest_version, for a file that is not at a commit yet (the worktree's).
manifest_body_version() {
  local body="$1" version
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
