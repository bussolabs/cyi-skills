---
name: kb-consolidate
description: "File accepted CloseYourIt knowledge pages into the knowledge-base repo and record the consolidation."
disable-model-invocation: true
---

# Consolidare le pagine accettate

Una pagina accettata è già cercabile, ma la fonte di verità è il file versionato in
`$CLOSEYOURIT_KB_ROOT/`. Questo passaggio chiude il cerchio.

Prerequisiti: `cyi whoami` autenticato; se non lo è, fermati e dillo.

## 1. Cosa manca

```bash
cyi kb list --awaiting-consolidation --per 50   # --per 50: tutta la coda in una pagina
```

Lista vuota → dillo e fermati. Per ogni riga prendi il contenuto completo con `cyi kb show <id>`
(corpo + sezione tecnica).

**Fatto quando:** hai il `cyi kb show` di ogni riga, oppure hai detto all'utente che la lista è vuota.

## 2. Scegliere la sezione

| Contenuto | Dove |
|---|---|
| Errore risolto, col messaggio esatto | `troubleshooting/<dominio>.md` |
| Regola o convenzione trasversale | `global/<argomento>.md` |
| Cosa specifica di uno stack | `stacks/{rails,flutter,angular,nuxt}/<argomento>.md` |
| Server, rete, DNS, provider | `infra/<argomento>.md` |
| Procedura operativa ripetibile | `procedures/<nome>.md` |
| Dominio di un progetto | `projects/<progetto>/<file>.md` |

Nel dubbio fra due sezioni, scegli quella in cui la cercheresti col `grep` fra sei mesi.

**Fatto quando:** ogni pagina ha un percorso di destinazione preso dalla tabella.

## 3. Scrivere il documento

Formato della KB: il file apre col titolo `# <Area> — <Argomento>` (niente front matter), nome in
kebab-case, stile della sezione (tabelle dense, blocchi comando verbatim, solo prosa che serve).

Se il documento esiste già, **aggiungi al file esistente**.

`troubleshooting/` ha un formato rigido, da rispettare alla lettera:

```markdown
## [TS-<DOMINIO>-<NNN>] Titolo breve del sintomo

**Sintomo** (testo cercabile — incolla il messaggio d'errore ESATTO): `...`
**Stack/Contesto**: ...
**Data**: AAAA-MM-GG
**Causa root**: perché succede (1-3 righe).
**Soluzione finale**: il comando/diff/config che HA risolto — solo quello.
**Riferimento**: progetto, PR/commit, link.
**Tag**: parola1, parola2
```

L'`NNN` è progressivo per dominio: guarda l'ultimo usato nel file prima di sceglierlo.

**Fatto quando:** file nella sezione scelta, aperto dal titolo; voci `troubleshooting/` complete, `NNN` nuovo.

## 4. Aggiornare l'indice

Gli `INDEX.md` sono scritti a mano e vanno tenuti allineati:

- documento nuovo in una sezione → riga nella tabella dell'`INDEX.md` di quella sezione;
- voce nuova in `troubleshooting/` → aggiorna anche il conteggio nella tabella dei domini;
- documento che serve sempre → valuta una riga nella «Mappa rapida» di `$CLOSEYOURIT_KB_ROOT/CLAUDE.md`.

**Fatto quando:** ogni documento nuovo ha la sua riga nell'`INDEX.md` e i conteggi dei domini tornano.

## 5. Chiudere

```bash
KB="${CLOSEYOURIT_KB_ROOT:?knowledge base non configurata}"
git -C "$KB" add -- <file scritti in questa sessione>          # solo quelli: mai -A, ci sono lavori di altri
git -C "$KB" commit -m "docs(<area>): <descrizione>" -- <gli stessi file> \
  && cyi kb consolidate <page-id> --path <percorso/relativo.md>   # solo se il commit è riuscito
```

Il commit resta **locale**: il push lo decide l'utente.

Se durante la scrittura il testo migliora sensibilmente rispetto alla pagina, allinea anche quella
(`cyi kb update`): il RAG deve leggere la versione buona.

Alla fine riporta, per ogni pagina, titolo e percorso del file, e che `--awaiting-consolidation` è vuota.

**Fatto quando:** commit locale fatto, `cyi kb consolidate` riuscito per ogni pagina, lista vuota.
