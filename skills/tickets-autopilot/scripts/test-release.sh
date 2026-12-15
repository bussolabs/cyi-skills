#!/usr/bin/env bash
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REL="$SCRIPT_DIR/release.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0

fail(){ printf 'FAIL (%s): %s\n' "$1" "$2" >&2; FAILED=1; }

# --- un repository vero, con un bare come origin: si prova anche il push, senza uscire da qui -----
setup(){
  rm -rf "$TMP/repo" "$TMP/origin.git"
  git init --quiet --bare "$TMP/origin.git"
  git init --quiet -b main "$TMP/repo"
  cd "$TMP/repo" || exit 1
  git config user.email test@example.com
  git config user.name Test
  cat >CHANGELOG.md <<'EOF'
# Changelog

## [Unreleased]

### Aggiunto
- La funzione nuova che aspettavi

## [0.1.0] - 2026-01-01

### Aggiunto
- Prima versione
EOF
  printf 'ciao\n' >README.md
  git add -A && git commit --quiet -m "primo commit"
  git tag -a v0.1.0 -m "v0.1.0"
  git remote add origin "$TMP/origin.git"
  git push --quiet origin main --tags 2>/dev/null
  printf 'una modifica\n' >>README.md
  git add -A && git commit --quiet -m "lavoro nuovo"
  cd - >/dev/null || exit 1
}

run(){ bash "$REL" "$TMP/repo" "$@" 2>&1; }

assert_rifiuta(){ # <etichetta> <output> <rc> <testo atteso>
  [ "$3" -eq 0 ] && fail "$1" "doveva rifiutare, invece e' passato:
$2"
  case "$2" in *"$4"*) : ;; *) fail "$1" "motivo sbagliato, manca \"$4\":
$2" ;; esac
}

# --- 1. Il controllo che oggi manca: se non c'e' niente di nuovo dopo il tag, non si rilascia -----
setup
git -C "$TMP/repo" reset --hard --quiet v0.1.0
OUT="$(run v0.1.1 --check)"; RC=$?
assert_rifiuta 'niente-da-rilasciare' "$OUT" "$RC" 'niente da rilasciare'

# --- 2. Un tag pubblicato non si riusa mai --------------------------------------------------------
setup
OUT="$(run v0.1.0 --check)"; RC=$?
assert_rifiuta 'tag-esistente' "$OUT" "$RC" 'esiste già'

# --- 3. Versione malformata ----------------------------------------------------------------------
setup
OUT="$(run 0.1.1 --check)"; RC=$?
assert_rifiuta 'versione-invalida' "$OUT" "$RC" 'vX.Y.Z'

# --- 4. Lavoro non pronto nel CHANGELOG: si spedirebbe roba di qualcun altro ----------------------
setup
cat >"$TMP/repo/CHANGELOG.md" <<'EOF'
# Changelog

## [Unreleased]

### Aggiunto
- Meta' della funzione

### Da fare
- manca la parte due, poi publish

## [0.1.0] - 2026-01-01
- Prima versione
EOF
git -C "$TMP/repo" commit --quiet -am "nota"
OUT="$(run v0.1.1 --check)"; RC=$?
assert_rifiuta 'lavoro-non-pronto' "$OUT" "$RC" 'non pronto'

# --- 5. CHANGELOG senza voci in [Unreleased]: la CI fallirebbe sulla sezione vuota ----------------
setup
cat >"$TMP/repo/CHANGELOG.md" <<'EOF'
# Changelog

## [Unreleased]

## [0.1.0] - 2026-01-01
- Prima versione
EOF
git -C "$TMP/repo" commit --quiet -am "changelog vuoto"
OUT="$(run v0.1.1 --check)"; RC=$?
assert_rifiuta 'unreleased-vuoto' "$OUT" "$RC" 'nessuna voce'

# --- 6. Lavoro non committato: si taggherebbe uno stato che non e' quello sul disco ---------------
setup
printf 'sporco\n' >>"$TMP/repo/README.md"
OUT="$(run v0.1.1 --check)"; RC=$?
assert_rifiuta 'repo-sporco' "$OUT" "$RC" 'non committate'

