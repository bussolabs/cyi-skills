#!/usr/bin/env bash
# release.sh <REPO_ABS> <vX.Y.Z> [--check]
#
# Release mechanics. This script does NOT pick the version LEVEL (major/minor/patch): the caller
# does, reading `git log <last-tag>..<base>` against the project's versioning rules (SemVer by
# default). Here the machine does what it does better than a person: check that there really is
# something to publish, and not get the steps wrong.
#
# `--check` runs every check without writing anything: no file, no commit, no tag, no merge.
#
# Supports Keep a Changelog only: CHANGELOG.md with a `## [Unreleased]` section, which becomes
# `## [X.Y.Z] - <date>`. Commits only CHANGELOG.md and the version files it knows; it warns about
# version files it does not know (Cargo.toml, pyproject.toml, ...), which stay as they are.
#
# No deploy from here: the release commit goes to the base branch and the tag triggers the
# project's CI (GitHub Actions), the real gate (full suite, scan, lint), which deploys only
# afterwards. Never deploy locally, never `--force`, never reuse a tag.
#
# ENV:
#   AUTOPILOT_BASE_BRANCH  branch to release (default: origin's default branch, else main)
set -uo pipefail

# Read before lib.sh, which defaults it to main.
BASE_FROM_ENV="${AUTOPILOT_BASE_BRANCH:-}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
. "$SCRIPT_DIR/lib.sh"

CHECK=0
REPO=""
VER=""
for arg in "$@"; do
  case "$arg" in
    --check) CHECK=1 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) if [ -z "$REPO" ]; then REPO="$arg"; elif [ -z "$VER" ]; then VER="$arg"; fi ;;
  esac
done

say(){ printf '%s\n' "$*"; }
rifiuta(){ printf 'RILASCIO NO: %s\n' "$*" >&2; exit 1; }
errore(){ printf 'ERRORE: %s\n' "$*" >&2; exit 2; }

[ -n "$REPO" ] && [ -n "$VER" ] || errore "uso: release.sh <REPO_ABS> <vX.Y.Z> [--check]"
git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1 || errore "$REPO non e' un repository git"

if [ -n "$BASE_FROM_ENV" ]; then
  BASE="$BASE_FROM_ENV"
else
  BASE="$(git -C "$REPO" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null)"
  BASE="${BASE#origin/}"
  [ -n "$BASE" ] || BASE=main
fi

# --- controlli, in ordine di quanto costa scoprirli tardi ---------------------------------------

# La forma del tag non e' estetica: e' cio' che la CI intercetta per deployare.
printf '%s' "$VER" | grep -qE '^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$' \
  || rifiuta "versione '$VER' malformata: serve vX.Y.Z (semver, prefisso v obbligatorio)"

BRANCH="$(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null)"
[ "$BRANCH" = "$BASE" ] || rifiuta "sei su '$BRANCH', il rilascio si fa da '$BASE' (AUTOPILOT_BASE_BRANCH per un altro branch)"

# Untracked local agent state under .claude/ is tolerated: the release stages only the files it
# writes, so it never ends up in the release commit.
DIRTY="$(git -C "$REPO" status --porcelain 2>/dev/null | grep -v '^?? \.claude/')"
[ -z "$DIRTY" ] || rifiuta "ci sono modifiche non committate:
$DIRTY"

if [ "$CHECK" -eq 1 ]; then
  origin_reconcile "$REPO" "" "$BASE" --check; RECONCILE=$?
else
  origin_reconcile "$REPO" "" "$BASE"; RECONCILE=$?
fi
ORIGIN_NOTE=""
case "$RECONCILE" in
  1) rifiuta "origin/$BASE ha $ORIGIN_AHEAD commit in piu' e il merge va in conflitto (merge annullato, niente scritto): allinea $BASE a mano, poi riprova" ;;
  3) ORIGIN_NOTE="origin/$BASE ha $ORIGIN_AHEAD commit in piu': questo git non sa provare il merge senza farlo, lo fara' il rilascio" ;;
esac
if [ "$RECONCILE" -eq 0 ] && [ "$CHECK" -eq 1 ] && [ "${ORIGIN_AHEAD:-0}" -gt 0 ]; then
  ORIGIN_NOTE="origin/$BASE ha $ORIGIN_AHEAD commit in piu': il rilascio li mergera' (nessun conflitto)"
fi

