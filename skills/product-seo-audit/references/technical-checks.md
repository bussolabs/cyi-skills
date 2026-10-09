# Controlli tecnici

Ogni voce: cosa si controlla, la soglia, il comando che la dimostra, e perché conta per la ricerca.
Le soglie non sono regole di Google — sono i valori oltre i quali vale la pena guardare. Un rilievo
senza il suo numero non è un rilievo.

`SITE` è l'host canonico. `REPORT` è il JSON prodotto da `seo_site_report.py --json`.

## Cosa raccoglie lo script

Lo script raccoglie fatti e non assegna gravità: status e catene di redirect, title, description,
canonical, direttive robots, hreflang, struttura degli heading, JSON-LD, numero di parole, link,
`alt` mancanti, più i fatti che emergono solo dal confronto fra pagine — orfane, title duplicati,
hreflang non reciproci, pagine senza `h1`.

---

## Indicizzabilità

Prima di tutto il resto: una pagina esclusa dall'indice rende irrilevante ogni altra ottimizzazione.

| Controllo | Soglia | Comando |
|---|---|---|
| `noindex` su pagine che dovrebbero indicizzarsi | zero atteso | `jq '.cross_page.noindex' $REPORT` |
| `X-Robots-Tag` negli header | idem, spesso dimenticato | `curl -sI $SITE/pagina \| grep -i x-robots` |
| robots.txt che blocca risorse necessarie al render | CSS e JS devono essere accessibili | `curl -s $SITE/robots.txt` |
| Pagine che rispondono ≠ 200 | zero fra le URL in sitemap | `jq '.cross_page.non_200' $REPORT` |

Un `Disallow` non toglie una pagina dall'indice: le impedisce di essere letta. Se va rimossa
dall'indice serve `noindex` **e** la pagina deve restare crawlabile perché la direttiva venga vista.

## Canonical

| Controllo | Soglia | Perché conta |
|---|---|---|
| Ogni pagina indicizzabile ha un canonical | 100% | Senza, i duplicati competono fra loro |
| Canonical assoluto, non relativo | sempre | Un canonical relativo su un host errato consolida verso l'host errato |
| Canonical che punta altrove | intenzionale o difetto | `jq '.cross_page.canonical_points_elsewhere' $REPORT` |
| Coerenza con l'host canonico | apex ↔ www, http ↔ https | Un mismatch divide l'autorità su due URL |

Segnalare un canonical incrociato solo dopo aver verificato che non sia deliberato: sulle pagine
paginate o filtrate spesso lo è.

## Sitemap e robots

| Controllo | Soglia | Comando |
|---|---|---|
| `sitemap.xml` raggiungibile e referenziata da robots.txt | entrambe | `curl -s $SITE/robots.txt \| grep -i sitemap` |
| Solo URL canoniche, indicizzabili, 200 | 100% | confronto in `$REPORT` |
| Pagine orfane (in sitemap, non raggiungibili dai link) | zero | **solo a crawl completo** |
| Pagine raggiungibili ma assenti dalla sitemap | zero | idem |

Il confronto sitemap↔link vale solo se il crawl si è svuotato. Lo script rifiuta di riportarlo
altrimenti, e fa bene: a crawl parziale segnalerebbe come orfane le pagine non ancora visitate.

## Struttura on-page

| Controllo | Soglia | Note |
|---|---|---|
| Un `<h1>` per pagina | esattamente 1 | Zero è il difetto più frequente e il più invisibile |
| Livelli di heading senza salti | h1→h2→h3 | Un salto h1→h3 confonde la gerarchia |
| `<title>` presente e unico | ~50–60 caratteri visibili | Oltre, viene troncato nei risultati |
| Meta description presente e unica | ~150–160 caratteri | Non è un fattore di ranking: lo è di click |
| Immagini con `alt` | tutte quelle informative | `alt=""` è corretto per le decorative |

Un `h1` in `sr-only` è valido: conta per il documento anche se non si vede. Un `h1` **assente** no.

## Structured data

| Controllo | Soglia | Comando |
|---|---|---|
| JSON-LD sintatticamente valido | zero errori di parsing | `jq '[.pages[].served.jsonld[]? \| select(.valid==false)]' $REPORT` |
| Tipi coerenti col contenuto | Article su articoli, Person su bio | ispezione |
| Presente nell'HTML servito, non solo nel DOM | preferibile | confronto `--rendered` |
| Validazione ufficiale | nessun errore | https://search.google.com/test/rich-results |

Lo schema iniettato via JS viene spesso letto da Google, ma non sempre e non subito. Se compare solo
dopo il rendering, riportarlo come fatto e lasciare la decisione al team.

## Multilingua

| Controllo | Soglia | Comando |
|---|---|---|
| hreflang reciproci | 100% | `jq '.cross_page.hreflang.non_reciprocal' $REPORT` |
| `x-default` dichiarato | su tutte le pagine con alternative | `jq '.cross_page.hreflang.pages_without_x_default' $REPORT` |
| Codici lingua validi | ISO 639-1, opzionale regione | `jq '.cross_page.hreflang.languages_declared' $REPORT` |
| `<html lang>` coerente con l'hreflang della pagina | sempre | ispezione |
| Ogni alternativa risponde 200 | 100% | crawl completo |

Un hreflang che non torna indietro viene ignorato. È il difetto multilingua più comune e non produce
alcun errore visibile.

## Core Web Vitals

Soglie "buone" secondo Google, misurate sul campo (CrUX) o in laboratorio (Lighthouse):

| Metrica | Buono | Da migliorare | Scarso |
|---|---|---|---|
| LCP | ≤ 2,5 s | ≤ 4,0 s | > 4,0 s |
| INP | ≤ 200 ms | ≤ 500 ms | > 500 ms |
| CLS | ≤ 0,1 | ≤ 0,25 | > 0,25 |

Lighthouse non misura INP: riporta TBT, che ne è un proxy di laboratorio. Per l'INP reale servono
dati di campo — CrUX o RUM.

I dati di laboratorio con throttling simulato oscillano: prendere la mediana di 3–5 esecuzioni prima
di dichiarare un delta inferiore a mezzo secondo.

## Rendering

| Controllo | Cosa dice |
|---|---|
| Contenuto principale presente nell'HTML servito | Il crawler lo vede al primo passaggio |
| Link di navigazione presenti senza JS | Le pagine sono scopribili senza rendering |
| Differenze fra servito e renderizzato | `jq '[.pages[] \| select(.render_delta)]' $REPORT` |

Un sito interamente client-side viene indicizzato, ma più lentamente e con meno garanzie. Se il
contenuto compare solo dopo il JS, è un fatto da riportare — non necessariamente un difetto.

## Agenti AI

Categoria emergente, riportare come informativa finché non si stabilizza:

- `llms.txt` alla radice: se presente deve avere un H1, una descrizione non stringata e almeno un
  link. Assente non è un difetto; malformato sì.
- Albero di accessibilità ben formato: l'audit "agentic browsing" di Lighthouse deriva da un
  sottoinsieme dei controlli di accessibilità. Risolti quelli, passa.
- Contenuto raggiungibile senza JS: vale per i crawler classici e per gli agenti.

## Ordine di priorità

Quando più problemi convivono, questo è l'ordine di impatto:

1. Pagine escluse dall'indice che dovrebbero esserci.
2. Canonical o duplicati che dividono l'autorità.
3. Errori di server o link rotti su URL indicizzate.
4. Struttura on-page assente — `h1`, `title`.
5. Core Web Vitals fuori soglia.
6. Structured data mancante o non valido.
7. Meta description e rifiniture del snippet.