# --- 7. --check non scrive niente: ne' file, ne' commit, ne' tag ----------------------------------
setup
BEFORE="$(git -C "$TMP/repo" rev-parse HEAD)"
CHANGELOG_BEFORE="$(md5 -q "$TMP/repo/CHANGELOG.md" 2>/dev/null || md5sum "$TMP/repo/CHANGELOG.md")"
OUT="$(run v0.1.1 --check)"; RC=$?
[ "$RC" -eq 0 ] || fail 'check-passa' "il controllo doveva passare:
$OUT"
[ "$BEFORE" = "$(git -C "$TMP/repo" rev-parse HEAD)" ] || fail 'check-non-scrive' 'ha creato un commit'
CHANGELOG_AFTER="$(md5 -q "$TMP/repo/CHANGELOG.md" 2>/dev/null || md5sum "$TMP/repo/CHANGELOG.md")"
[ "$CHANGELOG_BEFORE" = "$CHANGELOG_AFTER" ] || fail 'check-non-scrive' 'ha modificato il CHANGELOG'
git -C "$TMP/repo" rev-parse v0.1.1 >/dev/null 2>&1 && fail 'check-non-scrive' 'ha creato il tag'
case "$OUT" in *'v0.1.1'*) : ;; *) fail 'check-dice-cosa' "non dice cosa pubblicherebbe:
$OUT" ;; esac

# CYSK-50: reject unknown and ambiguous declarations before changing any release file.
for count in 0 2; do
  setup
  mkdir -p "$TMP/repo/src"
  printf 'const MIN_NODE = "20.1.4"\n' >"$TMP/repo/src/version.ts"
  if [ "$count" -eq 2 ]; then
    printf 'export const VERSION = "0.1.0"\nexport const VERSION = "0.2.0"\n' >>"$TMP/repo/src/version.ts"
  fi
  git -C "$TMP/repo" add -A && git -C "$TMP/repo" commit --quiet -m "unsupported declaration"
  for mode in --check ""; do
    OUT="$(run v0.1.1 ${mode:+"$mode"})"; RC=$?
    [ "$RC" -ne 0 ] && [[ "$OUT" == *'exactly one'* ]] || fail 'version-guard' "expected a clear refusal for $count matches ($mode)"
    [ -z "$(git -C "$TMP/repo" status --porcelain)" ] || fail 'version-guard' 'modified a release file'
    ! git -C "$TMP/repo" rev-parse --verify -q v0.1.1 >/dev/null || fail 'version-guard' 'created a tag'
  done
done

# --- 8. Rilascio vero: timbra, bumpa, committa, tagga, pusha -------------------------------------
setup
cat >"$TMP/repo/package.json" <<'EOF'
{ "name": "finto", "version": "0.1.0" }
EOF
mkdir -p "$TMP/repo/.claude-plugin" "$TMP/repo/src/finto"
cat >"$TMP/repo/.claude-plugin/plugin.json" <<'EOF'
{ "name": "finto", "version": "0.1.0", "skills": [] }
EOF
mkdir -p "$TMP/repo/lib/demo" "$TMP/repo/lib/src"
printf '__version__ = "0.1.0"  # since 0.0.2\nMIN_PYTHON = "3.11.0"\n' >"$TMP/repo/src/finto/_version.py"
printf '  VERSION = "0.1.0".freeze\n  MIN_RUBY = "3.2.0"\n' >"$TMP/repo/lib/demo/version.rb"
printf 'export const VERSION = "0.1.0" as const;\nconst MIN_NODE = "20.0.1";\n' >"$TMP/repo/src/version.ts"
printf 'const String closeYourItSdkVersion = "0.1.0";\nconst String minDart = "3.2.0";\n' >"$TMP/repo/lib/src/version.dart"
printf 'name: finto\nversion: 0.1.0+7\n' >"$TMP/repo/pubspec.yaml"
git -C "$TMP/repo" add -A && git -C "$TMP/repo" commit --quiet -m "manifest"
OUT="$(run v0.1.1)"; RC=$?
[ "$RC" -eq 0 ] || fail 'rilascio' "e' fallito:
$OUT"
grep -q '^## \[0.1.1\] - [0-9]\{4\}-[0-9]\{2\}-[0-9]\{2\}$' "$TMP/repo/CHANGELOG.md" \
  || fail 'rilascio' "sezione versionata non timbrata:
