#!/usr/bin/env bash
# release.sh — cut the PRODUCTION release for a ticket. Production = a STABLE tag vX.Y.Z (no dash) on
# the SAME commit that went green in staging. For a Kamal repo that stable tag runs staging redeploy
# -> check-changelog -> a MANUAL GitHub-Environment approval (`test`) -> deploy-production -> smoke.
# For an artifact repo it publishes the stable channel. No merge here (staging already merged to main).
#
# SAFETY: dry-run by DEFAULT — prints the plan and touches nothing. Pass --execute to act. Never
# force-pushes, never deploys locally. The stable tag does NOT auto-ship: a human still approves prod.
#
# Usage:
#   release.sh --ticket CODE --project KEY --tag vX.Y.Z --sha COMMIT \
#     [--cwd DIR] [--base main] [--execute]
# Exit: 0 ok/planned · 2 bad input/guard · 3 precondition not met (commit not on the base / no changelog /
#   manifest version different from the tag) · 1 git failed.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

TICKET="" PROJECT="" TAG="" SHA="" CWD="$(pwd)" BASE="main" EXECUTE="false"
while [ $# -gt 0 ]; do
  case "$1" in
    --ticket) TICKET="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --sha) SHA="$2"; shift 2 ;;
    --cwd) CWD="$2"; shift 2 ;;
    --base) BASE="$2"; shift 2 ;;
    --execute) EXECUTE="true"; shift ;;
    *) echo "release: unknown arg: $1" >&2; exit 2 ;;
  esac
done

# CYSK-3 — `printf %b`, not `echo`: `echo` does not interpret `\n`, so every message written on several
# lines came out squashed onto one with the `\n` printed literally. Those are exactly the messages that
# must explain what is missing and how to write it — the part the reader needs to fix things.
die() { printf '%b\n' "release: $2" >&2; exit "$1"; }
run() { if [ "$EXECUTE" = "true" ]; then "$@" || die 1 "command failed: $*"; else echo "[dry-run] $*"; fi; }

# CYSK-40 — the stable tag marks a commit of `main` and nowhere else. `--base` stays for compatibility,
# but any other value is refused before anything is read from origin.
[ "$BASE" = "main" ] || die 2 "--base must be main, got \"$BASE\": production is cut from main and nowhere else"

# Guards.
[ -n "$TICKET" ] && [ -n "$PROJECT" ] && [ -n "$TAG" ] || die 2 "missing --ticket/--project/--tag"
is_safe_tag "$TAG" || die 2 "unsafe tag: \"$TAG\""
is_stable_tag "$TAG" || die 2 "production needs a STABLE tag (vX.Y.Z, no dash), got \"$TAG\" — use cyi:tickets-release-staging for a prerelease"

# CYSK-7 — the point to publish is RECEIVED, not chosen here. Before, without `--sha`, this script
# took «whatever is now at the tip of the shared work»: between the end of the staging test and the
# start of publishing, minutes or hours pass, and other tickets' work gets in between. That work
# shipped to production without anyone having tested or seen it. Whoever arrives late now
# slides into the next version, on their own.
#
# Forty lowercase hex digits, and NEVER passed through `rev-parse`: an abbreviation would resolve and
# pass, and then the hash would stop being a proof of identity.
case "$SHA" in
  "") die 2 "manca --sha: questo script non sceglie piu' da solo cosa pubblicare.\n  Passa la sigla del commit sigillato quando la versione e' stata chiusa (40 esadecimali minuscoli).\n  Senza, non si pubblica niente: e' l'unico modo di sapere che esce cio' che e' stato provato." ;;
  *[!0-9a-f]*) die 2 "--sha non e' una sigla di commit: \"$SHA\"" ;;
esac
[ "${#SHA}" -eq 40 ] || die 2 "--sha deve avere 40 caratteri, ne ha ${#SHA}: un abbreviato non identifica niente"

# If the commit to tag carries a CHANGELOG.md, the entry is mandatory (the CI check-changelog job
# demands it). If it does not, nothing is asked: the question is about the repository, not its type.
KIND="$(repo_kind "$CWD")"
VERSION="${TAG#v}"

# CYSK-7 — the fetch does NOT go through `run`: in dry-run `run` prints and does not execute, so the
# dry-run decided on stale remote refs and could say something different from the real execution.
# Reading is not mutating: always read.
git -C "$CWD" fetch origin --tags --quiet || die 1 "non sono riuscito ad aggiornarmi da origin"

TARGET="$SHA"

# The only local check that makes sense: the received point must already be part of the shared work.
# A stable tag on a commit outside $BASE would publish code that is not on the main line.
#
# A prerelease on top is NOT required: six projects out of eight never cut one, by choice.
# Requiring it would mean that on those six production never starts again, ever.
git -C "$CWD" merge-base --is-ancestor "$SHA" "origin/$BASE" 2>/dev/null \
  || die 3 "il commit $SHA non fa parte di origin/$BASE: non pubblico niente.\n  Niente e' stato taggato ne' spinto: ci si ferma prima della parte irreversibile.\n  O il rilascio di prova non e' mai stato unito, oppure la sigla ricevuta e' di un altro lavoro."

