#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/apps/one" "$TMP/apps/two" "$TMP/apps/no-origin" "$TMP/apps/dup-a" "$TMP/apps/dup-b" "$TMP/apps/alias" "$TMP/apps/other-host"
git -C "$TMP/apps/one" init -q
git -C "$TMP/apps/one" remote add origin git@github.com:acme/one.git
git -C "$TMP/apps/two" init -q
git -C "$TMP/apps/two" remote add origin https://github.com/acme/two.git
git -C "$TMP/apps/no-origin" init -q
git -C "$TMP/apps/dup-a" init -q
git -C "$TMP/apps/dup-a" remote add origin git@github.com:acme/duplicate.git
git -C "$TMP/apps/dup-b" init -q
git -C "$TMP/apps/dup-b" remote add origin https://github.com/acme/duplicate.git

# Alias SSH di ~/.ssh/config: stesso owner/repo, host diverso. Un host non GitHub resta fuori.
git -C "$TMP/apps/alias" init -q
git -C "$TMP/apps/alias" remote add origin git@github-work:acme/alias.git
git -C "$TMP/apps/other-host" init -q
git -C "$TMP/apps/other-host" remote add origin git@bitbucket.org:acme/other.git

# Every way a GitHub origin is written in practice must resolve to owner/repo.
add_repo(){ # <dir> <remote>
  mkdir -p "$TMP/apps/$1"
  git -C "$TMP/apps/$1" init -q
  git -C "$TMP/apps/$1" remote add origin "$2"
}
add_repo r1 git@github.com-work:acme/r1.git
add_repo r2 git@gh-alias:acme/r2.git
add_repo r3 https://user@github.com/acme/r3.git
add_repo r4 https://github.com/acme/r4/
add_repo r5 ssh://git@github.com:22/acme/r5.git
add_repo r6 https://www.github.com/acme/r6
add_repo r7 git@mygithub-host:acme/r7
# An alias whose name says nothing: only ~/.ssh/config tells it points at GitHub.
mkdir -p "$TMP/home/.ssh"
printf 'Host gh-alias\n  HostName github.com\n  User git\n\nHost *\n  ServerAliveInterval 30\n' > "$TMP/home/.ssh/config"

# Linked worktrees are not other checkouts: the ones the driver keeps after a conflict, and any other.
git -C "$TMP/apps/one" -c user.email=t@example.com -c user.name=T commit -q --allow-empty -m first
git -C "$TMP/apps/one" worktree add -q "$TMP/apps/one.worktrees/ONE-1" -b ticket/ONE-1
git -C "$TMP/apps/one" worktree add -q "$TMP/apps/proj-worktrees/one/ONE-2" -b ticket/ONE-2
git -C "$TMP/apps/one" worktree add -q "$TMP/apps/loose-worktree" -b ticket/ONE-3

cat > "$TMP/mapping.json" <<'JSON'
{"data":[
  {"project_id":"r1","project_key":"R1","project_name":"r1","repository":{"full_name":"acme/r1","default_branch":"main"}},
  {"project_id":"r2","project_key":"R2","project_name":"r2","repository":{"full_name":"acme/r2","default_branch":"main"}},
  {"project_id":"r3","project_key":"R3","project_name":"r3","repository":{"full_name":"acme/r3","default_branch":"main"}},
  {"project_id":"r4","project_key":"R4","project_name":"r4","repository":{"full_name":"acme/r4","default_branch":"main"}},
  {"project_id":"r5","project_key":"R5","project_name":"r5","repository":{"full_name":"acme/r5","default_branch":"main"}},
  {"project_id":"r6","project_key":"R6","project_name":"r6","repository":{"full_name":"acme/r6","default_branch":"main"}},
  {"project_id":"r7","project_key":"R7","project_name":"r7","repository":{"full_name":"acme/r7","default_branch":"main"}},
  {"project_id":"p1","project_key":"ONE","project_name":"one","repository":{"full_name":"acme/one","default_branch":"main"}},
  {"project_id":"p2","project_key":"DUP","project_name":"duplicate","repository":{"full_name":"acme/duplicate","default_branch":"main"}},
  {"project_id":"p4","project_key":"ALIAS","project_name":"alias","repository":{"full_name":"acme/alias","default_branch":"main"}},
  {"project_id":"p5","project_key":"OTHER","project_name":"other","repository":{"full_name":"acme/other","default_branch":"main"}},
  {"project_id":"p3","project_key":"THREE","project_name":"three","repository":{"full_name":"acme/three","default_branch":"main"}}
]}
JSON

HOME="$TMP/home" node "$SCRIPT_DIR/discover-repositories.js" "$TMP/apps" --mapping-file "$TMP/mapping.json" > "$TMP/result.json"
node -e '
  const result = require(process.argv[1]);
  const keys = result.matched.map((m) => m.project_key).sort().join(",");
  if (keys !== "ALIAS,ONE,R1,R2,R3,R4,R5,R6,R7") { console.error("matched:", keys); process.exit(1); }
  if (result.local_unmapped.length !== 3) { console.error("local_unmapped:", result.local_unmapped.length); process.exit(1); }
  const missing = result.remote_missing_locally.map((m) => m.project_key).sort().join(",");
  if (missing !== "OTHER,THREE") { console.error("remote_missing_locally:", missing); process.exit(1); }
  if (result.ambiguous.length !== 1 || result.ambiguous[0].reason !== "multiple_local_checkouts") process.exit(1);
  if (result.ambiguous[0].paths.length !== 2) process.exit(1);
' "$TMP/result.json"

printf 'OK: discover-repositories\n'