git -C "$REPO" rev-parse "$VER" >/dev/null 2>&1 && rifiuta "il tag $VER esiste già in locale: un tag pubblicato non si riusa, passa al successivo"
if git -C "$REPO" ls-remote --tags origin "refs/tags/$VER" 2>/dev/null | grep -q .; then
  rifiuta "il tag $VER esiste già su origin: un tag pubblicato non si riusa, passa al successivo"
fi

LAST_TAG="$(git -C "$REPO" describe --tags --abbrev=0 --match 'v*' 2>/dev/null)"
if [ -n "$LAST_TAG" ]; then
  NEW_COMMITS="$(git -C "$REPO" rev-list --count "$LAST_TAG..$BASE" 2>/dev/null || echo 0)"
  # La soglia dei mergiati puo' scattare su un log stantio: senza questo controllo si taggherebbe
  # una versione identica alla precedente e si annuncerebbe al cliente un rilascio a vuoto.
  [ "${NEW_COMMITS:-0}" -gt 0 ] || rifiuta "niente da rilasciare: nessun commit dopo $LAST_TAG"
else
  NEW_COMMITS="$(git -C "$REPO" rev-list --count "$BASE" 2>/dev/null || echo 0)"
  LAST_TAG="(nessun tag precedente)"
fi

# --- CHANGELOG ----------------------------------------------------------------------------------
CL="$REPO/CHANGELOG.md"
NUM="${VER#v}"
if [ -f "$CL" ]; then
  grep -qE '^## \[Unreleased\]' "$CL" || rifiuta "CHANGELOG.md senza sezione [Unreleased] (lo script supporta solo Keep a Changelog)"
  UNREL="$(awk '/^## \[Unreleased\]/ { f = 1; next } /^## \[/ { f = 0 } f' "$CL")"
  printf '%s\n' "$UNREL" | grep -qE '^[-*] ' || rifiuta "[Unreleased] non ha nessuna voce: senza sezione versionata la CI fallisce"
  # Un blocco marcato come incompleto vuol dire lavoro di qualcun altro non pronto: taggare lo
  # spedirebbe al cliente a meta'.
  printf '%s\n' "$UNREL" | grep -qiE '^#+ *(da fare|todo|non pronto)' \
    && rifiuta "il CHANGELOG segnala lavoro non pronto sotto [Unreleased]: non si rilascia"
else
  rifiuta "manca CHANGELOG.md (lo script supporta solo Keep a Changelog con [Unreleased])"
fi

