#!/usr/bin/env bash
# The "attempt went nowhere" comment goes to the customer. Its language follows one rule, in order:
# CLOSEYOURIT_LANG when set; else the `Ticket language:` line of the `## CloseYourIt` section in the
# repository's AGENTS.md or CLAUDE.md; else the ticket's own language; English when undecidable.
# A fake `cyi` serves the ticket and records the body; the marker must survive in every language,
# since the census counts attempts by it.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0
fail(){ printf 'FAIL (%s): %s\n' "$1" "$2" >&2; FAILED=1; }

mkdir -p "$TMP/bin"
cat >"$TMP/bin/cyi" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *"tickets show"*) cat "$CYI_SHOW_JSON" 2>/dev/null; exit 0 ;;
esac
while [ $# -gt 0 ]; do
  if [ "$1" = "--body" ]; then printf '%s' "$2" >"$CYI_BODY"; fi
  shift
done
EOF
chmod +x "$TMP/bin/cyi"

ticket(){ # ticket <description> <latest human comment>
  node -e '
    const [description, comment] = process.argv.slice(1);
    const comments = [{ id: "c1", body: comment }, { id: "c2", body: "I tried.\n<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->" }];
    process.stdout.write(JSON.stringify({ data: { title: "", description, comments } }));
  ' "$1" "$2" >"$TMP/show.json"
}

body_for(){ # body_for <lang> <attempt> [repo]
  rm -f "$TMP/body"
  PATH="$TMP/bin:$PATH" CYI_BODY="$TMP/body" CYI_SHOW_JSON="$TMP/show.json" CLOSEYOURIT_LANG="$1" bash -c \
    'source "$0/lib.sh"; sterile_mark ABC-1 ABC "$1" "$2"' "$SCRIPT_DIR" "$2" "${3:-}"
  cat "$TMP/body" 2>/dev/null
}

is_it(){ case "$2" in *"Ci ho provato"*|*"Ci ho riprovato"*) ;; *) fail "$1" "not Italian: $2";; esac; }
is_en(){ case "$2" in *"I tried"*) ;; *) fail "$1" "not English: $2";; esac; }

ticket "The export button does nothing when the list is empty." "Any news on this? It is still broken for us."

# CLOSEYOURIT_LANG wins, and any Italian spelling of it counts.
is_en en "$(body_for en 1)"
case "$(body_for en 2)" in *"someone on the team"*) ;; *) fail en-last "last attempt is not in English";; esac
for lang in it IT it-IT it_IT.UTF-8 italian Italiano; do is_it "$lang" "$(body_for "$lang" 1)"; done
for lang in en it; do
  case "$(body_for "$lang" 1)" in *"cyi:tickets-autopilot:sterile:v1 attempt=1"*) ;; *) fail "$lang" "marker missing";; esac
done

# Empty variable: the project's line in AGENTS.md or CLAUDE.md comes next.
REPO_A="$TMP/repo-agents"; mkdir -p "$REPO_A"
printf '# Agents\n\n## CloseYourIt\n\nTicket language: it\n\n## Other\n\nTicket language: en\n' >"$REPO_A/AGENTS.md"
is_it project-agents "$(body_for "" 1 "$REPO_A")"
REPO_C="$TMP/repo-claude"; mkdir -p "$REPO_C"
printf '## CloseYourIt\nTicket language: it\n' >"$REPO_C/CLAUDE.md"
is_it project-claude "$(body_for "" 1 "$REPO_C")"
# The line counts only inside the `## CloseYourIt` section.
REPO_O="$TMP/repo-other"; mkdir -p "$REPO_O"
printf '## Notes\nTicket language: it\n' >"$REPO_O/AGENTS.md"
is_en project-other-section "$(body_for "" 1 "$REPO_O")"
# The variable still wins over the project line.
is_en var-over-project "$(body_for en 1 "$REPO_A")"

# No variable, no project line: the ticket's language.
ticket "Il pulsante di esporta non fa niente quando la lista è vuota." "Ci sono novità? Per noi è ancora rotto e non riusciamo a lavorare."
is_it ticket-it "$(body_for "" 1)"
is_it ticket-it-last "$(body_for "" 2)"
is_en var-over-ticket "$(body_for en 1)"
# A project line wins over the ticket.
printf '## CloseYourIt\nTicket language: en\n' >"$REPO_O/CLAUDE.md"
is_en project-over-ticket "$(body_for "" 1 "$REPO_O")"

# The latest human comment speaks before the description.
ticket "Il pulsante di esporta non fa niente quando la lista è vuota." "Any news on this? It is still broken for us and we cannot work."
is_en latest-comment "$(body_for "" 1)"

# Undecidable: English.
ticket "" "ok"
is_en undecidable "$(body_for "" 1)"
rm -f "$TMP/show.json"
is_en unreadable "$(body_for "" 1)"

[ "$FAILED" -eq 0 ] && echo "sterile-mark: OK"
exit "$FAILED"
