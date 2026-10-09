---
name: kb-init
description: "Snapshot the current repository into CloseYourIt knowledge pages: overview, module map, conventions, deploy."
disable-model-invocation: true
---

# KB init — la fotografia del progetto

Dare alla knowledge base di CloseYourIt una **fotografia** (il set di pagine `kb-init:*` descritto
sotto) leggibile del sistema: cosa fa il prodotto, com'è organizzato, con che convenzioni si lavora,
come si rilascia. Le pagine alimentano la ricerca, i pannelli correlati e soprattutto «Scrivi il
ticket per me», che le include sempre nel proprio contesto.

## Invarianti

1. Per primo `cyi whoami | sed '/^Token:/d'`, che tiene il token fuori dall'output; se non
   autenticato, chiedere all'utente di lanciare `cyi login` e fermarsi.
2. Il repository si **legge soltanto** (niente build, install, migration o scritture); i file di
   lavoro vanno nella scratch directory della sessione.
3. Le pagine documentano il vault e il nome della variabile; il valore di un segreto e gli hostname
   privati con credenziali restano fuori, in ogni forma.
4. Le bozze si mostrano all'utente e si pubblicano **solo dopo la sua conferma**.

## Risoluzione del progetto

La key si trova con la regola «La key del progetto» della skill `cyi:tickets-manage` (`SKILL.md`). Nessun
candidato o più di uno → chiedere all'utente: la fotografia sul progetto sbagliato inquina due
knowledge base.

**Fatto quando:** `cyi projects show <KEY>` risponde per l'unica key trovata o indicata dall'utente.

## Analisi del codebase (read-only)

Leggere quanto basta a scrivere pagine vere, non un inventario:

- manifesti e lockfile (`Gemfile`, `package.json`, `pubspec.yaml`, `pyproject.toml`, …) → stack e
  dipendenze portanti;
- struttura delle cartelle e namespace/moduli principali → dove vive cosa;
- `README`, `CLAUDE.md`/`AGENTS.md`, `docs/` → scopo del prodotto, comandi, glossario;
- config di deploy e CI (`config/deploy*.yml`, `.github/workflows/`, `Dockerfile`) → come si
  rilascia e dove gira;
- schema/migration (se presenti) → i domini dati principali.

**Fatto quando:** ogni fonte dell'elenco presente nel repo è stata letta e il `git status` è invariato.

## Il set canonico di pagine

Le pagine seguono il formato `overview` («panoramica») di `references/formati-kb.md` della skill
`cyi:tickets-manage`: è lo stesso che il revisore del server applica alla pubblicazione. Da 3 a 4 pagine,
titoli fissi (il rilancio riscrive le stesse); `<Progetto>` è il nome del prodotto:

| pagina | titolo |
|---|---|
| stack | `<Progetto> — Panoramica: stack` (cosa fa il prodotto, stack, rimandi alle altre) |
| moduli | `<Progetto> — Panoramica: moduli` |
| comandi | `<Progetto> — Panoramica: comandi` (convenzioni e comandi) |
| deploy | `<Progetto> — Panoramica: deploy` (solo se il repo lo dice) |

Ogni pagina, per passare il controllo del server:

- **prima riga del body** esattamente `Formato: panoramica`; **kind** `note`;
- titolo con il trattino lungo `—` fra due spazi, come in tabella;
- **tag** `<progetto>` (il nome in minuscolo, che fa da Area) e `kb-init`;
- una sezione **Fonte** con i file letti e la data; la pagina stack cita le altre con
  `[[<Progetto> — Panoramica: moduli]]` e simili.

Registro doppio, come tutta la knowledge base:

- **body** (mirare a 2500–3500 caratteri, tetto 4000): linguaggio semplice, comprensibile da chi
  non è tecnico. È ciò che il compose passa al modello per scrivere descrizione e scenari: nomi di
  prodotto giusti, concetti, cosa fa il sistema, ogni sigla spiegata.
- **tech_spec** (sotto 1450 caratteri: sopra, il server la rifiuta come compressa): il gergo —
  namespace, path, versioni, comandi esatti.

**Fatto quando:** ogni bozza ha titolo della tabella, prima riga `Formato: panoramica`, sezione
Fonte, body entro 4000 e tech_spec sotto 1450.

## Pubblicazione (previa conferma)

Prima, le pagine della fotografia che esistono già: `cyi kb list -p <KEY> --json`, tutte le pagine
fino a `meta.total_pages`, tenendo quelle con il tag `kb-init` o una `publication_key` che inizia
con `kb-init:` (i giri vecchi). Si abbinano per argomento; vanno dette all'utente, che saprà quali
verranno riscritte.

Poi, dopo la conferma, body e tech_spec in file della scratch directory, **la pagina stack per
ultima** (i suoi wikilink devono puntare a pagine che esistono già):

```bash
# pagina nuova
cyi kb create -p <KEY> --title "<titolo>" --kind note --tag <progetto> --tag kb-init \
  --body-file <file> --tech-spec-file <file-tech> --author-origin cyi:kb-init --json
# pagina che esiste già (senza -p: sostituirebbe i progetti della pagina)
cyi kb update <id> --title "<titolo>" --kind note --tag <progetto> --tag kb-init \
  --body-file <file> --tech-spec-file <file-tech> --author-origin cyi:kb-init --json
```

`cyi kb publish` non si usa: non manda i tag, e con il revisore acceso la pagina viene rifiutata.
Un rifiuto (422) elenca le regole violate: si corregge la bozza, la si rimostra all'utente e si
riprova. Revisore spento sull'istanza: la pagina entra senza verdetto, con lo stesso testo.
Revisore irraggiungibile (`R503-KNOWLEDGE-001`): la pagina non entra; ci si ferma e lo si dice.

**Pubblicate direttamente, non in review — è una decisione.** `related_to_project` lato server
considera solo le pagine pubblicate: una fotografia in review resterebbe fuori dal compose, che è
il motivo per cui esiste. La supervisione umana avviene qui, alla conferma delle bozze.

**Contratto col server:** il tag `kb-init` è ciò che il server usa per includere la fotografia in
ogni bozza, al massimo quattro pagine. Con un altro tag la fotografia esce in silenzio dalle bozze.

**Fatto quando:** ogni pagina confermata ha `create` o `update` riuscito, con il proprio `id`.

## Re-run

Il repository è la verità: il contenuto si riscrive per intero, senza merge manuale col testo
precedente. Le pagine già esistenti si aggiornano per `id`, mai affiancate da una nuova.

## Contratto di output

- Elenco delle pagine pubblicate o aggiornate, con id e titolo.
- Promemoria: la fotografia si rilancia quando l'architettura cambia davvero (nuovo dominio,
  cambio stack, cambio deploy), non a ogni feature.
