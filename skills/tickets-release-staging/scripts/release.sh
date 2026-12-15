#!/usr/bin/env bash
# release.sh — cut the STAGING release for a ticket. Ported to the real CloseYourIt mechanism:
# staging = a PRERELEASE tag (vX.Y.Z-beta.N); where the project deploys from CI that tag triggers the
# staging deploy, where it declares a beta channel it publishes there. Merges the approved ticket branch into main
# (reconciling origin), pushes main, then creates + pushes the prerelease tag.
#
# SAFETY: dry-run by DEFAULT — prints the plan and touches nothing. Pass --execute to act. Never
# force-pushes, never deploys locally (only the tag triggers GitHub Actions).
#
# Usage:
#   release.sh --ticket CODE --branch ticket/CODE --project KEY --tag vX.Y.Z-beta.N \
#     [--cwd DIR] [--base main] [--execute]
# Exit: 0 ok/planned · 1 git/command failed · 2 bad input/guard · 3 red checks (a verdict: the
#       work does not pass) · 4 unreadable checks (no verdict: retry).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

TICKET="" BRANCH="" PROJECT="" TAG="" CWD="$(pwd)" BASE="main" EXECUTE="false" HEAD_SHA=""
CHANGELOG_VERSION=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ticket) TICKET="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --cwd) CWD="$2"; shift 2 ;;
    --base) BASE="$2"; shift 2 ;;
    --head-sha) HEAD_SHA="$2"; shift 2 ;;
    --execute) EXECUTE="true"; shift ;;
    *) echo "release: unknown arg: $1" >&2; exit 2 ;;
  esac
done

# `printf %b`, not `echo`: `echo` does not interpret `\n`, so every message written on several
# lines came out squashed onto one with the `\n` printed literally. Those are exactly the messages that
# must explain what is missing and how to write it — the part the reader needs to fix things.
die() { printf '%b\n' "release: $2" >&2; exit "$1"; }
run() { if [ "$EXECUTE" = "true" ]; then "$@" || die 1 "command failed: $*"; else echo "[dry-run] $*"; fi; }

# The release lands on `main` and nowhere else. `--base` stays for compatibility, but any
# other value is refused before anything is read from origin: a branch nobody reviews must not
# become the base of a merge and a tag.
[ "$BASE" = "main" ] || die 2 "--base must be main, got \"$BASE\": the release is cut on main and nowhere else"

# The files a release carries along from the worktree. Not "whatever the agent touched": these two
# and nothing else, because they are the only ones whose content IS the release.
#
# The manifest is on this list because without it releases publish empty. The version
# number reaches only the release phases, and the release phases could write only the
# CHANGELOG: the manifest stayed out of the sealed commit, so it lagged behind by construction, and
# the manifest-vs-tag comparison stopped publishing with the tag already pushed. Carrying it here is what
# makes the gate satisfiable: without it, it would be a gate no phase can pass any more.
RELEASE_FILES=(CHANGELOG.md .claude-plugin/plugin.json)

