# Accesso dei crawler AI

Ogni voce: chi è il crawler, a cosa serve davvero, cosa cambia bloccarlo, e come si verifica.
`SITE` è l'host canonico. `REPORT` è il JSON prodotto da `geo_access_report.py --json`.

La distinzione che regge tutto il capitolo: **addestramento** e **recupero** sono due cose diverse,
fatte da bot diversi. Bloccare il primo non toglie le citazioni. Bloccare il secondo le toglie
tutte, subito. `GPTBot` e `Google-Extended` riguardano l'addestramento; `OAI-SearchBot` e `Googlebot`
il recupero che produce le citazioni. Confonderli porta a consigliare l'opposto di quello che serve.

`geo_access_report.py` raccoglie fatti e non assegna gravità: la gravità la dà questo capitolo.

---

## I bot, per funzione

### Recupero — questi producono le citazioni

Bloccarli significa sparire dalle risposte, entro giorni.

| User-Agent | Chi | Cosa alimenta |
|---|---|---|
| `OAI-SearchBot` | OpenAI | l'indice di ricerca di ChatGPT |
| `ChatGPT-User` | OpenAI | la fetch che parte quando un utente apre un link in chat |
| `Claude-SearchBot` | Anthropic | l'indice di ricerca di Claude |
| `Claude-User` | Anthropic | la fetch avviata dall'utente |
| `PerplexityBot` | Perplexity | l'indice di Perplexity |
| `Perplexity-User` | Perplexity | la fetch avviata dall'utente |
| `Googlebot` | Google | AI Overviews e AI Mode, oltre alla ricerca classica |
| `bingbot` | Microsoft | Copilot, oltre a Bing |
| `Applebot` | Apple | Siri e Spotlight |
| `DuckAssistBot` | DuckDuckGo | le risposte assistite di DuckDuckGo |
| `MistralAI-User` | Mistral | la fetch avviata dall'utente |

`Googlebot` e `bingbot` sono i due che contano di più, e sono gli stessi della SEO classica: è la
ragione per cui un audit GEO su un sito non indicizzato è prematuro.

### Addestramento — questi non citano nulla

Bloccarli è una scelta legittima. Ha un costo indiretto e ritardato: il brand non entra nella
conoscenza di base dei modelli futuri. Non ha alcun effetto sulle citazioni di oggi.

| User-Agent | Chi |
|---|---|
| `GPTBot` | OpenAI |
| `ClaudeBot` | Anthropic |
| `Google-Extended` | Google — token di controllo, non un crawler che si presenta |
| `Applebot-Extended` | Apple — idem |
| `CCBot` | Common Crawl, usato da chiunque |
| `meta-externalagent` | Meta |
| `Amazonbot` | Amazon |
| `Bytespider` | ByteDance |
| `cohere-training-data-crawler` | Cohere |

`Google-Extended` e `Applebot-Extended` non scaricano pagine: sono direttive che modulano l'uso dei
dati già raccolti da `Googlebot` e `Applebot`. Un `Disallow: /` su `Google-Extended` **non** toglie
il sito dalle AI Overviews.

---

## Controlli

### robots.txt

| Controllo | Soglia | Comando |
|---|---|---|
| `robots.txt` raggiungibile, 200, `text/plain` | sempre | `curl -sI $SITE/robots.txt` |
| Bot di recupero non bloccati | zero blocchi, salvo decisione dichiarata | `jq '.robots.retrieval' $REPORT` |
| Blocco generico `User-agent: *` `Disallow: /` | zero in produzione | `curl -s $SITE/robots.txt` |
| Decisione sui bot di addestramento | esplicita, non per caso | `jq '.robots.training' $REPORT` |

Una regola per un User-Agent specifico **sostituisce** il gruppo `*`, non si somma. Un sito che
consente tutto in `*` e ha un gruppo `GPTBot` con un solo `Disallow: /private` sta consentendo
tutto il resto a GPTBot, non ereditando altre restrizioni.

### Blocco a monte di robots.txt

Il controllo che manca in quasi tutti gli audit, e quello che trova più difetti. `robots.txt`
permissivo non significa accessibile: il blocco che si incontra più spesso è un WAF o una regola
gestita che risponde 403 o serve una challenge agli User-Agent dei crawler AI, senza che robots.txt
ne sappia nulla. Si vede solo sondando con quello User-Agent, che è quello che fa
`geo_access_report.py`.

