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
l'elenco dei progetti). Se l'ambito non è chiaro, chiedi solo quello: un progetto che ha ancora il
vecchio nel codice deve continuare a dirlo finché non migra.

**Fatto quando:** hai i quattro valori.

## 2. I termini

Elenca i termini che portano il vecchio: il nome, il pacchetto o la gemma, le variabili d'ambiente,
i record DNS, i domini, i nomi dei servizi. Scrivili come compaiono nei file: il confronto rispetta
maiuscole e minuscole ed è a parola intera. Evita i termini che sono anche parole comuni (`resend`
minuscolo è anche il verbo "rinviare"): scegli la forma che indica solo la cosa vecchia.

Mostra la lista all'utente in una riga, poi prosegui.

**Fatto quando:** la lista è mostrata.

## 3. La ricerca

```bash
grep -rn --include='*.md' -e '<termine1>' -e '<termine2>' "$CLOSEYOURIT_KB_ROOT"
cyi kb search "<vecchio>" --per 50
grep -rln --include='*.md' -e '<termine1>' -e '<termine2>' "$CLOSEYOURIT_MEMORY_ROOT"
```

- La ricerca `cyi kb` è per significato e copre tutti i progetti che vedi: ripetila per ogni termine
  e per la descrizione della scelta ("provider email"). Apri ogni risultato con `cyi kb show <id>` e
  guarda sia il corpo sia la sezione tecnica.
- `CLOSEYOURIT_MEMORY_ROOT` è la cartella delle memorie dell'agente. Se è vuota, dillo e salta.
- Escludi `superseded.md`.

**Fatto quando:** hai l'elenco dei risultati, ciascuno con percorso del file o id della pagina.

## 4. Le caselle

Ogni risultato va in una casella:

- **Da correggere** — regola, valore di default, istruzione o descrizione al presente
  ("il provider è Resend", "aggiungi la gemma"). La riscrivi col nuovo, nello stile del documento.
- **Storia** — decisione con data, voce di errore risolto, cronologia, changelog. Non la riscrivi:
  aggiungi sotto, una volta sola, `> **Superato il <dal>:** ora <nuovo>.`
- **Dubbio** — tutto il resto, e ogni caso fuori dall'ambito "vale per". Raccoglili e chiedili
  all'utente **in un solo giro**, dopo aver sistemato le prime due caselle.

Una memoria che diventa falsa per intero si cancella, e si toglie la sua riga dall'indice delle
memorie, se c'è.

**Fatto quando:** ogni risultato è corretto, marcato come storia o deciso dall'utente.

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

- File della KB e registro: un commit locale dei soli file toccati.

```bash
git -C "$CLOSEYOURIT_KB_ROOT" add -- <file toccati> superseded.md
git -C "$CLOSEYOURIT_KB_ROOT" commit -m "docs: <vecchio> superseded by <nuovo>" -- <file toccati> superseded.md
```

Il push lo decide l'utente.

**Fatto quando:** pagine aggiornate, memorie corrette, riga nel registro, commit fatto.

## 6. Il resoconto

Per ogni posto: cosa è stato corretto, cosa è rimasto come storia, cosa ha deciso l'utente. Poi
l'elenco dei file **fuori** dai tre posti che citano ancora il vecchio (`CLAUDE.md`, `AGENTS.md`,
`README.md` dei repository sotto `$CLOSEYOURIT_REPOS_ROOT`, se impostata): non si toccano, si
segnalano.

**Fatto quando:** il resoconto è dato.
