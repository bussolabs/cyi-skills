---
name: product-ideas-scout
description: "Scout outside sources (Product Hunt, Show HN, BetaList, competitor sites) for features and unmet needs a product tracked on CloseYourIt could build. Use for «cerca idee», «cosa fanno i concorrenti», competitor features."
allowed-tools: Read, Grep, Glob, Bash
---

# CloseYourIt Idea Scout

Un'idea presa fuori vale solo se il prodotto **non la fa già** e se **non è già tra le idee**. Il
lavoro vero di questa skill è quel doppio controllo; la ricerca sul web è la parte facile.

## Prerequisiti

- Prima del primo `cyi` esegui `cyi whoami >/dev/null`: verifica il login senza stampare il prefisso del token.
- Web: uno strumento di ricerca e lettura pagine, se l'agente ne ha uno (gli esempi usano la CLI
  `firecrawl`; un altro va bene uguale). Un browser solo se una pagina non si legge altrimenti.
- File scaricati nella scratchpad della sessione, mai nel repository.

## Modalità

- **Report** (default): fonti lette, idee candidate, idee scartate con il motivo. Nessuna scrittura.
- **Idee**: solo su richiesta esplicita («aggiungi», «salva», «crea le idee»). Le mutazioni ammesse
  sono `ideas create`, `ideas comment`, `ideas link`. `ideas delete` è irreversibile (vuole
  `--confirm`) e si usa solo per un doppione creato in questa sessione, con l'ok dell'utente.

## 1. Sapere cosa il prodotto è oggi

Pagine da conoscere: `cyi kb context`. Mappa funzioni × piattaforme, se popolata: `cyi matrix --help`.

Poi la documentazione del prodotto nei repository dell'utente: README, panoramica, roadmap (comprese
le parti «scartate» o «rimandate»), se esistono. Dove stanno lo dice `cyi kb context` o il repository
corrente; se non si trovano, chiedere all'utente invece di indovinare.

**Fatto quando:** `cyi kb context` ha risposto, la matrice è letta o dichiarata vuota, e la
documentazione del prodotto trovata (panoramica, roadmap) è letta per intero o dichiarata assente.

## 2. Caricare TUTTE le idee esistenti

`cyi ideas list` è paginato (10 per pagina). Leggere `meta.total_pages` e scorrerle tutte,
comprese le archiviate:

```bash
cyi ideas list -p <KEY> --json --sort recent --page N              # N = 1..total_pages
cyi ideas list -p <KEY> --json --status archived --page N
```

Tenere titolo, problema e soluzione di ciascuna: servono al passo 5.

**Fatto quando:** lette tutte le pagine da 1 a `meta.total_pages`, sia delle idee in elenco sia delle
archiviate, e ogni idea ha titolo, problema e soluzione annotati.

## 3. Cercare fuori

| Fonte | Cosa rende | Come |
|---|---|---|
| Home Product Hunt | lanci del giorno **e** le loro «Hypership requests»: richieste degli utenti con stato (Open, Shipped) = bisogni espliciti | `firecrawl scrape https://www.producthunt.com --only-main-content` |
| Classifica settimanale PH | i 20-30 lanci più votati della settimana ISO | `.../leaderboard/weekly/<anno>/<settimana>` |
| Pagina prodotto PH | descrizione del maker, commenti, thread del forum («come fate a…») | `.../products/<slug>` |
| Ricerca per tema | concorrenti del dominio | `firecrawl search "site:producthunt.com/products <tema> <anno>"` |
| Pagine `/alternatives` e `/reviews` PH | pro e contro ricorrenti dei concorrenti | scrape |
| Show HN | lanci tecnici, commenti critici | `https://news.ycombinator.com/show` |
| BetaList | prodotti prima del lancio | `https://betalist.com` |
| Sito indicato dall'utente | elenco funzioni, prezzi, promesse | scrape della home + `firecrawl map` |

Le pagine topic di Product Hunt (`/topics/...`) spesso danno 404: preferire ricerca e pagine prodotto.
I temi si scelgono dalle aree del prodotto lette al passo 1.

**Fatto quando:** ogni fonte della tabella è letta, segnata con il suo errore o dichiarata fuori
tema (es. nessun sito indicato), e ogni candidata porta il link alla pagina da cui viene.

## 4. Verificare che il prodotto non lo faccia già

Per ogni candidata, prima di proporla, cercare nel codice di tutti i repository del prodotto
(modelli, rotte, librerie, CLI) e nella sua documentazione. Esempio:

```bash
grep -rliE '<parola chiave>' <repository>/<cartelle del dominio>   # one pass per repository of the product
```

Esito per ogni candidata: **assente**, **parziale** (dire cosa c'è e cosa manca) o **già fatta**
(scartata, con il file che lo prova).

**Fatto quando:** ogni candidata ha uno dei tre esiti, con cosa c'è e cosa manca per **parziale** e
con il file per **già fatta**.

## 5. Deduplicare contro le idee

Confrontare il **problema**, non il titolo: «Bacheca pubblica di idee» e «Portale pubblico roadmap &
feedback» sono la stessa idea. Esiti:

- stesso problema → **commento** sull'idea esistente con lo spunto nuovo, niente idea nuova;
- estende un'idea esistente → `ideas create --evolves <ID>`;
- vicina ma diversa → idea nuova + `ideas link <nuova> <esistente>`.

**Fatto quando:** ogni candidata assente o parziale ha un esito — commento, `--evolves`, idea nuova
collegata o idea nuova — con l'ID dell'idea esistente confrontata, quando c'è.

## 6. Scrivere l'idea

Contenuto nella lingua del progetto e dell'utente (sono dati), stile di `references/scrittura.md`
della skill `cyi:tickets-manage`.

- `--title "<Area> · <Cosa>"` — area con gli stessi nomi delle idee esistenti.
- `--problem` — cosa manca oggi, con il riscontro del passo 4 («oggi c'è solo X»).
- `--solution` — la proposta, chiusa da «Spunto: <prodotto> (<cosa fa>)».
- `--risks` — obbligatorio quando tocca produzione, dati personali, costi AI o accesso pubblico.

**Fatto quando:** ogni idea da proporre ha titolo `<Area> · <Cosa>`, problema con il riscontro del
passo 4, soluzione chiusa da «Spunto:» e rischi dove servono; in modalità **Idee**, ogni
`ideas create` ha risposto con il suo ID.

## Contratto di output

1. **Idee nuove** (o create): titolo, prodotto che l'ha ispirata, cosa manca oggi, rischio.
2. **Unite a idee esistenti**: quale idea, cosa è stato aggiunto.
3. **Scartate**: già fatte (con la prova) o fuori dal prodotto.
4. **Fonti lette** e limiti (pagine in errore, periodo coperto).

## Errori comuni

| Errore | Correzione |
|---|---|
| Deduplicare solo sulla prima pagina di `ideas list` | Scorrere tutte le `total_pages` |
| Proporre qualcosa che esiste già con un altro nome | Passo 4 prima di scrivere; cercare anche i sinonimi |
| Copiare la funzione del concorrente | Scrivere il problema che risolve per questo prodotto |
| Idee fuori dal perimetro del prodotto | Scartarle nel report con il motivo |
| Mettere un `delete` nello stesso comando di altre scritture | Una scrittura irreversibile va da sola, dopo l'ok |
