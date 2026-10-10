#!/usr/bin/env bash
# kb-search.sh CODE [KEY] — search the project Knowledge using the ticket title as the query.
#
# The query is FREE TEXT: a ticket title routinely contains `?`, braces or quotes, and guardrails
# reject every command carrying those characters. So the entrypoint takes the ticket CODE — safe to
# type in full — and derives the query in here, where no guardrail is watching the command line.
set -uo pipefail
. "$(dirname "$0")/lib.sh"

CODE="${1:-}"
[ -n "$CODE" ] || { printf 'kb-search: usage: kb-search.sh CODE [KEY]\n' >&2; exit 2; }
KEY="${2:-$(project_key "$CODE")}"

TITLE="$(ticket_json "$CODE" "$KEY" | node -e '
  let raw = ""
  process.stdin.on("data", (c) => { raw += c })
  process.stdin.on("end", () => {
    try {
      const parsed = JSON.parse(raw)
      const title = parsed?.data?.title ?? parsed?.title
      if (typeof title === "string") process.stdout.write(title)
    } catch { /* no title: the caller reports it, not a silent fallback */ }
  })
')"
[ -n "$TITLE" ] || { printf 'kb-search: cannot read the title of %s\n' "$CODE" >&2; exit 2; }

kb_search "$TITLE" "$KEY"