# fold_release_files BASE_COMMIT MESSAGE — echo a commit on top of BASE_COMMIT carrying the release
# files written in the worktree, or echo BASE_COMMIT unchanged when there is nothing to carry.
#
# A repository whose CI checks the changelog cannot reach production without a `## [X.Y.Z]` entry: CI reads it on the
# very commit the stable tag points at. The skill is told to make sure that entry exists, but until now it
# had no way to land it — the guardrails give the agent no Git at all, so a CHANGELOG.md edited in the
# worktree simply stayed there and production stopped two phases later, on a gate nobody could satisfy.
# The plugin manifest is in the same position, for the same reason.
#
# Folded the same way the merge is built: a temporary index (GIT_INDEX_FILE, so the real one is never
# touched) and a commit written straight into the object database. Only the files listed above are taken
# — whatever else may be lying around the worktree is not part of a release.
#
# The worktree is NOT the truth about these files. It is born when the ticket is born and never
# moves again, while the base branch moves on: every line written there afterwards (the notes of a version
# released in the meantime) is missing from the worktree. Taking it as it is, is not a merge, it is an
# overwrite — it once deleted from the base branch a whole version section of already published entries
# that the product shows to users. Hence the three-way merge: the
# version at the point where the branch split off is looked at too, and the SUM of both works is carried.
# Where both hands wrote on the same lines there is no guessing: the release stops and says so.
# The manifest is NOT merged, and never taken from the worktree: it is the file every host
# clones and executes (hooks, skills, author), and a ticket branch may carry whatever it likes in it.
# The only thing the worktree is allowed to say about it is the version number: the manifest of the
# base branch is rewritten with that number, line by line, and nothing else moves.
# manifest_with_version BODY VERSION — echo BODY with only the top-level "version" value replaced; exit
# non-zero when no such line exists (a minified manifest: nothing is guessed, the caller stops).
manifest_with_version() {
  local body="$1" version="$2" line opens closes depth=0 replaced=1
  while IFS= read -r line; do
    if [ "$depth" -eq 1 ] && [[ "$line" =~ ^([[:space:]]*\"version\"[[:space:]]*:[[:space:]]*\")[^\"]*(\".*)$ ]]; then
      line="${BASH_REMATCH[1]}${version}${BASH_REMATCH[2]}"
      replaced=0
    fi
    opens="${line//[!\{]/}"; closes="${line//[!\}]/}"
    depth=$(( depth + ${#opens} - ${#closes} ))
    printf '%s\n' "$line"
  done <<<"$body"
  return "$replaced"
}

# fold_merge_file FILE OURS ANCESTOR THEIRS INDEX — echo the blob of the three-way merge, or exit non-zero
# when both hands wrote on the same lines.
#
# `git merge-file` is the same engine a normal merge uses: with the ancestor in between it tells an
# added line from a removed line, which is precisely what a two-way comparison cannot do.
# On a CHANGELOG the two hands almost always write in different places — a new section on top, the
# ticket's entries below — so the normal case merges by itself; a real conflict stays rare and,
# when it happens, asks for a person instead of choosing silently.
# fold_changelog_insertions FILE DIR — two releases minutes apart both add a version section at the
# top of CHANGELOG.md. Every conflicting hunk is then a pure insertion (its ancestor part is empty): keeping
# both sides loses nothing, and the version numbers give the order. Accepted only for CHANGELOG.md, only when
# nothing was removed on either side, and only when the merged `## [X.Y.Z]` headings stay strictly
# descending; anything else still stops for a person. Rewrites DIR/ours with the merge on success.
fold_changelog_insertions() {
  local file="$1" dir="$2" headings
  [ "$(basename "$file")" = "CHANGELOG.md" ] || return 1
  git merge-file -p --diff3 "$dir/ours" "$dir/ancestor" "$dir/theirs" > "$dir/diff3" 2>/dev/null
  # In diff3 output each conflict is <<<<<<< ours ||||||| ancestor ======= theirs >>>>>>>: any line
  # between ||||||| and ======= is a line one side removed or rewrote.
  awk '/^\|\|\|\|\|\|\| /{a=1;next} /^=======$/{a=0} a{bad=1} END{exit bad}' "$dir/diff3" || return 1
  git merge-file --union "$dir/ours" "$dir/ancestor" "$dir/theirs" >/dev/null 2>&1 || return 1
  # git 2.43 moves the blank line both inserted sections end with out of the conflict, so the
  # union glues the second `## ` heading to the first section's last line. Put it back; the byte-for-byte
  # checks below still refuse anything else that moved. Only the new headings and the newest
  # published one get it, an old heading published without a blank line stays as it is.
  local merged_list ancestor_list added leading spaced
  ancestor_list="$(fold_section_versions "$dir/ancestor")"
  added="$(fold_section_versions "$dir/ours" | grep -vxF -f <(printf '%s\n' "$ancestor_list") || true)"
  spaced="$(printf '%s\n%s\n' "$added" "$(printf '%s\n' "$ancestor_list" | head -n 1)")"
  SPACED="$spaced" awk 'BEGIN { n = split(ENVIRON["SPACED"], v, "\n"); for (i = 1; i <= n; i++) if (v[i] != "") want[v[i]] = 1 }
    NR > 1 && prev != "" && match($0, /^## \[[0-9][0-9.]*[0-9]\]/) { if (substr($0, 5, RLENGTH - 5) in want) print "" }
    { print; prev = $0 }' "$dir/ours" > "$dir/ours.spaced" \
    && mv "$dir/ours.spaced" "$dir/ours" || return 1
  # The sections both sides added must sit together on top of every older heading, newest first: only
  # their order is in question, the published history below is left exactly as it was.
  merged_list="$(fold_section_versions "$dir/ours")"
  [ -n "$added" ] || return 1
  leading="$(printf '%s\n' "$merged_list" | head -n "$(printf '%s\n' "$added" | wc -l)")"
  [ "$leading" = "$added" ] || return 1
  [ "$added" = "$(printf '%s\n' "$added" | sort -t. -k1,1nr -k2,2nr -k3,3nr | uniq)" ] || return 1
  # And the oldest added section is still newer than the newest one already published.
  local oldest_added newest_published
  oldest_added="$(printf '%s\n' "$added" | tail -n 1)"
  newest_published="$(printf '%s\n' "$ancestor_list" | head -n 1)"
  if [ -n "$newest_published" ]; then
    [ "$oldest_added" != "$newest_published" ] || return 1
    [ "$(printf '%s\n%s\n' "$oldest_added" "$newest_published" | sort -t. -k1,1nr -k2,2nr -k3,3nr | head -n 1)" = "$oldest_added" ] || return 1
  fi
  # Content, not just headings: dropping the worktree's new sections from the merge must give back the
  # base file byte for byte, and dropping the base's new sections must give back the worktree file. Then
  # nothing was lost, moved or attached to the wrong version.
  local ours_added theirs_added
  ours_added="$(fold_section_versions "$dir/ours.orig" | grep -vxF -f <(printf '%s\n' "$ancestor_list") || true)"
  theirs_added="$(fold_section_versions "$dir/theirs" | grep -vxF -f <(printf '%s\n' "$ancestor_list") || true)"
  [ -n "$ours_added" ] && [ -n "$theirs_added" ] || return 1
  cmp -s <(fold_drop_sections "$dir/ours" "$ours_added") "$dir/theirs" || return 1
  cmp -s <(fold_drop_sections "$dir/ours" "$theirs_added") "$dir/ours.orig" || return 1
}

# fold_section_versions FILE — the X.Y.Z of every `## [X.Y.Z]` heading, in file order.
fold_section_versions() { sed -n 's/^## \[\([0-9][0-9.]*[0-9]\)\].*/\1/p' "$1"; }

# fold_drop_sections FILE VERSIONS — FILE without the sections whose heading names one of VERSIONS (newline
# separated); a section runs from its `## ` heading to the line before the next `## ` heading.
fold_drop_sections() {
  DROP="$2" awk 'BEGIN { n = split(ENVIRON["DROP"], v, "\n"); for (i = 1; i <= n; i++) drop[v[i]] = 1 }
    /^## / { skip = 0; if (match($0, /^## \[[0-9][0-9.]*[0-9]\]/)) { ver = substr($0, 5, RLENGTH - 5); if (ver in drop) skip = 1 } }
    !skip { print }' "$1"
}

fold_merge_file() {
  local file="$1" ours="$2" ancestor="$3" theirs="$4" dir result blob
  dir="$(mktemp -d)" || return 1
  git -C "$CWD" cat-file blob "$ours" > "$dir/ours" 2>/dev/null || { rm -rf "$dir"; return 1; }
  git -C "$CWD" cat-file blob "$ancestor" > "$dir/ancestor" 2>/dev/null || { rm -rf "$dir"; return 1; }
  git -C "$CWD" cat-file blob "$theirs" > "$dir/theirs" 2>/dev/null || { rm -rf "$dir"; return 1; }

  cp "$dir/ours" "$dir/ours.orig"
  git merge-file -L "worktree/$file" -L "ancestor/$file" -L "base/$file" \
    "$dir/ours" "$dir/ancestor" "$dir/theirs" >/dev/null 2>&1
  result=$?
  # merge-file returns the NUMBER of conflicts, or a negative value on error: zero is the only result carried.
  if [ "$result" -ne 0 ]; then
    cp "$dir/ours.orig" "$dir/ours"
    fold_changelog_insertions "$file" "$dir" || { rm -rf "$dir"; return 1; }
  fi

  blob="$(git -C "$CWD" hash-object -w -- "$dir/ours" 2>/dev/null)" || { rm -rf "$dir"; return 1; }
  rm -rf "$dir"
  printf '%s' "$blob"
}

fold_release_files() {
  local base="$1" message="$2" file wt_blob tree_blob ancestor_blob merged wt_version rewritten idx newtree commit carried=0
  idx="$(mktemp)" || die 1 "could not create a temporary index for the release commit"
  GIT_INDEX_FILE="$idx" git -C "$CWD" read-tree "$base" \
    || { rm -f "$idx"; die 1 "could not read $base into a temporary index"; }

  # The point where the ticket branch split off from the base: it is the version the worktree had
  # in front of it when it started writing, and without it «the base branch added
  # something» cannot be told from «the worktree removed it».
  local ancestor
  ancestor="$(git -C "$CWD" merge-base "$base" HEAD 2>/dev/null || true)"

  for file in "${RELEASE_FILES[@]}"; do
    [ -f "$CWD/$file" ] || continue
    wt_blob="$(git -C "$CWD" hash-object -w -- "$CWD/$file" 2>/dev/null || true)"
    tree_blob="$(git -C "$CWD" rev-parse --quiet --verify "$base:$file" 2>/dev/null || true)"
    [ -n "$wt_blob" ] && [ "$wt_blob" != "$tree_blob" ] || continue

    ancestor_blob=""
    [ -n "$ancestor" ] && ancestor_blob="$(git -C "$CWD" rev-parse --quiet --verify "$ancestor:$file" 2>/dev/null || true)"

    if [ "$file" = ".claude-plugin/plugin.json" ]; then
      # See manifest_with_version: base manifest + worktree version number, nothing else.
      # No manifest on the base means nothing to version: a new one is not born from a ticket branch.
      [ -n "$tree_blob" ] || { echo "cyi:tickets-release-staging: $file non esiste su $base: dal worktree non entra" >&2; continue; }
      wt_version="$(manifest_body_version "$(cat "$CWD/$file")" || true)"
      [ -n "$wt_version" ] || { echo "cyi:tickets-release-staging: $file nel worktree non dichiara una versione leggibile: non entra" >&2; continue; }
      rewritten="$(manifest_with_version "$(git -C "$CWD" cat-file blob "$tree_blob")" "$wt_version")" \
        || { rm -f "$idx"; die 1 "$file su $base non ha una riga \"version\" riscrivibile: il numero $wt_version non si porta dentro"; }
      wt_blob="$(printf '%s\n' "$rewritten" | git -C "$CWD" hash-object -w --stdin)" \
        || { rm -f "$idx"; die 1 "could not write the manifest carrying $wt_version"; }
      [ "$wt_blob" != "$tree_blob" ] || continue
      echo "cyi:tickets-release-staging: $file: dal worktree entra solo il numero di versione ($wt_version), il resto resta quello di $base" >&2
    # The base moved after the split: what is there and not in the worktree is someone else's
    # work, and must be kept. When a term of comparison is missing (a new file on one side only, history
    # without a common ancestor) there is no blind merge: it would overwrite again, which is the defect.
    elif [ -n "$tree_blob" ] && [ -n "$ancestor_blob" ] && [ "$tree_blob" != "$ancestor_blob" ]; then
      merged="$(fold_merge_file "$file" "$wt_blob" "$ancestor_blob" "$tree_blob" "$idx")" || {
        rm -f "$idx"
        die 1 "$file: il ramo $base e il worktree hanno scritto sulle stesse righe.\nUnisci $base nel ramo del ticket e riprova: il rilascio non sceglie al posto tuo quale versione perdere."
      }
      wt_blob="$merged"
      echo "cyi:tickets-release-staging: $file fuso col ramo base (tre vie): nessuna riga già pubblicata è andata persa" >&2
      [ "$wt_blob" = "$tree_blob" ] && continue
    fi

    GIT_INDEX_FILE="$idx" git -C "$CWD" update-index --add --cacheinfo "100644,$wt_blob,$file" \
      || { rm -f "$idx"; die 1 "could not stage $file for the release commit"; }
    carried=$(( carried + 1 ))
    echo "cyi:tickets-release-staging: $file dal worktree portato nel rilascio" >&2
  done

  if [ "$carried" -eq 0 ]; then rm -f "$idx"; printf '%s' "$base"; return 0; fi

  newtree="$(GIT_INDEX_FILE="$idx" git -C "$CWD" write-tree)" \
    || { rm -f "$idx"; die 1 "could not build the tree carrying the release files"; }
  rm -f "$idx"
  commit="$(git -C "$CWD" commit-tree "$newtree" -p "$base" -m "$message")" \
    || die 1 "could not create the release commit"
  echo "cyi:tickets-release-staging: commit di rilascio $commit" >&2
  printf '%s' "$commit"
}

# Guards.
[ -n "$TICKET" ] && [ -n "$BRANCH" ] && [ -n "$PROJECT" ] || die 2 "missing --ticket/--branch/--project"
case "$BRANCH" in ticket/*) : ;; *) die 2 "branch must be ticket/<code>, got \"$BRANCH\"" ;; esac

# The EXACT version of the approved code. Mandatory: without it, this script has no way to
# know what was looked at, and would merge «the branch» — that is, whatever sits on it right now.
#
# Between approval and release minutes or hours pass, and in that window the branch can move:
# a resumed session, a manual fix, a line corrected by the reviewer on the site. Nothing
# prevents it and nothing reports it, and all checks stay green because nobody compares the merged
# code with the approved one.
#
# Forty lowercase hex digits, and NEVER passed through `rev-parse`: an abbreviation would resolve and
# pass, and then the hash would stop being a proof of identity.
[ -n "$HEAD_SHA" ] || die 2 "manca --head-sha: la versione del codice approvato. Senza, si unirebbe il ramo com'e' adesso, che puo' non essere piu' quello che hai guardato."
case "$HEAD_SHA" in
  *[!0-9a-f]* | "") die 2 "--head-sha non e' una sigla di commit: \"$HEAD_SHA\"" ;;
esac
[ "${#HEAD_SHA}" -eq 40 ] || die 2 "--head-sha deve avere 40 caratteri, ne ha ${#HEAD_SHA}: un abbreviato non identifica niente"

# Where no staging channel exists no tag is created, so demanding a number
# would mean having one invented that will never be used.
GUARD_CHANNEL="$(staging_channel "$CWD" 2>/dev/null || printf 'none')"
if [ "$GUARD_CHANNEL" = "none" ]; then
  [ -z "$TAG" ] || is_safe_tag "$TAG" || die 2 "unsafe tag: \"$TAG\""
else
  [ -n "$TAG" ] || die 2 "missing --tag: su questo repository un canale di prova esiste, quindi il numero serve"
  is_safe_tag "$TAG" || die 2 "unsafe tag: \"$TAG\""
  is_prerelease_tag "$TAG" || die 2 "staging needs a PRERELEASE tag (vX.Y.Z-<suffix>), got \"$TAG\" — use cyi:tickets-release-production for a stable tag"
fi

# The fetch does NOT go through `run`: in dry-run `run` prints and does not execute, so the
# dry-run decided on a stale copy of the project and could say something different from the real
# execution — while the reader trusts the former. Reading is not mutating: always read.
git -C "$CWD" fetch origin --tags --quiet || die 4 "non sono riuscito ad aggiornarmi da origin: si riprova piu' tardi."

# `commit-tree` refuses to author a commit without an identity. Do not rely on the machine's git config
# for it: inside the agent's sandbox git does not resolve the account's `user.name`/`user.email` even
# when `~/.gitconfig` carries them and is perfectly readable — verified on a host where the very same
# `git var GIT_COMMITTER_IDENT` answers outside the sandbox and fails inside it. The environment
# variables are not affected by whatever makes config resolution fail there, and they are the right
# answer anyway: this commit is authored by the CloseYourIt agent host, so it says who it is instead of
# borrowing the identity of whoever happens to own the machine. An identity already provided by the
# caller always wins.
if ! git -C "$CWD" var GIT_COMMITTER_IDENT >/dev/null 2>&1; then
  GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-CloseYourIt}"
  GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-noreply@closeyour.it}"
  GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-$GIT_AUTHOR_NAME}"
  GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-$GIT_AUTHOR_EMAIL}"
  export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
  echo "cyi:tickets-release-staging: no git identity resolved here — authoring as $GIT_COMMITTER_NAME <$GIT_COMMITTER_EMAIL>"
fi

# Already released? Ask the repository, not our own bookkeeping. A phase can be re-dispatched after its
# result was rejected downstream (a review that wanted more evidence, a lost response), and by then the
# branch is merged and the tag pushed. Without this the retry would die on the PR gate — `gh pr view`
# reports a MERGED pull request as not mergeable — and a release that DID happen would look like a
# failure forever. Being an ancestor of the base is the fact that matters, and it cannot be faked.
#
# The CHANGELOG still gets its chance here. "Already released" is not the same as "nothing left to do":
# if the entry never landed, production is blocked on a gate that no later phase can satisfy, so a
# release that stopped short of it is finished properly rather than declared done.
# The check runs in dry-run too: it is the first thing the skill does, and a dry-run that died on the PR
# gate would send the agent away reporting `blocked` before ever reaching --execute.
# From the prerelease tag `vX.Y.Z-beta.N` keep `X.Y.Z`: it is the number the CHANGELOG names.
CHANGELOG_VERSION="${TAG#v}"
CHANGELOG_VERSION="${CHANGELOG_VERSION%%-*}"

# CHANGELOG gate on the commit about to be published, AFTER the fold (which may have
# just carried it in) and BEFORE any push and the tag: the last moment when nothing irreversible
# has happened. Here the fix does not need a person yet — the line can be
# written in the worktree and the fold carries it in by itself — while in production, if it is missing,
# the only thing still possible is to call someone.
#
# The question is about the repository, not its type: if this commit carries no CHANGELOG, no
# entry is asked for.
changelog_gate() {
  local ref="$1"
  changelog_present "$ref" "$CWD" || { echo "cyi:tickets-release-staging: nessun CHANGELOG.md su $ref — nessuna voce richiesta."; return 0; }
  changelog_ready "$ref" "$CHANGELOG_VERSION" "$CWD" && return 0
  die 3 "CHANGELOG.md at $ref has no '## [$CHANGELOG_VERSION]' entry.\n  Nothing has been pushed or tagged: this stops before the irreversible part.\n  In the worktree CHANGELOG.md, move the lines under '## [Unreleased]' into a new section (the release folds it in by itself), at the start of a line:\n\n    ## [$CHANGELOG_VERSION] - YYYY-MM-DD\n    - <what changed, for whoever uses the product>\n\n  then re-run. Production requires this exact heading on the sealed commit and cannot add it later."
}

# The package manifest, when the commit carries one, must already declare the number
# being published: it is what the installing machine reads, and the publishing workflow
# refuses a tag that does not match it. The question is asked HERE, after the fold and before any push,
# because here the fix does not need a person yet: the line is written in the worktree and the
# release carries it in by itself. Asked only in production it would be an unpassable gate.
#
# Without a number nothing is asked: `--tag` is not mandatory, and where no staging channel
# exists there is no version to compare the manifest with.
manifest_gate() {
  local ref="$1" declared
  [ -n "$CHANGELOG_VERSION" ] || return 0
  manifest_present "$ref" "$CWD" || return 0
  manifest_matches "$ref" "$CHANGELOG_VERSION" "$CWD" && return 0
  declared="$(manifest_version "$ref" "$CWD" || true)"
  die 3 "il manifesto .claude-plugin/plugin.json su $ref dichiara \"${declared:-nessuna versione leggibile}\", non $CHANGELOG_VERSION.\n  Niente e' stato spinto ne' taggato: ci si ferma prima della parte irreversibile.\n  Scrivi il numero nel worktree, nel campo \"version\" del manifesto (il rilascio lo porta dentro da se'):\n\n    \"version\": \"$CHANGELOG_VERSION\"\n\n  poi ripeti. Senza, il tag esce lo stesso e non pubblica niente: chi installa il pacchetto resta alla\n  versione precedente, e nessuno se ne accorge finche' non manca una funzione."
}

# «Is this ticket's code already in?». Asked about the APPROVED SHA, not the branch:
# the branch may have moved afterwards, and then the answer would be about other code.
if git -C "$CWD" merge-base --is-ancestor "$HEAD_SHA" "origin/$BASE" 2>/dev/null; then
  # The ANCHOR: the point where this work REALLY entered the main line. It is the one
  # shown as evidence, because it is the only one the reader can go and double-check — the tip of the
  # work branch does not exist on main.
  ANCHOR="$(git -C "$CWD" rev-list --parents --ancestry-path "$HEAD_SHA..origin/$BASE" 2>/dev/null \
              | awk -v sha="$HEAD_SHA" '{ for (i = 2; i <= NF; i++) if ($i == sha) { print $1; exit } }')"
  # No merge between the two: the work entered by fast-forward, so the point is the SHA itself.
  [ -n "$ANCHOR" ] || ANCHOR="$HEAD_SHA"
  DONE_COMMIT="$ANCHOR"

  # THIS work's tag: the one sitting exactly on the anchor. Before, it looked for «the latest prerelease
  # tag from that point on», which with two pieces of work released in a row returns the OTHER one's number —
  # reproduced: A ships 1.4.0, B ships 1.5.0, A is redone and A's ticket got 1.5.0. That number
  # was then passed to the real release, and production shipped B's work with A's ticket.
  DONE_TAG="$(git -C "$CWD" tag --points-at "$ANCHOR" --list 'v*-*' --sort=-v:refname 2>/dev/null | head -1)"
  # The number can also sit on a DESCENDANT of the anchor inside $BASE: on the first run the
  # CHANGELOG commit entered after the entry point and the tag went on top of it. Looking for it only
  # on the anchor made it look missing, and the retry cut a second number for the same
  # work: two prerelease tags, two staging releases. Only a number of the SAME version
  # requested for this work (v1.4.0-*) is accepted, never one of another ticket released later.
  # First the number ASSIGNED to this work, then the lowest counter of the same version:
  # a higher counter is more likely another work released later on the same number.
  if [ -z "$DONE_TAG" ] && [ -n "$TAG" ]; then
    for candidate in $TAG $(git -C "$CWD" tag --merged "origin/$BASE" --list "${TAG%-*}-*" --sort=v:refname 2>/dev/null); do
      git -C "$CWD" rev-parse -q --verify "refs/tags/$candidate^{commit}" >/dev/null 2>&1 || continue
      if git -C "$CWD" merge-base --is-ancestor "$ANCHOR" "$candidate" 2>/dev/null; then
        DONE_TAG="$candidate"
        DONE_COMMIT="$(git -C "$CWD" rev-parse "$candidate^{commit}" 2>/dev/null || printf '%s' "$ANCHOR")"
        break
      fi
    done
  fi
  # CYSK-49: a retry may be assigned a later number after the approved code has shipped.
  # A local tag alone is not evidence that the remote received it.
  SHIPPED_STABLE=""
  if [ -z "$DONE_TAG" ]; then
    candidates="$(git -C "$CWD" tag --contains "$ANCHOR" --merged "origin/$BASE" --list 'v*' --sort=v:refname)" \
      || die 4 "cannot verify stable tags on origin/$BASE"
    while IFS= read -r candidate; do
      [[ "$candidate" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || continue
      ref="refs/tags/$candidate"
      remote="$(git -C "$CWD" ls-remote --refs origin "$ref")" || die 4 "cannot verify $candidate on origin"
      [ "${remote%%[[:space:]]*}" = "$(git -C "$CWD" rev-parse "$ref")" ] || continue
      SHIPPED_STABLE="$candidate"
      break
    done <<<"$candidates"
  fi
  echo "cyi:tickets-release-staging: gia' rilasciato — il codice approvato e' gia' dentro origin/$BASE, niente da unire."
  echo "  entrato con: $ANCHOR"
  if [ -n "$SHIPPED_STABLE" ]; then
    DONE_TAG="$SHIPPED_STABLE"
    DONE_COMMIT="$(git -C "$CWD" rev-parse "refs/tags/$DONE_TAG^{commit}")" || die 4 "cannot read $DONE_TAG"
    echo "  $DONE_TAG already contains the approved work, no new release needed."
  elif [ "$EXECUTE" = "true" ]; then
    WITH_LOG="$(fold_release_files "origin/$BASE" "chore(release): release files for ${TAG:-$DONE_TAG}")"
    changelog_gate "$WITH_LOG"
    manifest_gate "$WITH_LOG"
    if [ "$WITH_LOG" != "origin/$BASE" ]; then
      run git -C "$CWD" push origin "$WITH_LOG:refs/heads/$BASE"
      echo "  la voce di CHANGELOG mancava da $BASE ed e' stata spinta come $WITH_LOG"
      # The entry that just landed moved what production will promote, so the staging check must
      # run on THAT. Tags never move: the old one stays where it is and the package that
      # carries the entry takes the next counter of the SAME version.
      DONE_COMMIT="$WITH_LOG"
    fi

    # Where no staging channel exists nothing is cut: inventing a number here
    # would mean writing on the ticket a release nobody ever made.
    TAGGED_COMMIT="$( [ -n "$DONE_TAG" ] && git -C "$CWD" rev-parse "$DONE_TAG^{commit}" 2>/dev/null || printf '' )"
    if [ "$GUARD_CHANNEL" != "none" ] && { [ -z "$DONE_TAG" ] || [ "$DONE_COMMIT" != "$TAGGED_COMMIT" ]; }; then
      NEW_TAG="$(next_free_prerelease "$TAG" "$CWD")" \
        || die 2 "non riesco a ricavare un numero libero da \"$TAG\": deve finire con un contatore numerico"
      is_safe_tag "$NEW_TAG" && is_prerelease_tag "$NEW_TAG" \
        || die 2 "il numero ricavato da \"$TAG\" non e' utilizzabile: \"$NEW_TAG\""
      # On the entry point, never on the work branch tip: that tip is not inside $BASE, and
      # a tag on it would test code different from what production will promote.
      run git -C "$CWD" tag "$NEW_TAG" "$DONE_COMMIT"
      run git -C "$CWD" push origin "$NEW_TAG"
      DONE_TAG="$NEW_TAG"
    fi
  else
    echo "[anteprima] porterei CHANGELOG.md dentro $BASE se manca,"
    if [ "$GUARD_CHANNEL" = "none" ]; then
      echo "[anteprima] e non taglierei nessun numero: qui un canale di prova non esiste"
    elif [ -n "$DONE_TAG" ]; then
      echo "[anteprima] e il numero e' gia' su $ANCHOR: $DONE_TAG (uno nuovo solo se la voce entra ora)"
    else
      echo "[anteprima] e taglierei $TAG sul punto d'ingresso, non sulla punta del ramo"
    fi
  fi
  echo "cyi:tickets-release-staging: EVIDENCE"
  echo "  commit: $(git -C "$CWD" rev-parse "$DONE_COMMIT^{commit}" 2>/dev/null || printf '%s' "$DONE_COMMIT")"
  echo "  base:   origin/$BASE (contiene il codice approvato)"
  echo "  tag:    ${DONE_TAG:-<nessuno>}"
  echo "  files changed vs base:"
  git -C "$CWD" show --stat --oneline "$DONE_COMMIT" 2>/dev/null | sed 's/^/    /'
  if [ -n "$SHIPPED_STABLE" ]; then
    echo "cyi:tickets-release-staging: done (already released). Verify the production workflow for $SHIPPED_STABLE."
  else
    echo "cyi:tickets-release-staging: done (already released). Next: verify staging is green, then cyi:tickets-release-production."
  fi
  exit 0
fi

# Four outcomes, three behaviours. The human stop is upstream (autopilot_approved_at):
# here there is only the gate a person cannot verify by eye.
GATE="$(pr_gate "$BRANCH" "$CWD")"
case "$GATE" in
  red)
    die 3 "i controlli sulla proposta $BRANCH non sono verdi (rossi, ancora in corso, o proposta non unibile): non si rilascia.\n  Il rimedio e' rilanciare la CI e farla passare, NON approvare la proposta: da qui l'approvazione non conta piu' — la fermata umana e' gia' avvenuta in CloseYourIt.\n  Cosa guardare: gh pr checks $BRANCH"
    ;;
  unknown)
    # It is NOT red: it is the absence of an answer. It asks for a retry, not a person — and so
    # it has its own exit, which the caller reports as `causa: "unreachable"` instead of «work rejected».
    die 4 "non sono riuscito a leggere i controlli della proposta $BRANCH: GitHub non ha risposto, oppure i controlli attesi non risultano ancora partiti.\n  Non e' un giudizio sul lavoro: si riprova piu' tardi. Nessuna decisione da prendere."
    ;;
  unverified)
    echo "cyi:tickets-release-staging: ATTENZIONE — nessun controllo automatico ha verificato questo codice (questo repository non ne ha). Si rilascia, ma non e' verde."
    ;;
  merged)
    # Already merged and not caught by the «already released» branch above: the approved code
    # is not the last one in, or GitHub and the local copy disagree. Never merge twice.
    die 3 "la proposta $BRANCH risulta gia' unita su GitHub ma il commit approvato $HEAD_SHA non e' dentro origin/$BASE: non unisco una seconda volta.\n  Cosa guardare: gh pr view $BRANCH --json state,mergeCommit"
    ;;
esac

# Is the code I am about to merge still the one that was approved?
#
# Ask GITHUB, not the copy on disk: that one is never realigned — the local branch is born
# once and from then on only this machine moves it, never the fixes arriving from the site — so
# it would always answer yes, even when the reviewer corrected a line on the site.
#
# The check runs in dry-run too, BEFORE touching anything: reading green in dry-run and then
# failing on the real execution would be the worst way to find out.
PR_TIP="$(pr_head_oid "$BRANCH" "$CWD")"
if [ -z "$PR_TIP" ]; then
  die 4 "non sono riuscito a leggere la punta della proposta $BRANCH da GitHub.\n  Non e' un giudizio sul lavoro, e non e' «il codice e' cambiato»: si riprova piu' tardi. Nessuna decisione da prendere."
fi
if [ "$PR_TIP" != "$HEAD_SHA" ]; then
  die 3 "il codice e' cambiato dopo la tua approvazione: non unisco niente e non pubblico niente.\n  approvato: $HEAD_SHA\n  adesso:    $PR_TIP\n  Guarda il codice nuovo e decidi se approvarlo: la decisione torna a te, non a questa procedura."
fi
echo "cyi:tickets-release-staging: il codice e' ancora quello approvato ($HEAD_SHA)"

CHANNEL="$(staging_channel "$CWD")"
echo "cyi:tickets-release-staging: ticket=$TICKET branch=$BRANCH head=$HEAD_SHA tag=${TAG:-<nessuno>} canale=$CHANNEL execute=$EXECUTE"
case "$CHANNEL" in
  deploy) echo "  -> il tag di prova mette in linea l'ambiente di prova (GitHub Actions)." ;;
  beta)   echo "  -> il tag di prova apre il canale beta (nessuna messa in linea)." ;;
  none)   echo "  -> qui un canale di prova NON esiste: si unisce al ramo principale e basta, nessun tag." ;;
esac

# 1. Reconcile origin/main (concurrent tickets push main).
#
# NO WORKING TREE IS TOUCHED — and that is the whole point. The obvious `git checkout main` cannot work
# in this layout: the CloseYourIt agent host keeps a reference clone (repositories/<owner>/<repo>) with `main` checked
# out and a per-ticket worktree pinned to `ticket/<CODE>`, and git refuses to check out one branch in two
# worktrees. Detaching on origin/main in the ticket worktree looked like the way out, but it is not: the
# sandbox binds READ-ONLY every path whose name is `config` — meant for `.git/config` and `.gitconfig`,
# it matches by name, so a Rails app's own `config/` directory is caught too. `checkout --detach` then
# updates every file EXCEPT the ones under `config/`, exits non-zero halfway and leaves the worktree on a
# detached HEAD with a tree that matches neither branch. It is not recoverable from inside the sandbox
# and it made cyi:tickets-release-staging structurally unable to release any Rails repository.
#
# So the merge is built with plumbing, in the object database only: `merge-tree --write-tree` computes
# the merged tree without an index or a working tree, `commit-tree` turns it into a real merge commit
# (two parents = no fast-forward, by construction), and an explicit refspec publishes it. Nothing is
# checked out, HEAD never moves, no file under `config/` is ever written — so no sandbox bind can
# interfere. The push stays an ordinary non-forced update that the server accepts or rejects on its own
# terms if another ticket landed on main between our fetch and now. (origin was already fetched above,
# together with the git identity the merge commit needs.)

# 2. Merge the approved ticket branch cleanly (never force; stop on conflict).
#    merge-tree exits non-zero on conflict and prints the conflicted paths — there is nothing to abort,
#    because nothing was ever applied anywhere.
MERGE=""
if [ "$EXECUTE" = "true" ]; then
  # Merge THE APPROVED VERSION, not «the branch». They are two different things every time the
  # branch moved after approval, and that is exactly the case this guards against.
  #
  # The copy on disk may not have that commit: we just read the tip from GitHub, not from
  # here. If it is missing, fetch it with a targeted fetch — not a generic fetch, which would bring
  # in other things too — and if it is still missing stop, instead of merging something else.
  if ! git -C "$CWD" cat-file -e "$HEAD_SHA^{commit}" 2>/dev/null; then
    run git -C "$CWD" fetch origin "refs/heads/${BRANCH}"
    git -C "$CWD" cat-file -e "$HEAD_SHA^{commit}" 2>/dev/null \
      || die 3 "il commit approvato $HEAD_SHA non esiste in questo repository, nemmeno dopo averlo chiesto a origin.\n  Non unisco altro al suo posto."
  fi

  # The base as it was before the merge: after the push origin/$BASE is the merge itself, and the evidence
  # diffed against it came out empty.
  BASE_BEFORE="$(git -C "$CWD" rev-parse "origin/$BASE")"
  TREE="$(git -C "$CWD" merge-tree --write-tree "origin/$BASE" "$HEAD_SHA")" \
    || die 1 "merge conflict on $BRANCH into $BASE — resolve manually, not forcing"
  MERGE="$(git -C "$CWD" commit-tree "$TREE" -p "origin/$BASE" -p "$HEAD_SHA" -m "Merge $BRANCH (ticket $TICKET)")" \
    || die 1 "could not create the merge commit for $BRANCH into $BASE"
  echo "cyi:tickets-release-staging: merge commit $MERGE (tree $TREE, da $HEAD_SHA)"
else
  echo "[dry-run] git -C $CWD merge-tree --write-tree origin/$BASE $HEAD_SHA (fails on conflict)"
  echo "[dry-run] git -C $CWD commit-tree <tree> -p origin/$BASE -p $HEAD_SHA -m \"Merge $BRANCH (ticket $TICKET)\""
fi

# 2b. Carry the release files written in the worktree into the release (see fold_release_files).
if [ "$EXECUTE" = "true" ]; then
  MERGE="$(fold_release_files "$MERGE" "chore(release): $TAG")"
  changelog_gate "$MERGE"
  manifest_gate "$MERGE"
else
  # In dry-run the release commit does not exist, but the answer can be given anyway: fold the
  # worktree CHANGELOG onto origin/$BASE and look at THAT. `fold_release_files` writes only
  # into the object database and moves no ref, so nothing happens here — and the agent finds out
  # that the line is missing now, not after running everything and asking to execute.
  PREVIEW="$(fold_release_files "origin/$BASE" "dry-run: release files for $TAG")"
  changelog_gate "$PREVIEW"
  manifest_gate "$PREVIEW"
fi

# 3. Push the merge to main (normal, never --force). A non-fast-forward is REJECTED by the remote, which
#    is exactly the safety we want when another ticket pushed main between our fetch and now.
run git -C "$CWD" push origin "${MERGE:-<merge>}:refs/heads/$BASE"

# 4. The prerelease tag is created ONLY where a staging channel exists. Elsewhere it opened no
#    staging: it published to everyone, or moved the bookmark the machines follow, or did nothing
#    without failing. Here we just merge.
if [ "$CHANNEL" = "none" ]; then
  echo "cyi:tickets-release-staging: nessun tag — su questo repository un canale di prova non esiste."
else
  # Another ticket may already hold this counter. Never move its tag.
  FREE_TAG="$(next_free_prerelease "$TAG" "$CWD")" || die 2 "cannot find a free prerelease counter for $TAG"
  is_safe_tag "$FREE_TAG" && is_prerelease_tag "$FREE_TAG" || die 2 "invalid prerelease tag: $FREE_TAG"
  if [ "$FREE_TAG" != "$TAG" ]; then
    echo "$TAG is already taken, using $FREE_TAG"
    TAG="$FREE_TAG"
  fi
  run git -C "$CWD" tag "$TAG" "${MERGE:-<merge>}"
  run git -C "$CWD" push origin "$TAG"
fi

# 4b. The staging check. The procedure NO LONGER declares «tested»: it goes and looks at the check
#     started on this code and reports what it saw. Only on a real execution: in dry-run there is no pushed
#     commit a check could have started on, and looking at another one would tell about work
#     that is not this one.
PROOF=""
if [ "$EXECUTE" = "true" ]; then
  PROOF="$(staging_proof "${MERGE}" "$CWD")"; PROOF_STATUS=$?
  [ -n "$PROOF" ] && echo "cyi:tickets-release-staging: $PROOF"
  case "$PROOF_STATUS" in
    0) : ;;
    3) die 3 "il controllo automatico su questo codice non e' passato: ${PROOF:-nessun dettaglio}.\n  La lavorazione si ferma e chiede a una persona: il codice e' unito, il rilascio no." ;;
    # The check started NOW, on the tag just pushed: looking at it right away almost always
    # finds it running, and exiting 4 here made the session close with «retry later» after the
    # release had already been made — the first run never concluded, and the retry started over.
    # The release is done: say what was seen and conclude. Watching the outcome is up to the
    # server, which opens production only once it has seen the code land.
    4) PROOF="staging-proof: controllo automatico non ancora leggibile (in corso o servizio muto): lo osserva il server"
       echo "cyi:tickets-release-staging: $PROOF" ;;
    *) die 4 "esito inatteso dal lettore del controllo automatico: $PROOF_STATUS" ;;
  esac
fi

# 5. Record on the ticket (the Projects::Release row is created by the CI deploy job, not here).
run "$(cyi_bin)" tickets comment "$TICKET" -p "$PROJECT" --body "Staging release $TAG pushed (branch $BRANCH merged to $BASE). CI deploys staging; awaiting green."

# 6. Print the evidence, so the report can carry facts instead of a claim.
#
# The cross-review judges the phase from its final report alone, and rejects one that says only what was
# decided ("released, tag X") without anything checkable behind it — rightly: a release is exactly where
# a summary must be verifiable. A release phase has no test run of its own to show, so the evidence is
# what the repository can confirm: which commit, which files it carries relative to the base, and the
# state of the checks that gated it. Printed here rather than left to the agent's memory, so what ends
# up in the report is what actually happened.
if [ "$EXECUTE" = "true" ]; then
  echo "cyi:tickets-release-staging: EVIDENCE"
  echo "  commit: $MERGE"
  echo "  base:   origin/$BASE"
  echo "  tag:    ${TAG:-<nessuno: qui un canale di prova non esiste>}"
  echo "  ${PROOF:-staging-proof: (non letta)}"
  echo "  files changed vs base:"
  git -C "$CWD" diff --stat "$BASE_BEFORE" "$MERGE" 2>/dev/null | sed 's/^/    /'
  echo "  checks on the released branch:"
  ( cd "$CWD" && gh pr checks "$BRANCH" 2>/dev/null | sed 's/^/    /' ) || echo "    (no PR checks readable)"
fi

echo "cyi:tickets-release-staging: done ($([ "$EXECUTE" = true ] && echo executed || echo dry-run)). Next: verify staging is green, then cyi:tickets-release-production."
