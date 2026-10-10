#!/usr/bin/env bash
# deliver.sh — uniform delivery for human review. Ported from the automator's deliver.ts (CYAU-24).
#
# Pushes the deliverable branch (ONLY ticket/*, never force), opens/reuses a DRAFT PR non-interactively,
# and links ticket <-> PR. NEVER merges, and NEVER moves the ticket status: that is the server's,
# when it registers the delivery (CYSK-2).
#
# Usage:
#   deliver.sh --ticket CODE --branch ticket/CODE --project KEY --gate-passed \
#     --body-file FILE [--title "TITLE"] [--cwd DIR] [--base main]
# Without --title the PR title is derived from the ticket (see below).
# Prints one JSON result on stdout. Exit: 0 delivered · 2 bad branch/ticket/input · 3 gate not green · 1 command failed.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

TICKET="" BRANCH="" PROJECT="" CWD="$(pwd)" BASE="main" GATE_PASSED="false" TITLE="" BODY_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ticket) TICKET="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --cwd) CWD="$2"; shift 2 ;;
    --base) BASE="$2"; shift 2 ;;
    --title) TITLE="$2"; shift 2 ;;
    --body-file) BODY_FILE="$2"; shift 2 ;;
    --gate-passed) GATE_PASSED="true"; shift ;;
    *) echo "deliver: unknown arg: $1" >&2; exit 2 ;;
  esac
done

die() { echo "deliver: $2" >&2; exit "$1"; }

# Guards (fail before any action).
[ "$GATE_PASSED" = "true" ] || die 3 "quality gate is not green: nothing pushed (run and pass the gate first)"
is_deliverable_branch "$BRANCH" || die 2 "branch not deliverable: \"$BRANCH\" (push allowed only on ticket/<code>)"
is_safe_segment "$TICKET" || die 2 "invalid ticket code: \"$TICKET\""
[ -n "$PROJECT" ] || die 2 "missing --project"
[ -s "$BODY_FILE" ] || die 2 "missing or empty --body-file (PR body must contain summary/tests/risks)"

CYI="$(cyi_bin)"

# The PR title is free text, and free text cannot be typed in a command: the guardrails refuse `?`,
# braces and expansions in ANY command, and a ticket title contains them all the time.
# So `--title` is still accepted but normally not passed: the title is derived here from the ticket.
if [ -z "$TITLE" ]; then
  TICKET_TITLE="$("$CYI" tickets show "$TICKET" -p "$PROJECT" --json 2>/dev/null | jq -r '.data.title // ""')"
  [ -n "$TICKET_TITLE" ] || die 1 "cannot read the ticket title for the PR title (pass --title to override)"
  TITLE="$TICKET: $TICKET_TITLE"
fi

# 1. Push (normal, never --force). NO --set-upstream: the upstream would be written to the SHARED
# repository config (repositories/<repo>/.git/config), which lives outside the worktree and is
# read-only inside the agent sandbox. Git then reports "could not lock config file: File exists"
# — misleading, the lock does not exist — and exits non-zero AFTER a successful push, failing the
# whole delivery for a branch that was in fact published. The worktree is disposable: tracking
# information buys us nothing here.
#
# CYSK-40 — `origin`, written here, not a `--remote` flag: nothing ever passed one, and a flag is a
# way for a ticket written on purpose to send the private branch to a server that is not ours.
git -C "$CWD" push origin "$BRANCH" || die 1 "git push failed"

# 2. Reuse an open PR for this branch->base, or create one (non-interactive). It MUST remain draft:
# Automator promotes it only after the remote CI and the independent cross-review pass on the same SHA.
PR_URL="$( ( cd "$CWD" && gh pr list --head "$BRANCH" --base "$BASE" --state open --json url --jq '.[0].url // ""' ) )" || die 1 "gh pr list failed"
PR_CREATED="false"
if [ -z "$PR_URL" ]; then
  PR_URL="$( ( cd "$CWD" && gh pr create --draft --base "$BASE" --head "$BRANCH" --title "$TITLE" --body-file "$BODY_FILE" ) )" || die 1 "gh pr create failed"
  PR_CREATED="true"
else
  PR_IS_DRAFT="$( ( cd "$CWD" && gh pr view "$PR_URL" --json isDraft --jq '.isDraft' ) )" || die 1 "gh pr view failed"
  if [ "$PR_IS_DRAFT" != "true" ]; then
    ( cd "$CWD" && gh pr ready "$PR_URL" --undo ) >/dev/null || die 1 "cannot return the reused PR to draft"
  fi
fi
[ -n "$PR_URL" ] || die 1 "no PR URL"

# Attest the hand-off facts locally. This is NOT the CI verdict (Automator owns that); it only prevents a
# malformed/repointed PR from entering the result envelope.
PR_INFO="$( ( cd "$CWD" && gh pr view "$PR_URL" --json url,headRefName,headRefOid,isDraft ) )" || die 1 "gh pr view failed"
printf '%s' "$PR_INFO" | jq -e --arg u "$PR_URL" --arg b "$BRANCH" '.url == $u and .headRefName == $b and .isDraft == true' >/dev/null || die 1 "PR identity is not the expected draft branch"
HEAD_SHA="$(git -C "$CWD" rev-parse HEAD)" || die 1 "cannot read local HEAD"
PR_HEAD_SHA="$(printf '%s' "$PR_INFO" | jq -r '.headRefOid // ""')"
[ "$PR_HEAD_SHA" = "$HEAD_SHA" ] || die 1 "PR HEAD is not the pushed local commit"

# 3. Link ticket -> PR (at-least-once; skip if a comment already references the URL).
LINKED="true"
if ! "$CYI" tickets comments "$TICKET" -p "$PROJECT" --json 2>/dev/null | jq -e --arg u "$PR_URL" '[.data[] | select(.body | contains($u))] | length > 0' >/dev/null; then
  "$CYI" tickets comment "$TICKET" -p "$PROJECT" --body "PR aperta per la review: $PR_URL" || die 1 "cyi tickets comment failed"
fi

# CYSK-2 — no step 4. The ticket status is written by the server when it registers the delivery
# (closeyourit-rails, apply_autopilot!, also for `already-delivered`), and it is written tolerating
# several review statuses. Moving it from here too meant two owners for the same field: when the
# final report was discarded, the ticket already showed «Da revisionare» with nothing to review.
# And to move it, the organization's review status had to be guessed first, demanding exactly one:
# with two, the delivery died HERE, with the code already written and the proposal already open,
# and the work was redone from scratch.

printf '%s\n' "$(jq -n \
  --arg ticket "$TICKET" --arg branch "$BRANCH" --arg base "$BASE" --arg pr "$PR_URL" \
  --arg headSha "$HEAD_SHA" \
  --argjson prCreated "$PR_CREATED" --argjson linked "$LINKED" \
  '{ticket:$ticket,branch:$branch,base:$base,prUrl:$pr,prCreated:$prCreated,pushed:true,linked:$linked,draft:true,headSha:$headSha,cyiStatus:"in_review",autoMerged:false}')"
