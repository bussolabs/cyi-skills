#!/usr/bin/env bash
# commit.sh --message-file FILE [--cwd DIR] — stage the worktree and create one commit.
#
# The guardrails allow the model only `git status`, `git rev-parse HEAD` and the push to
# `ticket/…`: `git add` and `git commit` are refused like any other Git command. And the commit
# message is free text, so it cannot be typed on a command line (`?`, braces and quotes are
# forbidden everywhere). Staging and commit therefore happen here, and the message arrives by
# file — written in the worktree, where writes are allowed.
#
# Prints one JSON object on stdout. Exit: 0 commit created · 2 invalid input · 1 command failed.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

MESSAGE_FILE="" CWD="$(pwd)"
while [ $# -gt 0 ]; do
  case "$1" in
    --message-file) MESSAGE_FILE="$2"; shift 2 ;;
    --cwd) CWD="$2"; shift 2 ;;
    *) echo "commit: unknown arg: $1" >&2; exit 2 ;;
  esac
done

die() { echo "commit: $2" >&2; exit "$1"; }

[ -s "$MESSAGE_FILE" ] || die 2 "missing or empty --message-file"

BRANCH="$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null)" || die 2 "not a Git worktree: \"$CWD\""
# Same guard as deliver.sh: commit only on the ticket branch, never on a protected branch.
is_deliverable_branch "$BRANCH" || die 2 "commit allowed only on ticket/<code>, current branch is \"$BRANCH\""

# The session's scratch files (commit message, PR body, gate commands) necessarily live INSIDE the
# worktree: it is the only place where the session can write. Excluding them here is the only way to
# keep them out of the commit — the rest of `.closeyourit/` stays tracked, so a real change to
# quality-gate.yml is still committed.
#
# On Linux the Claude Code sandbox mounts /dev/null over the paths it denies (.bashrc, .claude/…),
# inside the worktree, for the whole session. `git add -A` aborts on them ("can only add regular
# files"), so untracked device files are left out: no project versions a character device.
# The CloseYourIt agent host's GitHub App has no `workflows` permission: GitHub refuses any push that touches
# .github/workflows, after the work is already committed. Refuse before staging anything.
WORKFLOWS="$(git -C "$CWD" status --porcelain --untracked-files=all -- .github/workflows | cut -c4-)"
if [ -n "$WORKFLOWS" ]; then
  die 2 "changes under .github/workflows cannot be delivered (GitHub refuses them from the CloseYourIt agent host): revert $(echo $WORKFLOWS) and name the CI change in work_report"
fi
# CYSK-49 — on some hosts the same mount points show up here as EMPTY REGULAR files instead: an
# untracked empty file at a path the sandbox denies is a placeholder, never work. pnpm's store,
# created inside the worktree by the session, is never versioned either.
# A project may list these folders in its own .gitignore, and git refuses an exclude that names an ignored
# path («paths are ignored»): what the project already ignores needs no exclude here.
EXCLUDES=()
for scratch in .closeyourit/session .pnpm-store; do
  git -C "$CWD" check-ignore -q "$scratch" || EXCLUDES+=(":(exclude)$scratch")
done
is_sandbox_placeholder() {
  case "$1" in
    .bashrc|.bash_profile|.bash_login|.profile|.zshrc|.zprofile|.zshenv|.zlogin|.gitconfig|.gitmodules|.ripgreprc|.mcp.json|.idea|.vscode|.claude/*) return 0 ;;
  esac
  return 1
}
while IFS= read -r -d '' path; do
  if [ -c "$CWD/$path" ] || [ -b "$CWD/$path" ] \
    || { [ -f "$CWD/$path" ] && [ ! -s "$CWD/$path" ] && is_sandbox_placeholder "$path"; }; then
    EXCLUDES+=(":(exclude,literal)$path")
  fi
done < <(git -C "$CWD" ls-files --others --exclude-standard -z)
git -C "$CWD" add -A -- . ${EXCLUDES[@]+"${EXCLUDES[@]}"} || die 1 "git add failed"
# --quiet exits != 0 when something is staged: no difference = nothing to commit.
if git -C "$CWD" diff --cached --quiet; then
  die 2 "nothing to commit: no change staged in \"$CWD\""
fi

git -C "$CWD" commit --file "$MESSAGE_FILE" --quiet || die 1 "git commit failed"

SHA="$(git -C "$CWD" rev-parse HEAD)" || die 1 "git rev-parse failed"
FILES="$(git -C "$CWD" show --name-only --pretty=format: HEAD | grep -c .)" || FILES=0
printf '{"committed":true,"branch":"%s","sha":"%s","files":%s}\n' "$BRANCH" "$SHA" "$FILES"