# --- version files ------------------------------------------------------------------------------
# known_version_files — repo-relative paths of the files this script bumps.
known_version_files(){
  local f
  for f in package.json .claude-plugin/plugin.json; do
    [ -f "$REPO/$f" ] || continue
    grep -qE '"version"[[:space:]]*:' "$REPO/$f" || continue
    # 0.0.0 is a placeholder: some projects take the real version from the tag and test for it.
    grep -qE '"version"[[:space:]]*:[[:space:]]*"0\.0\.0"' "$REPO/$f" && continue
    printf '%s\n' "$f"
  done
  [ -f "$REPO/pubspec.yaml" ] && grep -qE '^version: [0-9]+\.[0-9]+\.[0-9]+' "$REPO/pubspec.yaml" \
    && printf '%s\n' pubspec.yaml
  for f in "$REPO"/src/version.ts "$REPO"/lib/src/version.dart \
           "$REPO"/lib/*/version.rb "$REPO"/lib/*/*/version.rb "$REPO"/src/*/_version.py; do
    [ -f "$f" ] && printf '%s\n' "${f#"$REPO"/}"
  done
  return 0
}

# unknown_version_files — files that declare a version this script does not bump.
unknown_version_files(){
  local entry f re
  for entry in \
    'Cargo.toml|^version[[:space:]]*=[[:space:]]*"[0-9]' \
    'pyproject.toml|^version[[:space:]]*=[[:space:]]*"[0-9]' \
    'setup.cfg|^version[[:space:]]*=[[:space:]]*[0-9]' \
    "setup.py|version[[:space:]]*=[[:space:]]*[\"'][0-9]" \
    'composer.json|"version"[[:space:]]*:[[:space:]]*"[0-9]' \
    "build.gradle|^[[:space:]]*version[[:space:]]*=?[[:space:]]*[\"'][0-9]" \
    "build.gradle.kts|^[[:space:]]*version[[:space:]]*=[[:space:]]*\"[0-9]" \
    'pom.xml|<version>[0-9]' \
    'mix.exs|version:[[:space:]]*"[0-9]' \
    "Chart.yaml|^(app)?[vV]ersion:[[:space:]]*[\"']?[0-9]" \
    'VERSION|^v?[0-9]+\.[0-9]+\.[0-9]+'; do
    f="${entry%%|*}"; re="${entry#*|}"
    [ -f "$REPO/$f" ] && grep -qE "$re" "$REPO/$f" && printf '%s\n' "$f"
  done
  return 0
}

# Match only a project version declaration. Reject unfamiliar layouts before stamping the changelog.
version_constant(){
  node - "$REPO/$1" "$NUM" "$2" <<'NODE'
const fs = require('node:fs')
const [file, version, mode] = process.argv.slice(2)
const patterns = {
  'version.rb': /^\s*VERSION\s*=\s*/,
  '_version.py': /^\s*__version__(?:\s*:\s*str)?\s*=\s*/,
  'version.ts': /^\s*(?:export\s+)?const\s+(?:VERSION|SDK_VERSION|version|sdkVersion)(?:\s*:\s*string)?\s*=\s*/,
  'version.dart': /^\s*const\s+(?:String\s+)?(?:version|sdkVersion|closeYourItSdkVersion)\s*=\s*/,
}
const pattern = patterns[require('node:path').basename(file)]
const lines = fs.readFileSync(file, 'utf8').split('\n')
const matches = lines.flatMap((line, index) => {
  const declaration = pattern.exec(line)
  return declaration ? [{index, offset: declaration[0].length}] : []
})
const {index, offset} = matches[0] ?? {}
const literal = matches.length === 1 && /^(["'])(\d+\.\d+\.\d+)\1/.exec(lines[index].slice(offset))
if (!literal) {
  console.error(file + ': expected exactly one project version declaration with a quoted X.Y.Z value')
  process.exit(1)
}
if (mode === 'write') {
  const start = offset + 1
  lines[index] = lines[index].slice(0, start) + version + lines[index].slice(start + literal[2].length)
  fs.writeFileSync(file, lines.join('\n'))
}
NODE
}

KNOWN="$(known_version_files)"
UNKNOWN="$(unknown_version_files)"
if printf '%s\n' "$KNOWN" | grep -q '\.json$' && ! command -v node >/dev/null 2>&1; then
  rifiuta "serve node per aggiornare la versione nei file JSON"
fi

while IFS= read -r vf; do
  [ -n "$vf" ] || continue
  [ ! -L "$REPO/$vf" ] || rifiuta "cannot update a symbolic link: $vf"
  case "$vf" in
    *.json|pubspec.yaml) continue ;;
  esac
  command -v node >/dev/null 2>&1 || rifiuta "node is required to check $vf"
  version_constant "$vf" check || rifiuta "unsupported or ambiguous version in $vf"
done <<EOF
$KNOWN
EOF

say "Da rilasciare: $VER su $(basename "$REPO") ($BASE)"
say "  · $NEW_COMMITS commit dopo $LAST_TAG"
say "  · CHANGELOG: $(printf '%s\n' "$UNREL" | grep -cE '^[-*] ') voci sotto [Unreleased]"
[ -z "$ORIGIN_NOTE" ] || say "  · $ORIGIN_NOTE"
if [ -n "$KNOWN" ]; then
  say "  · file di versione che il rilascio aggiorna: $(printf '%s' "$KNOWN" | tr '\n' ' ')"
else
  say "  · nessun file di versione noto da aggiornare: la versione la dà solo il tag"
fi
if [ -n "$UNKNOWN" ]; then
  say "  ! ATTENZIONE: questi file dichiarano una versione che lo script NON aggiorna, restano vecchi: $(printf '%s' "$UNKNOWN" | tr '\n' ' ')"
  say "    alzali a mano e committali prima del rilascio, se il progetto li usa"
fi

