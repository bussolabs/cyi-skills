# Plan quality reference

A plan is a decision packet a person can approve without reconstructing the repository exploration.
The canonical source is structured JSON. CloseYourIt generates the page and downloadable Markdown
from it; do not create or maintain an independent plan file.

## Who reads it

The person who approves does not have the code at hand. Every prose field — `summary`, work-item
`title` and `description`, every `reason`, `rationale`, `risks`, `open_points`, scenarios,
`definition_of_done` and `notes` — is written for them, in plain Italian:

- no identifiers in the text: no function, variable, class, table or file names, no formulas, no
  code fragments, no commands. Paths and lines live only in the `path` and `line` fields, which
  the page shows on hover and the download keeps whole;
- a technical concept is explained in words: what it is and why it matters here. Not «usare
  `Math.round(x * 100) / 100`» but «arrotondare al centesimo, come fa già il calcolo con l'IVA»;
  not «passare da ingest» but «usare il canale che raccoglie gli eventi anche quando il sistema è
  sotto carico, così non se ne perde nessuno»;
- short sentences, one idea each: at most 15 words a sentence. Nothing is left out to be brief: a
  risk, a number or a condition stays, said simply;
- how many sentences: `summary` at most 3; a work-item `description` at most 3; every `reason`,
  `rationale` item, risk `impact`, risk `mitigation`, open point and note exactly 1; each scenario
  part a few words. More to say means a second work item, not a longer one;
- numbers in digits, never in words: «122 diventa 100», «22%», not «centoventidue», «ventidue per
  cento»;
- `notes` follow the same rules: plain Italian, no English, no file or tool names. «Ho letto le
  istruzioni del progetto; nella base di conoscenza non c'era niente di utile», not «consulted:
  CLAUDE.md; knowledge search returned no results».

The implementation re-reads the code before it starts, so plain prose loses nothing it needs: the
precise coordinates are in `files` and `sources`.

## Content rules

- `plan.summary`: the outcome and scope in plain language.
- `plan.work_items`: one independently understandable intervention per item. Use stable `WI-N`
  ids, a human title, a concrete description, at least one inspected source reference, and explicit
  `dependencies` on other work-item ids.
- `files` and `sources`: real paths inspected in this session. Add `line` when it is stable and
  useful; `reason` explains what the source proves. Never cite a guessed path.
- `rationale`: why this approach fits the code and which meaningful alternative was rejected.
- `risks`: stable `R-N` ids, concrete impact, and mitigation. An empty list is valid when there is
  no material risk.
- `open_points`: unresolved facts that a reviewer should decide or verify. Do not hide them in notes.
- `scenarios`: stable `SC-N` ids plus title and Given/When/Then/Expected parts. Write the four parts
  so they form a natural sentence when rendered as: **Dato** …, **quando** …, **allora** …,
  **mi aspetto** … . Cover the happy path and relevant 0/1/N, invalid input, permissions, time, and
  integrations.
- `definition_of_done`: stable `DOD-N` ids and observable criteria. The implementation report will
  map evidence back to these ids.
- `mixed_parts`: `null` for a single area. When the work spans two areas it is an object with three
  string keys, never a plain sentence: the server cannot parse a string there and the ticket stops
  even after the review accepted the plan.

  ```json
  "mixed_parts": {"frontend": "La pagina Insight mostra il video", "backend": "Il modello salva il link YouTube", "integration": "Il sito pubblico legge il link dalla stessa API"}
  ```
- `notes`: only consulted guidance or context that does not belong to the decision itself.
- `decision_brief` (top level of the result, NEVER inside `plan` — the schema rejects it there):
  3-6 sentences in plain Italian for the person who approves from the queue without opening the
  code. Say what will change and what it enables, name the danger if there is one. Forbidden:
  file paths, class or table names, acronyms, HTTP codes, ticket codes. Test: someone who has
  never seen the repository must understand every word. Example:
  «L'app di amministrazione potrà creare, correggere ed eliminare i prodotti, come oggi si fa dal
  computer: prezzo, varianti, foto e disponibilità in un solo salvataggio, prodotto già pubblicato.
  Nessuna modifica all'app: il modulo c'è già, oggi il server risponde che la pagina non esiste.»
  Keep emitting it next to `decision_card`: older servers read only `decision_brief`.
- `decision_card` (top level, NEVER inside `plan`): the card the approver reads in five seconds.
  The first line is the answer, one idea per point, the risk is never hidden. Same forbidden words
  as `decision_brief`.
  - `headline`: one plain-Italian sentence saying what will be true after approval. Target ≤ 90
    characters, hard limit 120.
  - `points`: 2-3 items with `label` exactly «Cosa cambia», «Perché», «Per chi usa l'app», in this
    order; `text` is one sentence, target ≤ 120 characters, hard limit 160.
  - On a bug ticket only, a first point labelled «Cosa succede oggi» comes before those three: what
    the person sees go wrong today, in plain words. It is added, never in place of another point.
    No other ticket gets a fourth point; five are rejected by the schema.
  - `risk_level`: `none`, `low` or `high`. The server may raise it, never lower it: do not play it down.
  - `risk`: one line naming the main danger, or `null` when `risk_level` is `none`.