# Already released? Before anything else, and before the CHANGELOG gate: if the stable tag already exists,
# the release HAPPENED and the CI validated it back then — asking now whether the changelog is fine is a
# question about a past fact, and the answer would change nothing. It is needed because a phase can be
# re-dispatched after its result was discarded further downstream: without this, `git tag` would fail
# with "already exists" and a real release would count as failed forever.
#
# A stable tag NEVER moves. If it points elsewhere, just stop: two different contents with the
# same version number are a human decision, not something a script fixes on its own.
EXISTING="$(tag_commit "$TAG" "$CWD")"
if [ -n "$EXISTING" ]; then
  echo "cyi:tickets-release-production: già rilasciato — il tag $TAG esiste su $EXISTING."
  if [ "$EXISTING" != "$SHA" ]; then
    echo "  nota: questa lavorazione puntava a $SHA. Il tag NON viene toccato; se le due versioni"
    echo "  differiscono per contenuto è una cosa da guardare a mano."
  fi
  run git -C "$CWD" push origin "$TAG"   # idempotent: aligns origin if the tag was only local
  echo "cyi:tickets-release-production: EVIDENCE"
  echo "  commit: $EXISTING"
  echo "  tag:    $TAG (preesistente, non ricreato)"
  echo "  files:"
  git -C "$CWD" show --stat --oneline "$EXISTING" 2>/dev/null | sed 's/^/    /'
  echo "cyi:tickets-release-production: done (already released)."
  exit 0
fi

# CHANGELOG gate, on the resolved TARGET (see changelog_has_version): the entry must exist on the exact
# commit the stable tag will mark, because that is what the CI reads.
#
# CYSK-3 — the question is asked of the REPOSITORY, not of the repository type, and it is asked HERE: after
# the «already released» shortcut and BEFORE the tag, the last moment when nothing irreversible
# has happened yet. A pushed tag cannot be taken back.
CHANGELOG_STATE="assente (nessuna voce richiesta)"
if changelog_present "$TARGET" "$CWD"; then
  CHANGELOG_STATE="## [$VERSION] presente su $TARGET"
  if ! changelog_has_version "$TARGET" "$VERSION" "$CWD"; then
    die 3 "CHANGELOG.md at $TARGET has no '## [$VERSION]' entry — production release would fail check-changelog.\n  Nothing has been tagged or pushed: this stops before the irreversible part.\n  Add this heading on $BASE, at the start of a line, exactly as written:\n\n    ## [$VERSION]\n\n  then re-run: the tag must land on a commit that already carries it."
  fi
fi

# CYSK-31 — the same question, at the same moment, about the package manifest. A repository that
# distributes a plugin declares its version twice: in the CHANGELOG, written by humans, and
# in `.claude-plugin/plugin.json`, read by the machine that installs it. Only the first was asked here,
# and for two releases the tag landed on a commit still declaring the previous version: publishing
# stopped AFTERWARDS, on the manifest-vs-tag comparison, when the tag was already pushed and
# this work had already said «released». The machines kept cloning the old one.
MANIFEST_STATE="assente (nessuna versione da confrontare)"
if manifest_present "$TARGET" "$CWD"; then
  MANIFEST_VERSION="$(manifest_version "$TARGET" "$CWD" || true)"
  MANIFEST_STATE="${MANIFEST_VERSION:-nessuna versione dichiarata} su $TARGET"
  if ! manifest_matches "$TARGET" "$VERSION" "$CWD"; then
    die 3 "il manifesto .claude-plugin/plugin.json su $TARGET dichiara \"${MANIFEST_VERSION:-nessuna versione}\", non $VERSION.\n  Niente e' stato taggato ne' spinto: ci si ferma prima della parte irreversibile.\n  Porta la versione del manifesto a $VERSION su $BASE, nello stesso commit della voce di CHANGELOG,\n  poi ripeti: il tag deve cadere su un commit che si dichiara gia' $VERSION.\n  Un tag su un manifesto indietro viene creato lo stesso e poi non pubblica niente: chi installa il\n  pacchetto resta fermo alla versione precedente senza che nessuno se ne accorga."
  fi
fi

echo "cyi:tickets-release-production: ticket=$TICKET tag=$TAG target=$TARGET repo-kind=$KIND execute=$EXECUTE"
[ "$KIND" = "kamal" ] && echo "  -> Kamal repo: stable tag runs staging->[manual 'test' approval]->PRODUCTION. NOT auto-shipped." \
  || echo "  -> artifact repo: stable tag publishes the STABLE channel (no deploy)."

# Create + push the stable tag on the released commit.
run git -C "$CWD" tag "$TAG" "$TARGET"
run git -C "$CWD" push origin "$TAG"

# Record on the ticket.
run "$(cyi_bin)" tickets comment "$TICKET" -p "$PROJECT" --body "Production tag $TAG pushed on $TARGET. CI runs the prod chain; a human still approves the 'test' environment before production ships."

# Evidence of what is claimed: the cross-review rejects a report that asserts an outcome
# with nothing verifiable behind it, and on a release it is right to.
if [ "$EXECUTE" = "true" ]; then
  echo "cyi:tickets-release-production: EVIDENCE"
  echo "  commit: $(git -C "$CWD" rev-list -n1 "$TARGET" 2>/dev/null)"
  echo "  tag:    $TAG"
  echo "  from:   $SHA (sigla ricevuta, non scelta qui)"
  # CYSK-3 — a missing CHANGELOG is DECLARED: if it shows up nowhere, a repository that should have
  # had the entry and lacks it is indistinguishable from one that does not need it.
  echo "  changelog: $CHANGELOG_STATE"
  # CYSK-31 — the manifest is declared like the CHANGELOG: a package that should have carried one
  # and does not is otherwise indistinguishable from a repository that has none.
  echo "  manifest: $MANIFEST_STATE"
  echo "  files:"
  git -C "$CWD" show --stat --oneline "$TARGET" 2>/dev/null | sed 's/^/    /'
fi

echo "cyi:tickets-release-production: done ($([ "$EXECUTE" = true ] && echo executed || echo dry-run)). A human must approve the 'test' environment in GitHub Actions before production deploys."
