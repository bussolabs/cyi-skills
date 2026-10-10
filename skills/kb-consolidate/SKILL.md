---
name: kb-consolidate
description: "File accepted CloseYourIt knowledge pages into the knowledge-base repo and record the consolidation."
disable-model-invocation: true
---

# Consolidare le pagine accettate

Una pagina accettata è già cercabile, ma la fonte di verità è il file versionato nella tua
knowledge base. Questo passaggio chiude il cerchio.

Prerequisiti: `cyi whoami` autenticato; se non lo è, fermati e dillo.

La cartella della knowledge base è `$CLOSEYOURIT_KB_ROOT`. Se è vuota o non esiste, dillo e fermati:
non indovinare mai un percorso.

## 1. Cosa manca

```bash
cyi kb list --awaiting-consolidation --per 50   # --per 50: tutta la coda in una pagina
```

Lista vuota → dillo e fermati. Per ogni riga prendi il contenuto completo con `cyi kb show <id>`
(corpo + sezione tecnica).

**Fatto quando:** hai il `cyi kb show` di ogni riga, oppure hai detto all'utente che la lista è vuota.

## 2. Scegliere la sezione

Apri il `README.md` o l'`AGENTS.md` della knowledge base, se li ha: lì sono scritte le sue
convenzioni (sezioni, nomi dei file, formato). Seguile. Se non ne ha, guarda le cartelle e i file
esistenti e imita quelli.

Scegli la cartella per tipo di contenuto: errore risolto (col messaggio esatto), regola trasversale,
cosa specifica di uno stack, infrastruttura, procedura ripetibile, dominio di un progetto. Usa le
cartelle che la knowledge base ha già; non inventarne di nuove senza motivo.

Nel dubbio fra due sezioni, scegli quella in cui la cercheresti col `grep` fra sei mesi.

**Fatto quando:** ogni pagina ha un percorso di destinazione preso dalle convenzioni della knowledge base.

## 3. Scrivere il documento

Segui il formato della knowledge base: titolo, nome del file e stile come gli altri documenti della
sezione (tabelle dense, blocchi comando verbatim, solo prosa che serve).

Se il documento esiste già, **aggiungi al file esistente**.

Se la sezione degli errori risolti ha un formato rigido, rispettalo alla lettera. Una voce completa
contiene, in qualunque formato: il sintomo con il messaggio d'errore ESATTO (testo cercabile), il
contesto, la data, la causa root in 1-3 righe, la soluzione finale (solo ciò che HA risolto), un
riferimento e dei tag. Se la knowledge base numera le voci, il numero è progressivo: guarda l'ultimo
usato nel file prima di sceglierlo.

**Fatto quando:** file nella sezione scelta, nel formato della knowledge base; voci di errore complete, con numero nuovo se la knowledge base le numera.

## 4. Aggiornare l'indice

Se la knowledge base tiene degli indici scritti a mano (per esempio un `INDEX.md` per sezione),
vanno tenuti allineati:

- documento nuovo in una sezione → riga nell'indice di quella sezione;
- voce nuova in una sezione con conteggi → aggiorna anche il conteggio;
- documento che serve sempre → valuta una riga nella mappa rapida del file di istruzioni principale
  della knowledge base.

**Fatto quando:** ogni documento nuovo ha la sua riga nell'indice, se la knowledge base ne ha, e i conteggi tornano.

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