$(cat "$TMP/repo/CHANGELOG.md")"
grep -q '^## \[Unreleased\]$' "$TMP/repo/CHANGELOG.md" || fail 'rilascio' '[Unreleased] sparito'
grep -q 'La funzione nuova' "$TMP/repo/CHANGELOG.md" || fail 'rilascio' 'voci perse'
grep -q '"version": "0.1.1"' "$TMP/repo/package.json" || fail 'rilascio' 'package.json non bumpato'
grep -q '"version": "0.1.1"' "$TMP/repo/.claude-plugin/plugin.json" || fail 'rilascio' 'plugin.json non bumpato'
for source in src/finto/_version.py lib/demo/version.rb src/version.ts lib/src/version.dart; do
  git -C "$TMP/repo" show "HEAD^:$source" | sed 's/0\.1\.0/0.1.1/' | cmp -s - "$TMP/repo/$source" || fail 'version-fields' "unexpected edit to $source"
done
grep -q '__version__ = "0.1.1"' "$TMP/repo/src/finto/_version.py" || fail 'rilascio' '_version.py non bumpato'
grep -q '^version: 0.1.1+8$' "$TMP/repo/pubspec.yaml" || fail 'rilascio' "pubspec senza build number alzato:
$(cat "$TMP/repo/pubspec.yaml")"
git -C "$TMP/repo" rev-parse v0.1.1 >/dev/null 2>&1 || fail 'rilascio' 'tag non creato'
git -C "$TMP/origin.git" rev-parse v0.1.1 >/dev/null 2>&1 || fail 'rilascio' 'tag non pushato'
[ -z "$(git -C "$TMP/repo" status --porcelain)" ] || fail 'rilascio' 'lascia il repo sporco'

# Il secondo giro sullo stesso stato deve rifiutare: non c'e' piu' niente dopo il tag.
OUT="$(run v0.1.2 --check)"; RC=$?
assert_rifiuta 'secondo-giro' "$OUT" "$RC" 'niente da rilasciare'

# --- 9. Merge conflict with origin: refuse, abort the merge, publish nothing ---------------------
# Another clone pushes a change to the same CHANGELOG line the local branch changed.
conflict_setup(){
  setup
  rm -rf "$TMP/other"
  git clone --quiet "$TMP/origin.git" "$TMP/other" 2>/dev/null
  git -C "$TMP/other" config user.email test@example.com
  git -C "$TMP/other" config user.name Test
  sed -i.bak 's/La funzione nuova che aspettavi/Remote wording/' "$TMP/other/CHANGELOG.md" && rm -f "$TMP/other/CHANGELOG.md.bak"
  git -C "$TMP/other" commit --quiet -am "remote change"
  git -C "$TMP/other" push --quiet origin main 2>/dev/null
  sed -i.bak 's/La funzione nuova che aspettavi/Local wording/' "$TMP/repo/CHANGELOG.md" && rm -f "$TMP/repo/CHANGELOG.md.bak"
  git -C "$TMP/repo" commit --quiet -am "local change"
}
conflict_setup
BEFORE="$(git -C "$TMP/repo" rev-parse HEAD)"
OUT="$(run v0.1.1)"; RC=$?
assert_rifiuta 'merge-conflict' "$OUT" "$RC" 'conflitto'
[ -f "$TMP/repo/.git/MERGE_HEAD" ] && fail 'merge-conflict' 'left MERGE_HEAD behind'
[ -z "$(git -C "$TMP/repo" status --porcelain)" ] || fail 'merge-conflict' "left the tree dirty:
$(git -C "$TMP/repo" status --porcelain)"
[ "$BEFORE" = "$(git -C "$TMP/repo" rev-parse HEAD)" ] || fail 'merge-conflict' 'created a commit'
git -C "$TMP/origin.git" rev-parse v0.1.1 >/dev/null 2>&1 && fail 'merge-conflict' 'pushed the tag'
git -C "$TMP/repo" rev-parse v0.1.1 >/dev/null 2>&1 && fail 'merge-conflict' 'created the tag'

# --- 10. --check with a conflicting origin: reports it and writes nothing -----------------------
conflict_setup
BEFORE="$(git -C "$TMP/repo" rev-parse HEAD)"
OUT="$(run v0.1.1 --check)"; RC=$?
assert_rifiuta 'check-merge-conflict' "$OUT" "$RC" 'conflitto'
[ -f "$TMP/repo/.git/MERGE_HEAD" ] && fail 'check-merge-conflict' 'left MERGE_HEAD behind'
[ -z "$(git -C "$TMP/repo" status --porcelain)" ] || fail 'check-merge-conflict' 'touched the tree'
[ "$BEFORE" = "$(git -C "$TMP/repo" rev-parse HEAD)" ] || fail 'check-merge-conflict' 'moved HEAD'

