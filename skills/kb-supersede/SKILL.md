---
name: kb-supersede
description: "When a new decision replaces an old choice (provider, library, rule), find and fix stale knowledge in the knowledge-base repo, the CloseYourIt KB and agent memories, and record the change. Use for «da X a Y», «passiamo a», «non usiamo più», or when an end-of-session hook asks."
---

# Aggiornare la conoscenza superata

Una decisione nuova rende falsa la conoscenza che descrive la scelta vecchia. Questa skill la trova
nei tre posti dove vive, la corregge o la marca come storia, e registra il cambio perché non torni.

Prerequisiti: `cyi whoami` autenticato; se non lo è, fermati e dillo. Se `$CLOSEYOURIT_KB_ROOT` è
vuota o non esiste, dillo: la ricerca nei file e il registro saltano, il resto prosegue.

**Perimetro:** solo conoscenza. Codice e file di configurazione dei repository non si toccano: se
citano il vecchio, finiscono nell'elenco finale. Cambiarli è lavoro di migrazione.

Modalità `--check`: ripete i passi 2–3 per **ogni** riga del registro, non scrive nulla e riporta i
termini vecchi trovati come cosa attuale (cioè quelli che al passo 4 andrebbero in **Da correggere**).

## 1. La decisione

Ricava dalla richiesta: **vecchio**, **nuovo**, **dal** (oggi se non detto), **vale per** (`tutti` o
l'elenco dei progetti). Se l'ambito non è chiaro, chiedi solo quello. "Vale per tutti" indica la
scelta per il lavoro nuovo: un progetto che ha ancora il vecchio nel codice continua a dirlo finché non
migra (casella **Da migrare**, passo 4).

**Fatto quando:** hai i quattro valori.

## 2. I termini

Prima scopri le varianti con una ricerca larga, senza distinzione di maiuscole, che stampa solo le
parole trovate:

```bash
grep -rnoi --include='*.md' -E '[A-Za-z0-9_.:-]*<vecchio>[A-Za-z0-9_.-]*' "$CLOSEYOURIT_KB_ROOT" | cut -d: -f3- | sort | uniq -c | sort -rn
```

Da lì elenca i termini che portano il vecchio: il nome, il pacchetto o la gemma, le variabili
d'ambiente con i loro prefissi (`RESEND_API_KEY`, ma anche `NUXT_RESEND_API_KEY`), i record DNS, i
domini, i nomi dei servizi. Scrivili come compaiono nei file: il registro li confronta rispettando
maiuscole e minuscole e a parola intera. Se una forma è anche una parola comune (`resend` minuscolo è
il verbo "rinviare", ma è anche il nome della gemma), registra la forma col suo contesto (`:resend`,
`gem "resend"`).

Mostra la lista all'utente in una riga, poi prosegui.

**Fatto quando:** la lista è mostrata.

## 3. La ricerca

```bash
grep -rn --include='*.md' -e '<termine1>' -e '<termine2>' "$CLOSEYOURIT_KB_ROOT"
cyi kb search "<vecchio>" --per 50 --json --status all
grep -rln --include='*.md' -e '<termine1>' -e '<termine2>' "$CLOSEYOURIT_MEMORY_ROOT"
```

- La ricerca `cyi kb` copre tutti i progetti che vedi. `--json` dà gli id, `--status all` include le
  pagine in revisione. Ripetila per ogni termine. Apri ogni risultato con `cyi kb show <id>` e guarda
  sia il corpo sia la sezione tecnica.
- `CLOSEYOURIT_MEMORY_ROOT` è la cartella delle memorie dell'agente. Se è vuota, dillo e salta.
  Prima di cercare, leggi le istruzioni dell'utente: le memorie dei progetti che le sue regole
  tengono fuori (clienti, lavoro altrui) non si cercano e non si toccano. Escludi le loro cartelle
  dal `grep`.
- Escludi `superseded.md`.

**Fatto quando:** hai l'elenco dei risultati, ciascuno con percorso del file o id della pagina.

## 4. Le caselle

Ogni risultato va in una casella:

- **Da correggere** — regola, valore di default, istruzione o descrizione al presente
  ("il provider è Resend", "aggiungi la gemma"). La riscrivi col nuovo, nello stile del documento.
  I dettagli concreti del nuovo (pacchetti, configurazione, nomi delle variabili) prendili dalla sua
  documentazione ufficiale, non dalla memoria; se non la trovi, scrivi solo il nome del nuovo.
- **Storia** — decisione con data, voce di errore risolto, cronologia, changelog. Non la riscrivi:
  aggiungi sotto ogni voce interessata (una nota per voce, non per file)
  `> **Superato il <dal>:** al posto di <vecchio> ora <nuovo>.` La nota dice cosa è superato: il
  resto della voce resta vero.
- **Da migrare** — stato attuale di un progetto che usa ancora il vecchio (la sua panoramica, il suo
  dominio, le sue pagine). Resta com'è e finisce nell'elenco di migrazione del resoconto.
- **Nessuna modifica** — falso positivo, testo che cita il vecchio solo come esempio, testo che cita
  già sia il vecchio sia il nuovo.
- **Dubbio** — tutto il resto. Raccoglili e chiedili all'utente **in un solo giro**, dopo aver
  sistemato le altre caselle.

Una memoria che diventa falsa per intero si cancella, e si toglie la sua riga dall'indice delle
memorie, se c'è.

**Fatto quando:** ogni risultato è in una casella e i dubbi sono decisi dall'utente.

## 5. La scrittura

- Pagine CloseYourIt: `cyi kb update <id> --body-file <file>` (e `--tech-spec-file` se è cambiata la
  sezione tecnica).
- Memorie: correggi il file direttamente (non stanno in un repository).
- Registro: aggiungi la riga a `$CLOSEYOURIT_KB_ROOT/superseded.md`, creandolo se manca con questa
  intestazione:

```markdown
# Registro delle sostituzioni

| Vecchio | Nuovo | Dal | Vale per | Termini |
|---|---|---|---|---|
| Resend | AWS SES | 2026-10-29 | tutti | `Resend`, `RESEND_API_KEY`, `resend._domainkey` |
```

- File della KB e registro: un commit locale dei soli file toccati. Prima di modificarli, controlla
  che non abbiano modifiche dell'utente non ancora salvate: un commit col percorso le includerebbe.
  Un file con modifiche già presenti non si tocca: va nel resoconto.

```bash
git -C "$CLOSEYOURIT_KB_ROOT" status --porcelain -- <file da toccare>
git -C "$CLOSEYOURIT_KB_ROOT" add -- <file toccati> superseded.md
git -C "$CLOSEYOURIT_KB_ROOT" commit -m "docs: <vecchio> superseded by <nuovo>" -- <file toccati> superseded.md
```

Il push lo decide l'utente.

**Fatto quando:** pagine aggiornate, memorie corrette, riga nel registro, commit fatto.

## 6. Il resoconto

Per ogni posto: cosa è stato corretto, cosa è rimasto come storia, cosa ha deciso l'utente, i file
saltati per modifiche non salvate. Poi due elenchi, che non si toccano:

- **da migrare:** i risultati della casella **Da migrare**;
- **fuori dai tre posti:** i file che citano ancora il vecchio (`CLAUDE.md`, `AGENTS.md`, `README.md`
  dei repository sotto `$CLOSEYOURIT_REPOS_ROOT`, se impostata). Escludi le cartelle `*-worktrees`
  (copie di lavoro) e gli archivi: sono rumore.

**Fatto quando:** il resoconto è dato.
