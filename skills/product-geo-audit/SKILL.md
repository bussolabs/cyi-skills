---
name: product-geo-audit
description: "GEO audit: how AI assistants (ChatGPT, Gemini, Claude, Perplexity, AI Overviews) see, retrieve and cite a site, from crawler access and llms.txt to measured brand mentions. Use for GEO, AEO, LLM visibility, «perché ChatGPT non cita il prodotto»."
allowed-tools: Read, Grep, Glob, Bash
---

# CloseYourIt GEO Auditor

Misurare se gli assistenti AI possono leggere il sito, se lo citano, e cosa citano al suo posto.

`cyi:product-seo-audit` è la skill gemella e copre la ricerca classica. Le due si sovrappongono
per metà — indicizzabilità, canonical, contenuto raggiungibile — e quella metà **si prende dalla
gemella**: se l'audit SEO è già stato eseguito, si riusa il suo JSON al posto di un nuovo crawl.

## Routing obbligatorio

Vale il protocollo comune (`references/protocollo-audit.md` della skill `cyi:tickets-manage`). In più, per
questa skill:

1. Dall'`AGENTS.md` o `CLAUDE.md`: stack di rendering, lingue e host canonico cambiano cosa conta
   come difetto. Un sito interamente client-side è un caso diverso da un server-rendered, non un
   caso peggiore dello stesso.
2. Per la ricerca classica — indice, canonical, Core Web Vitals, keyword — passare a
   `cyi:product-seo-audit`. Se il sito non è indicizzato su Google e Bing, quella viene prima:
   la maggior parte delle citazioni AI passa da quegli indici.

**Fatto quando:** protocollo e `AGENTS.md`/`CLAUDE.md` letti, e deciso se l'audit SEO va fatto prima.

## Modalità

Come nel protocollo: anche dopo «perché ChatGPT non nomina il prodotto», `robots.txt`, il WAF e il contenuto restano com'erano.

## Delimitare l'audit

1. Risolvere l'host canonico e le lingue servite. La visibilità AI si misura per lingua: un prodotto
   citato in inglese può essere invisibile in un'altra lingua, perché il recupero pesca da fonti diverse.
2. Risolvere progetto e autenticazione come nel protocollo.
3. Farsi dare dall'utente **il nome del brand, i concorrenti e le domande vere** che un cliente
   porrebbe. Il flusso 3 parte solo con tutti e tre; se ne manca uno, il report lo dice e i prompt
   restano da scegliere con l'utente. Se l'utente crede di «insegnare» il prodotto a un assistente
   parlandoci: inizio di `references/offsite-presence.md`.

**Fatto quando:** host canonico, lingue, progetto (o il suo salto dichiarato) e i tre input
dell'utente sono fissati nel perimetro, oppure il flusso 3 è dichiarato saltato.

## Raccogliere prove — tre flussi indipendenti

### 1. Accesso: gli assistenti possono leggere il sito?

```bash
scripts/geo_access_report.py https://example.com --json /tmp/geo.json
scripts/geo_access_report.py https://example.com --rendered   # quanto contenuto dipende dal JS
```

Lo script registra `robots.txt` per ogni crawler AI noto, la risposta del sito **con lo User-Agent
di quel crawler** (l'unico modo per vedere un WAF a monte di robots.txt), `llms.txt` e i segnali di
citabilità di ogni pagina. È il flusso deterministico: qui un rilievo è **Confermato**, il resto è
ipotesi. Prima di trasformare il JSON in rilievi leggere `references/ai-crawler-access.md` (crawler
di addestramento contro recupero, soglie e comandi `jq`, ordine di priorità).

### 2. Citabilità: il contenuto è nella forma che viene ripresa?

Da misurare sul JSON del flusso 1: paragrafi che rispondono prima di spiegare, heading in forma di
domanda, dati con una fonte e una data, schema `Organization`/`Product`/`FAQPage` coerente, `sameAs`
che collega le identità, nome del brand identico ovunque. Per dare un voto oltre al conteggio, o per
scrivere un rilievo di contenuto, leggere `references/citable-content.md`.

### 3. Presenza: cosa viene citato al posto tuo

Due misure, entrambe necessarie: **a. la matrice dei prompt** — le domande vere poste agli
assistenti, almeno 3 esecuzioni per prompt e lingua, via API (`scripts/geo_assistant_probe.py` sotto
`cyi personal run`) o dal browser, aggregate con `scripts/geo_prompt_matrix.py`; **b. le fonti** — dai domini
citati, verificare con lo strumento di scraping disponibile (per esempio `firecrawl`) se
il brand compare lì. Prima di costruire o eseguire la matrice
leggere `references/offsite-presence.md` (comandi, `--dry-run`, limiti di API e browser, rimedi).
Un sito illeggibile **e** assente ovunque ha due problemi distinti, con due rimedi distinti.

**Fatto quando:** JSON del flusso 1 su ogni crawler e pagina sondata, citabilità misurata su quel
JSON, matrice con almeno 3 esecuzioni per prompt e lingua (o flusso 3 saltato con il motivo).

## Verificare ogni candidato

Vale il gate condiviso in `references/rilievi.md` della skill `cyi:tickets-manage`. In più, per un rilievo GEO servono:

1. l'URL esatto o il prompt esatto, con la lingua e la data;
2. il valore misurato contro una soglia dichiarata — «`GPTBot` riceve 403 su tutte e 6 le URL
   sondate», «citato in 1 esecuzione su 12», non «poca visibilità AI»;
3. il comando che lo riproduce, o il numero di esecuzioni da cui viene la frequenza;
4. l'impatto concreto: non recuperabile, recuperabile ma non citabile, citabile ma mai scelto,
   citato male;
5. una ricerca attiva di ciò che lo smentirebbe — un blocco degli AI bot può essere una decisione
   deliberata dell'utente, e allora il rilievo è che la decisione ha un costo, non che è un difetto.

La gravità segue l'ordine di `references/ai-crawler-access.md`: prima chi non può leggere, poi chi
legge ma non trova nulla da citare, poi chi trova ma preferisce altro.

**Fatto quando:** ogni candidato che passa il gate comune e questi requisiti è un rilievo; ogni altro sta tra le ipotesi.

## Deduplicare e materializzare i ticket

Come nel protocollo. In più: «il WAF blocca 5 crawler AI» è un ticket, non 5; User-Agent,
frequenze e comandi stanno nell'analisi tecnica; delle risposte degli assistenti si cita solo
l'estratto pertinente. Cosa non entra mai in un ticket: fine di `references/offsite-presence.md`.

**Fatto quando:** ogni rilievo ha il suo destino scritto nel report.

## Contratto di output

Come nel protocollo, con i rilievi ordinati per impatto. Per ognuno, in più: cosa è stato misurato
e su quante esecuzioni. Prima delle ipotesi, la baseline della matrice dei prompt (tasso di
menzione e share of voice, con la data — serve a confrontare fra tre mesi). Il volume di chi pone
davvero quelle domande si dichiara non misurabile.
