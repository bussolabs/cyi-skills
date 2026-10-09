---
name: kb-propose
description: "Propose durable knowledge from the work just done (a solved error with its symptom, a decision with its reason, a hidden trap) as a CloseYourIt KB page held for human review. Use at the end of a session, when an end-of-session hook asks, or when asked to save what was learned."
---

# Knowledge inbox

Proporre ciò che merita di sopravvivere alla sessione. Una **proposta** (pagina creata in review,
in attesa della decisione dell'utente) costa dieci secondi di lettura e un clic per scartarla — ma
una knowledge base piena di appunti mediocri costa ogni risposta futura.

Prima di tutto `cyi whoami`; se non è autenticato, fermarsi e dirlo.

## Cosa merita una pagina

Proporre solo se è tutte e tre le cose: **duratura** (vera il mese prossimo), **non ovvia** (non
deducibile leggendo il codice o `git log`) e **costosa da riscoprire** (oggi è costata tempo vero).

- Un errore risolto: il messaggio esatto, perché succedeva, la correzione che ha funzionato.
- Una decisione presa: le opzioni, la scelta, il motivo — prima che il motivo si dimentichi.
- Una trappola: comportamento dell'infrastruttura o di un servizio esterno, un limite che fallisce in
  modo inatteso.
- Una procedura rifatta a memoria più di una volta.

Tutto il resto resta fuori, ciascuno al suo posto:

- Ciò che il diff, il ticket o il changelog già dicono: resta lì.
- Trappole tecniche di stack scoperte scrivendo codice («Rails fa X», «lo spec era verde per il motivo
  sbagliato»), rifiutate in massa come pagine: vanno nelle istruzioni per agenti del repo
  (`AGENTS.md` / `CLAUDE.md`), col perché, e in un test che le presidia.
- Stato temporaneo (un servizio giù adesso, un branch in lavorazione, una coda oggi), output di
  debug, tentativi falliti, il racconto del percorso, ciò che un comando direbbe in pochi secondi.
- Segreti — token, chiavi, stringhe di connessione, hostname privati con credenziali: la pagina
  documenta il vault, il progetto e come recuperarlo, mai il valore.

Nel dubbio, tacere. Il silenzio non costa niente; il rumore lo paga il RAG.

**Fatto quando:** l'appunto supera i tre criteri e nessuna voce dell'elenco, o si è deciso di tacere.

## Prima di scrivere: cercare un duplicato

Obbligatorio, due volte:

```bash
cyi kb search <le parole che scriverebbe chi cerca in futuro>
cyi kb list --status rejected --per 50   # --per 50: i rifiuti stanno in una pagina sola
```

Una pagina abbastanza vicina già pubblicata → aggiornare quella (`cyi kb update`) al posto di una
gemella. Lo stesso appunto già **rifiutato** → lasciar perdere: riproporlo trasforma una decisione in
una seccatura ricorrente.

**Fatto quando:** i due comandi sono girati e l'esito è uno: pagina nuova, `cyi kb update` o rinuncia.

## Scriverla

Titolo `# <Area> — <Argomento>`. Stile: `references/scrittura.md` della skill `cyi:tickets-manage` — il
risultato, non la narrazione; un'idea per riga. Il server accetta solo ciò che rispetta
`references/formati-kb.md` della skill `cyi:tickets-manage` (`R422-KNOWLEDGE-012`/`013`):

- Due file. Il corpo (`--body-file`, max 4.000 caratteri) in parole semplici; codice, classi, file e
  comandi solo nella parte tecnica (`--tech-spec-file`, max 1.500). Un corpo tecnico è rifiutato con
  `R422-KNOWLEDGE-012`, anche sotto un titoletto «tecnico».
- Il corpo inizia con `Formato: <troubleshooting|procedura|accessi di test|decisione|riferimento|panoramica>`;
  `troubleshooting` vuole `## Sintomo` (messaggio verbatim), `## Causa`, `## Correzione`, `## Verifica`.
- Almeno due `--tag`, il primo è l'area.
- Il `kind` segue il formato: `decision` per decisione, `guide` per procedura e accessi di test,
  `note` per troubleshooting, riferimento e panoramica.

Ciò che non ci sta è una seconda pagina.

`--review-note` è una riga sola, sotto i 240 caratteri, che risponde solo a «perché vale la pena
tenerla?». È ciò che l'utente legge in coda prima di decidere, non un riassunto della pagina.

**Fatto quando:** due file entro i tetti, corpo aperto da `Formato:`, due tag, review note < 240 caratteri.

## Proporla

Il progetto è quello del repository su cui si sta lavorando. Il corpo si scrive su un file, così il
markdown lungo resta fuori dalla riga di comando:

```bash
cyi kb create --project <KEY> --title "<Area> — <Argomento>" --kind <note|decision|guide> \
  --body-file <corpo> --tech-spec-file <parte tecnica> --tag <area> --tag <altro> \
  --in-review --review-note "<perché vale la pena tenerla>"
```

`--in-review` tiene la pagina in Revisione: omesso, la pagina esce già pubblicata.

Poi riportare il titolo e che la proposta attende in **Knowledge → Revisione**: è una proposta, non
una pagina pubblicata, e l'utente può scartarla.

**Fatto quando:** `cyi kb create` ha risposto e l'utente ha il titolo della proposta in Revisione.

## Dopo che l'utente ha accettato

Una pagina accettata resta elencata in `cyi kb list --awaiting-consolidation` finché non diventa un
documento versionato nel repository della knowledge base, se il progetto ne tiene uno. Quel passo
non è di questa skill.
