# Writing reference — the long text fields of a ticket

How to write **inside** a CloseYourIt ticket: technical analysis, work report, comments. This is
about **form**; which content belongs in which field is the ticket's own business.

> **Source of truth:** `commons/knowledge-base/global/closeyourit-writing.md`. This file is a copy, because
> these skills run headless on machines that do not have the knowledge base. **Change one, change
> the other** — a silent divergence here is worse than no rule at all.

The rule behind every rule below: **whoever opens the ticket must understand in ten seconds what
happened, what they need to know, and what can break — without reading everything.** Dense text is
not rich text. It is text that forces a full read to find out whether it contained anything.

## The eight labels

Always the same words, bold, followed by a colon, in this order. A reader learns where to look
**once** — that is the whole value of a fixed shape, and it is lost the moment you invent a label.

| Label | What goes in it | Omit when |
|---|---|---|
| `**Fatto:**` | what changed, one sentence | never, in a report |
| `**Approccio:**` | how you intend to do it: files, moves, `path:line` | never, in a technical analysis |
| `**Perché:**` | the decision taken and the alternative rejected | the reason is obvious |
| `**Come si prova:**` | the concrete way to verify | the scenarios already say it |
| `**Da sapere:**` | the prerequisite or trap the next person needs | there are none |
| `**Rischi:**` | what can break | nothing can break |
| `**Aperto:**` | what is still owed **on this ticket** | nothing is |
| `**Consigli:**` | **new** work, outside this ticket | nothing surfaced |

The labels stay in **Italian** even though this file is in English: they are literal strings that
appear in the ticket, read by Italian-speaking humans and parsed by
`Ticketing::AdviceLines` server-side. Translating them breaks both.

`Fatto:` and `Approccio:` are the same label in two tenses — work to do, work done. They never
appear together. `Aperto:` and `Consigli:` do not overlap: the first is debt on **this** ticket,
the second is a **future** ticket.

## Which labels in which field

| Field | Cap | Labels |
|---|---|---|
| **technical_analysis** | 1.500 (target 900) | `Approccio:` · `Perché:` · `Rischi:` · `Aperto:` |
| **report** | 20.000 (target 4.000) | `Fatto:` · `Come si prova:` · `Da sapere:` · `Rischi:` · `Consigli:` |
| **comment** | 240 | **none** — 240 characters hold one sentence; a label would eat it |
| **description, scenarios, DoD** | — | **none** — plain Italian, no jargon, as the ticket rules require |

The **target** is not the cap. The cap says how much you may write; the target says how much you
should. Going past it is not an error — it is the signal that you are narrating instead of
summarising. Before this rule existed the last ten analyses measured 1.417, 1.462, 1.483, 1.444,
1.483, 1.498 out of 1.500: with only a cap, people write to the cap.

## `Consigli:` — the shape is fixed

The only label with a mandatory shape, because it is the only one that becomes a link: on the
ticket page each line gets a link that opens a new pre-filled ticket, connected back to this one.

- **A bullet list**, one advice per line.
- **The line must read on its own**: it becomes the title of another ticket, read by someone with
  no idea where it came from. "Fix the other one too" is a note to self, not an advice.
- No blank line inside the list: the section ends at the first blank line.

```
**Consigli:**
- Il contatore caratteri manca sulla casella del resoconto: con un tetto a 20.000 nessuno sa quando sta esagerando.
- presentforme ha lo stesso gate di coverage con ENV[CI] che ha rotto eketo: bug latente, stessa riga.
```

## Inside a label

- **One line per idea, under 25 words.** If it does not fit, it is two ideas.
- **The outcome, not the story.** Never "first I tried X, then Y, then I found Z": the reader wants
  the final state. The trail of attempts lives in the commits.
- **Numbers and codes verbatim.** Run ids, `path:line`, exact error messages in quotes. That is the
  part that carries value: "CI was failing" helps nobody, `"setting up uid map: Permission denied"`
  does.
- **No headings (`#`), no nested lists.** The bold label is already the structure. A bullet list
  only for real lists of three or more homogeneous items.
- **If you need more room than the field has, the text is in the wrong place.** Long goes in the
  report — never split across two comments.

## Check before you write

```bash
node SKILL-DIR/../shared/scripts/text-check.mjs --file WORKTREE/.closeyourit/session/analysis.txt --shape analysis
```

`--shape` is `analysis` or `report`. It prints one JSON object: `ok`, plus `findings` when
something is off (missing labels, lines over 25 words, past the target, malformed `Consigli:`).

It **warns, it does not block** — same philosophy as the character counter in the web form. Read
the findings, fix the text, write it to the ticket. The authority on the caps stays the server-side
validation, identical for web, CLI and API.

## Hard rules

- ALWAYS the eight labels and **only** those.
- ALWAYS `Approccio:` in the analysis and `Fatto:` in the report — the rest only when they carry content.
- NEVER labels in a comment: 240 characters are one sentence.
- NEVER headings or nested lists inside a ticket field.
- ALWAYS a bullet list under `Consigli:`, each line readable on its own.
- Target before cap: 900 on the analysis, 4.000 on the report.
