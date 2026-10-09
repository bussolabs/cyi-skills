---
name: product-seo-audit
description: "SEO audit of a live site: indexability, structured data, hreflang, Core Web Vitals, on-page structure and content coverage. Use for SEO problems, pages not ranking or not indexed, meta tags, canonicals, sitemap or robots."
allowed-tools: Read, Grep, Glob, Bash
---

# CloseYourIt SEO Auditor

Produrre rilievi SEO che reggono all'esame: ognuno porta l'URL, il valore misurato, il comando che lo
dimostra e l'impatto sulla ricerca. Tutto il resto va tra le ipotesi.

## Routing obbligatorio

Vale il protocollo comune (`references/protocollo-audit.md` della skill `cyi:tickets-manage`). In più:

1. Dall'`AGENTS.md` o `CLAUDE.md`: target di deploy, host canonico, lingue e strategia di rendering
   cambiano che cosa conta come difetto.
2. Se nella sessione c'è una skill di SEO marketing (checklist ampia, senza misure e senza ticket),
   leggerla quando la richiesta pende verso la strategia invece che verso i difetti.
3. Il server scansiona già i siti dichiarati (`cyi seo-sites list`): i findings stanno in
   `cyi seo list` e si leggono **prima** di lanciare un crawl proprio.

Modalità come nel protocollo: anche dopo «audita la SEO» o «migliora la SEO» il sito resta com'è.

**Fatto quando:** protocollo e `AGENTS.md`/`CLAUDE.md` letti, esito di `cyi seo-sites list` annotato.

## Delimitare l'audit

1. Risolvere l'host canonico — apex contro `www`, HTTP contro HTTPS, slash finale. Auditare l'host
   non canonico produce un referto sui redirect e nient'altro.
2. Risolvere progetto e autenticazione come nel protocollo.
3. Dimensione del sito: `sitemap.xml`, numero di lingue, pagine prerenderizzate, renderizzate dal
   server o dal client. Da qui il budget di crawl e se `--rendered` è obbligatorio invece che opzionale.
4. Posizionamento, impression o «il traffico è calato»: chiedere l'accesso a Search Console, poi
   leggere `references/content-and-search.md` §Search Console (anche se l'accesso manca).

**Fatto quando:** host canonico, progetto, budget di crawl, `--rendered` e Search Console fissati nel perimetro.

## Raccogliere prove — tre flussi indipendenti

Prima di lanciare crawl o Lighthouse, e prima di concludere da un loro numero: `references/trappole.md`.

### 1. Il sito come servito, e come renderizzato

```bash
scripts/seo_site_report.py https://example.com --max-pages 200 --json /tmp/seo.json
scripts/seo_site_report.py https://example.com --max-pages 200 --rendered   # quando il JS conta
```

Va portato a termine: su un crawl parziale lo script salta il confronto sitemap↔link, che darebbe
orfane false. Prima di trasformare il JSON in rilievi leggere `references/technical-checks.md`: cosa
raccoglie lo script, ogni controllo con soglia e query `jq`, l'ordine di priorità fra problemi.

### 2. Lighthouse, su un campione di pagine

Categorie SEO e Performance su **ogni tipo di pagina**, non solo la home — home, elenco, dettaglio,
form, articolo. Misurare la produzione: una build locale misura un'altra macchina su un'altra rete.
I Core Web Vitals (LCP, INP, CLS) sono un input di ranking: soglie in `references/technical-checks.md`.

### 3. Segnali

- **Search Console**, quando disponibile: `references/content-and-search.md` §Search Console.
- **CloseYourIt SEO**: `cyi seo list`, `cyi seo show`, `cyi seo pages` (flag in `--help`): findings
  della scansione schedulata con le prove, e URL visitati. Un finding già lì si verifica e si
  riusa; uno solo del crawl proprio va detto tale. Sito non dichiarato: proporre `cyi seo-sites`.
- **CloseYourIt segnali**: 404 e 5xx non risolti su URL indicizzabili, distribuzione delle pageview
  (`cyi analytics`), gruppi di errore legati a percorsi scansionati. Elencare i ticket esistenti
  prima di stendere qualcosa.

**Fatto quando:** il crawl è arrivato in fondo (o il limite è dichiarato), Lighthouse ha girato in
produzione su una pagina per tipo, e `cyi seo list` e i segnali CloseYourIt sono letti.

## Verificare ogni candidato

Vale il gate condiviso in `references/rilievi.md` della skill `cyi:tickets-manage`. In più, per un rilievo SEO servono:

1. l'URL esatto — o `path:riga` quando la causa è nel sorgente;
2. il valore misurato contro una soglia dichiarata: «title di 214 caratteri, troncato nei risultati
   oltre i 60 circa», non «title troppo lungo»;
3. il comando che lo riproduce;
4. l'impatto concreto sulla ricerca: non indicizzata, posiziona sotto il suo potenziale, perde lo
   snippet, divide l'autorità fra duplicati, spreca budget di crawl;
5. una ricerca attiva di ciò che lo smentirebbe — un canonical che rende il duplicato voluto, un
   `noindex` intenzionale, un redirect che è una migrazione pianificata.

Giudizi su contenuto, intento e parole chiave: quasi sempre `Alto` o `Ipotesi`, mai vestiti da
misure; prima di scriverne uno leggere `references/content-and-search.md`. La gravità segue
l'impatto sulla ricerca: una pagina esclusa dall'indice viene prima di una meta description mancante.

**Fatto quando:** ogni candidato che passa il gate comune e questi requisiti è un rilievo; ogni altro sta tra le ipotesi.

## Deduplicare e materializzare i ticket

Come nel protocollo. In più: un finding del server diventa ticket solo con `cyi seo promote <ID>`,
che tiene collegamento e dedup lato server; URL, valori misurati, comandi e soglie stanno
nell'analisi tecnica.

**Fatto quando:** ogni rilievo ha il suo destino scritto nel report.

## Contratto di output

Come nel protocollo, con i rilievi ordinati per impatto sulla ricerca. Per ognuno, in più: URL
coinvolti (con il conteggio quando sono molti) e valore misurato contro soglia.