# --- gate locale: solo gli strumenti che il progetto ha davvero ---------------------------------
gate(){
  local changed
  if [ -x "$REPO/bin/rubocop" ]; then
    # --diff-filter=d: un file cancellato dal rilascio fa fallire rubocop con «No such file».
    changed="$(git -C "$REPO" diff --name-only --diff-filter=d "$LAST_TAG..$BASE" -- '*.rb' 2>/dev/null | tr '\n' ' ')"
    if [ -n "${changed// /}" ]; then
      say "  · rubocop sui file cambiati"
      # shellcheck disable=SC2086
      ( cd "$REPO" && ./bin/rubocop --force-exclusion $changed >/dev/null 2>&1 ) || return 1
    fi
  fi
  if [ -f "$REPO/package.json" ] && command -v pnpm >/dev/null 2>&1 \
     && node -e 'process.exit(require(process.argv[1]).scripts?.lint ? 0 : 1)' "$REPO/package.json" 2>/dev/null; then
    say "  · pnpm lint"
    ( cd "$REPO" && pnpm lint >/dev/null 2>&1 ) || return 1
  fi
  if [ -f "$REPO/pubspec.yaml" ] && command -v dart >/dev/null 2>&1; then
    say "  · dart analyze"
    ( cd "$REPO" && dart analyze >/dev/null 2>&1 ) || return 1
  fi
  return 0
}
gate || rifiuta "il gate locale e' rosso: correggi prima di taggare (la CI fallirebbe comunque)"

if [ "$CHECK" -eq 1 ]; then
  say "CONTROLLO OK: $VER e' pronto. Niente e' stato scritto."
  exit 0
fi

# --- da qui in poi si scrive --------------------------------------------------------------------

# Keep a Changelog: [Unreleased] resta in cima e vuoto, le sue voci passano sotto la versione nuova.
TODAY="$(date '+%Y-%m-%d')"
awk -v ver="$NUM" -v today="$TODAY" '
  /^## \[Unreleased\]/ && !done { print; print ""; printf "## [%s] - %s\n", ver, today; done = 1; next }
  { print }
' "$CL" >"$CL.tmp" && mv "$CL.tmp" "$CL"

# Bump the hardcoded constants: the tag alone is not enough where the version is also in the code.
bump_file(){ # <repo-relative path>
  local f="$REPO/$1"
  case "$1" in
    *.json)
      node -e '
        const fs = require("node:fs");
        const [file, version] = process.argv.slice(1);
        const raw = fs.readFileSync(file, "utf8");
        fs.writeFileSync(file, raw.replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`));
      ' "$f" "$NUM" || rifiuta "bump di $1 fallito: niente committato, ripristina con 'git -C $REPO checkout -- .'" ;;
    pubspec.yaml)
      # Stores reject a build number already uploaded, so the `+N` goes up by one as well.
      NUM="$NUM" perl -pi -e 's/^version: \d+\.\d+\.\d+(?:\+(\d+))?/"version: $ENV{NUM}" . (defined $1 ? "+" . ($1 + 1) : "")/e' "$f" ;;
    *)
      version_constant "$1" write || rifiuta "could not update the project version in $1" ;;
  esac
  say "  · versione aggiornata in $1"
}
while IFS= read -r vf; do
  [ -n "$vf" ] && bump_file "$vf"
done <<EOF
$KNOWN
EOF

# Only the files the release writes: untracked or unrelated files never enter the release commit.
# shellcheck disable=SC2086
git -C "$REPO" add -- CHANGELOG.md $KNOWN
git -C "$REPO" commit --quiet -m "Release $VER" || rifiuta "il commit di rilascio non e' riuscito"
git -C "$REPO" tag -a "$VER" -m "$VER" || rifiuta "il tag non e' stato creato"

# Never --force: if the branch push fails, the tag is still local and can be fixed. A protected
# branch rejects this push: the release commit then has to go through the project's own flow.
if ! git -C "$REPO" push origin "$BASE" >/dev/null 2>&1; then
  git -C "$REPO" tag -d "$VER" >/dev/null 2>&1
  rifiuta "push di $BASE fallito (branch protetto?): tag locale rimosso, niente e' stato pubblicato; il commit 'Release $VER' resta in locale"
fi
git -C "$REPO" push origin "$VER" >/dev/null 2>&1 \
  || rifiuta "il branch e' andato ma il push del tag no: ripeti 'git push origin $VER'"

say "RILASCIATO: $VER"
say "  · la CI e' il gate: se fallisce, non deploya. Segui con:"
say "      gh run watch --repo \$(git -C \"$REPO\" remote get-url origin | sed -E 's#.*[:/]([^/]+/[^/]+?)(\\.git)?\$#\\1#')"