# --- 11. --check with origin ahead but mergeable: passes, says so, does not merge ---------------
setup
rm -rf "$TMP/other"
git clone --quiet "$TMP/origin.git" "$TMP/other" 2>/dev/null
git -C "$TMP/other" config user.email test@example.com
git -C "$TMP/other" config user.name Test
printf 'other\n' >"$TMP/other/OTHER.md"
git -C "$TMP/other" add -A && git -C "$TMP/other" commit --quiet -m "dependabot-like bump"
git -C "$TMP/other" push --quiet origin main 2>/dev/null
BEFORE="$(git -C "$TMP/repo" rev-parse HEAD)"
OUT="$(run v0.1.1 --check)"; RC=$?
[ "$RC" -eq 0 ] || fail 'check-origin-ahead' "should pass:
$OUT"
[ "$BEFORE" = "$(git -C "$TMP/repo" rev-parse HEAD)" ] || fail 'check-origin-ahead' 'merged during --check'
case "$OUT" in *'origin/main'*) : ;; *) fail 'check-origin-ahead' "does not report origin ahead:
$OUT" ;; esac

# --- 12. Untracked files are never committed by the release --------------------------------------
setup
mkdir -p "$TMP/repo/.claude"
printf 'local agent state\n' >"$TMP/repo/.claude/notes.txt"
OUT="$(run v0.1.1)"; RC=$?
[ "$RC" -eq 0 ] || fail 'untracked-not-committed' "release failed:
$OUT"
git -C "$TMP/origin.git" cat-file -e "v0.1.1:.claude/notes.txt" 2>/dev/null \
  && fail 'untracked-not-committed' 'untracked .claude/notes.txt was committed and pushed'
case "$(git -C "$TMP/repo" status --porcelain)" in '?? .claude/') : ;; *) fail 'untracked-not-committed' "unexpected status:
$(git -C "$TMP/repo" status --porcelain)" ;; esac

# --- 13. Version files the script does not bump: warned in --check and in the run ---------------
setup
printf '[package]\nname = "fake"\nversion = "0.1.0"\n' >"$TMP/repo/Cargo.toml"
printf '{ "name": "fake", "version": "0.1.0" }\n' >"$TMP/repo/package.json"
git -C "$TMP/repo" add -A && git -C "$TMP/repo" commit --quiet -m "manifests"
OUT="$(run v0.1.1 --check)"; RC=$?
[ "$RC" -eq 0 ] || fail 'unknown-version-file' "check should pass:
$OUT"
case "$OUT" in *'Cargo.toml'*) : ;; *) fail 'unknown-version-file' "--check does not warn about Cargo.toml:
$OUT" ;; esac
case "$OUT" in *'package.json'*) : ;; *) fail 'known-version-file' "--check does not list package.json:
$OUT" ;; esac
OUT="$(run v0.1.1)"; RC=$?
case "$OUT" in *'Cargo.toml'*) : ;; *) fail 'unknown-version-file' "the run does not warn about Cargo.toml:
$OUT" ;; esac

# --- 14. Default branch other than main is detected from origin/HEAD -----------------------------
setup
git -C "$TMP/repo" branch -m main trunk
git -C "$TMP/repo" push --quiet origin trunk 2>/dev/null
git -C "$TMP/origin.git" symbolic-ref HEAD refs/heads/trunk
git -C "$TMP/repo" fetch --quiet origin 2>/dev/null
git -C "$TMP/repo" remote set-head origin trunk >/dev/null 2>&1
OUT="$(env -u AUTOPILOT_BASE_BRANCH bash "$REL" "$TMP/repo" v0.1.1 --check 2>&1)"; RC=$?
[ "$RC" -eq 0 ] || fail 'default-branch' "should release from trunk:
$OUT"
OUT="$(AUTOPILOT_BASE_BRANCH=main bash "$REL" "$TMP/repo" v0.1.1 --check 2>&1)"; RC=$?
assert_rifiuta 'base-branch-env' "$OUT" "$RC" "da 'main'"

[ "$FAILED" -eq 0 ] || exit 1
printf 'OK: release\n'