## Submitted example

Emit exactly one final JSON object:

```json
{
  "contract_version": 2,
  "code": "ABC-12",
  "state": "submitted-for-approval",
  "decision_brief": "Chi approva legge in poche frasi cosa cambia e cosa rischia, senza aprire il codice. Il documento tecnico completo resta nella scheda a tutta pagina.",
  "decision_card": {
    "headline": "Dal pannello si potranno vedere e cambiare le foto di un prodotto.",
    "points": [
      {"label": "Cosa cambia", "text": "La scheda del prodotto nel pannello mostra le foto e permette di sostituirle."},
      {"label": "Perché", "text": "Oggi le foto si cambiano solo dal sito, e chi gestisce il negozio deve chiedere aiuto."},
      {"label": "Per chi usa l'app", "text": "Nessuna differenza: le foto restano quelle di oggi finché qualcuno non le cambia."}
    ],
    "risk_level": "low",
    "risk": "Foto molto pesanti potrebbero rallentare il salvataggio della scheda."
  },
  "plan": {
    "summary": "La scheda del prodotto nel pannello mostrerà le sue foto. Chi la gestisce potrà sostituirle da lì.",
    "work_items": [
      {
        "id": "WI-1",
        "title": "Mostrare le foto nella scheda del prodotto",
        "description": "La scheda del prodotto nel pannello mostra le foto già caricate. Accanto a ogni foto c'è un pulsante per sostituirla.",
        "files": [
          {
            "path": "app/views/admin/products/_form.html.erb",
            "line": 12,
            "reason": "È la scheda del prodotto nel pannello: le foto vanno qui."
          }
        ],
        "dependencies": []
      }
    ],
    "rationale": [
      "Le foto si cambiano dove si gestisce già il resto del prodotto."
    ],
    "risks": [
      {
        "id": "R-1",
        "title": "Foto pesanti",
        "impact": "Una foto molto grande può rallentare il salvataggio della scheda.",
        "mitigation": "Si accettano foto fino a 5 MB, come già fa il sito."
      }
    ],
    "open_points": [],
    "sources": [
      {
        "path": "app/models/product.rb",
        "line": 8,
        "reason": "Qui il prodotto tiene le sue foto: non serve niente di nuovo per salvarle."
      }
    ]
  },
  "scenarios": [
    {
      "id": "SC-1",
      "title": "Foto del prodotto",
      "given": "un prodotto con 3 foto caricate dall'app",
      "when": "apro la sua scheda dal pannello",
      "then": "vedo le foto e posso cambiarle",
      "expected": "senza passare dal sito"
    }
  ],
  "definition_of_done": [
    {
      "id": "DOD-1",
      "text": "Dal pannello si vedono e si sostituiscono le foto di un prodotto"
    }
  ],
  "mixed_parts": null,
  "notes": ["Ho letto le istruzioni del progetto e controllato il codice di oggi."]
}
```

## Already done

This is the only result in the whole system that **closes a ticket by itself**. Nobody approves it:
the server writes the evidence on the ticket and moves it to done. So the bar is not "it looks
familiar", it is "I can point at the code that already does it".

- **All of it, or none of it.** `already-done` means everything the ticket asks for is already there.
  Half of it is not already done — that is a normal plan, just a shorter one.
- **In the main branch.** Code sitting in an open pull request is not done: that case belongs to the
  implementation step, which reports it as `already-delivered` with the pull request as proof.
- **One source per claim.** Every entry in `already_done.sources` names a real path you opened in this
  session, with `line` when it is stable, and a `reason` that says what that file already does. A
  reviewer who never sees the code will reject vague evidence, and rightly so.
- **When in doubt, plan.** An unnecessary plan costs someone a glance. A ticket closed by mistake
  gets lost.

```json
{
  "contract_version": 2,
  "code": "ABC-12",
  "state": "already-done",
  "already_done": {
    "summary": "Il gate dei duplicati alla creazione esiste già, con la pagina di confronto che il ticket chiedeva.",
    "sources": [
      {
        "path": "app/services/ticketing/resolve_duplicate.rb",
        "line": 4,
        "reason": "È il gate dei duplicati alla creazione che il ticket chiedeva di scrivere."
      },
      {
        "path": "app/views/member/tickets/comparison.html.erb",
        "reason": "La pagina di confronto richiesta dal ticket è già in pagina."
      }
    ]
  }
}
```

## Blocked example

Use this only when the plan genuinely cannot be produced from the available source:

```json
{
  "contract_version": 2,
  "code": "ABC-12",
  "state": "blocked",
  "failure": {
    "category": "invalid_plan",
    "summary": "Il ticket punta a un repository diverso da quello assegnato.",
    "retryable": false,
    "human_action": "Correggere il progetto del ticket o assegnare il repository corretto.",
    "technical_detail": "Nel checkout assegnato non esistono i moduli nominati dal ticket."
  }
}
```

`retryable: true` is only for a transient condition that the same session could reasonably overcome
on a later attempt, such as a temporary network failure. Authentication, authorization, configuration,
security decisions, and a wrong repository normally require a human action and are not retryable.