| Controllo | Soglia | Come si vede |
|---|---|---|
| Risposta con lo User-Agent del bot | 200, come per un browser | `jq '.probes' $REPORT` |
| 403 / 429 / 503 selettivo | zero | confronto con la sonda di controllo |
| Challenge interattiva servita al bot | zero | corpo con `cf-mitigated`, `Just a moment`, `_cf_chl` |
| Corpo molto più corto di quello del browser | delta < 20% | `jq '.probes[] \| .length_ratio' $REPORT` |

Su Cloudflare la causa tipica è la regola gestita contro i bot AI, o `pay-per-crawl`: attive per
impostazione predefinita su alcuni piani, invisibili nel sorgente del progetto. Se il sito è dietro
Cloudflare, va guardata la configurazione della zona prima di dichiarare la causa.

Un 403 va riportato con l'User-Agent, l'URL e lo status della sonda di controllo accanto. Senza il
controllo non si distingue un blocco selettivo da un sito giù.

### Contenuto senza JavaScript

| Controllo | Soglia | Perché conta |
|---|---|---|
| Parole di testo nell'HTML servito | > 80% del renderizzato | I bot di recupero, `Googlebot` escluso, non eseguono JS |
| Contenuto principale presente senza JS | sempre | Una pagina vuota viene recuperata e scartata |
| Link di navigazione nell'HTML servito | sempre | Senza, il crawler vede una pagina sola |

La maggior parte dei crawler AI non esegue JavaScript: un'applicazione client-side può essere
perfettamente indicizzata da Google e completamente vuota per ChatGPT o Claude. Confrontare servito e
renderizzato (`geo_access_report.py --rendered`) e riportare il delta in parole: «la home serve 40
parole, ne rende 890» è un fatto. «Il sito è un
SPA» è una categoria.

### llms.txt

| Controllo | Soglia | Note |
|---|---|---|
| Presente alla radice | facoltativo | Nessun assistente in produzione lo legge oggi |
| Se presente: un H1, una descrizione, almeno un link | obbligatorio | Malformato è peggio di assente |
| Link che rispondono 200 | 100% | |

Non aprire mai un rilievo di gravità alta su `llms.txt`. È un'informativa: metterlo costa poco e
non fa danni, ma venderlo come la causa dell'invisibilità è falso. Assente non è un difetto;
malformato sì.

### Entità e dati strutturati

| Controllo | Soglia | Perché conta |
|---|---|---|
| `Organization` con `name`, `url`, `logo`, `sameAs` | una volta, sulla home | È il collante fra sito, social e directory |
| Nome del brand identico ovunque | 100% | Due varianti sono due entità che si dividono i segnali |
| `Product` / `SoftwareApplication` con prezzo e `offers` | sulle pagine di prodotto | Il prezzo è il dato più estratto dalle comparative |
| `FAQPage` dove esistono domande reali | non forzarlo | Inventare FAQ per lo schema produce testo che nessuno legge |
| `Article` con `author`, `datePublished`, `dateModified` | sui contenuti | Le date pesano nella scelta della fonte |

`sameAs` che punta a profili esistenti e coerenti è il segnale che lega l'entità: LinkedIn, GitHub,
Crunchbase, la pagina Wikipedia se esiste.

---

## Ordine di priorità

Quando più problemi convivono, questo è l'ordine di impatto:

1. Un bot di recupero riceve 403 o una challenge — il sito è invisibile e nessun'altra correzione
   conta.
2. `robots.txt` blocca un bot di recupero.
3. Il contenuto esiste solo dopo il JavaScript.
4. Il sito non è indicizzato su Google o Bing — passare a `cyi:product-seo-audit`.
5. Nessuna entità dichiarata: niente `Organization`, niente `sameAs`, nome incoerente.
6. Il contenuto c'è ma non è in forma citabile — vedi `citable-content.md`.
7. Il brand non compare su nessuna fonte terza — vedi `offsite-presence.md`.
8. `llms.txt` assente o malformato.

I punti 1–4 sono **Confermato** o niente. Dal 5 in poi la confidenza scende, e va dichiarata.
