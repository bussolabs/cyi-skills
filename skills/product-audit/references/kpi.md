# Fase 4 — gli otto KPI

Otto score **separati**, ognuno col suo numero: un prodotto veloce e inaccessibile e un prodotto
accessibile e lento avrebbero la stessa media, e la media tace proprio su cosa fare lunedì.

Ogni blocco produce: un voto 0–100, la **copertura** (quanto è stato davvero verificato), la
**confidenza**, e l'elenco di cosa non è stato misurato **con il motivo**. Vale la regola N/V di
`indices.md`: ciò che non è verificabile esce dal denominatore.

Tutte le verifiche sono **non distruttive**. In produzione si legge soltanto.

---

## 1 · Accessibilità

WCAG AA · contrasto · navigazione da tastiera · visibilità del focus · semantica (landmark,
intestazioni in ordine, ruoli) · screen reader · zoom 200% · riduzione del movimento · etichette dei
form · annuncio degli aggiornamenti dinamici · dipendenza esclusiva dal colore.

**Come si misura** — contrasto e semantica dal DOM, con JavaScript valutato nella pagina; tastiera provando davvero `Tab`,
`Enter`, `Esc` e guardando dove finisce il focus; zoom con l'override del viewport; il resto
osservando. Uno strumento automatico, se il progetto ne ha uno, copre forse un terzo dei criteri: il
suo output è un punto di partenza, non il voto.

**Limite da dichiarare** — senza uno screen reader vero, «annunciato correttamente» resta *Inferito* dal
markup. Si scrive così.

## 2 · Responsive e compatibilità

Overflow · touch target · ridimensionamento del testo · desktop e mobile · browser rilevanti ·
orientamento · tabelle · modali · menu · elementi disponibili solo tramite hover.

**Come si misura** — `overflow_orizzontale` e `target_sotto_44px` dallo snippet, a 1440 e a 390.
L'hover-only si trova cercando nel CSS e provando senza mouse.

**Limite da dichiarare** — un solo browser provato è «provato su uno»: gli altri restano non verificati,
non «compatibili».

## 3 · Prestazioni e affidabilità

Core Web Vitals se misurabili · tempo alla prima informazione utile · p50/p95 delle operazioni
critiche se disponibili · error rate frontend e backend · richieste duplicate · pagine o query
sproporzionate · disponibilità e SLO · rendering di grandi quantità di dati · paginazione · caricamento
degli asset · stabilità visiva · feedback durante le operazioni lente.

**Come si misura** — `PerformanceObserver` e `performance.getEntriesByType('navigation')` valutati nella
pagina; le richieste dal registro di rete del browser; error rate, p95 e disponibilità dalle metriche del prodotto
(`cyi` quando il progetto è collegato), non dal browser.

**Limite da dichiarare** — una misura sola non è una misura: si ripete, e si dichiara che viene dal
browser di chi guarda. Il tempo del server viene dalle metriche del server.

## 4 · Qualità e fiducia nei test

Flussi critici coperti · confini 0/1/N · permessi · integrazioni · test flaky · **distanza fra
comportamento testato e produzione** · casi limite · errori e recovery · test end-to-end · rischi non
coperti.

**Come si misura** — leggendo cosa asseriscono i test dei flussi critici emersi nella Fase 1, non
contando i file. Il flaky si vede nella storia della CI.

**Limite da dichiarare** — **la line coverage da sola non misura la completezza**. Una suite al 90% che
salta i controller lascia scoperto proprio l'ingresso dell'utente. Se il numero si
riporta, si riporta accanto a cosa copre.

## 5 · Coerenza del prodotto

Design system · componenti duplicati · terminologia · pattern di interazione · i18n · stati vuoti ·
loading · errori · posizione delle azioni · gerarchia · colori semantici · comportamento di pagine
analoghe.

**Come si misura** — confrontando pagine dello stesso tipo fra loro e col catalogo componenti del
progetto. Il rilievo utile è quello in cui il pattern giusto **esiste già altrove** nel prodotto.

**Limite da dichiarare** — una differenza voluta e documentata non è incoerenza.

## 6 · Integrità dei dati

Record incompleti o orfani · stati di workflow bloccati · incoerenze fra entità · duplicati · vincoli
mancanti · dati non raggiungibili · dati visibili a ruoli errati · transizioni non valide.

**Come si misura** — dai vincoli dello schema e dalle macchine a stati (lettura di codice), e da ciò
che si osserva nelle liste in produzione. In dev/staging si può interrogare in **sola lettura**.

**Limite da dichiarare** — sugli ambienti production-like si legge soltanto: SQL di sola lettura,
scritture di prova escluse. Un'ipotesi su un dato orfano resta ipotesi finché una query di sola
lettura la mostra.

## 7 · Prontezza operativa

Health check e versione · logging strutturato · tracing e metriche · alert · audit trail · procedure di
ripristino · documentazione operativa · visibilità degli errori per gli utenti · diagnosi delle
integrazioni · gestione dei job falliti · identificazione della build in esecuzione.

**Come si misura** — gli endpoint di health e di versione sull'host canonico, se esistono (per
esempio `/up` e `/version`), la configurazione di logging e alert nel
repo, i job falliti e gli alert configurati dal prodotto di osservabilità.

**Limite da dichiarare** — «c'è il logging» non è osservabilità: la domanda è se, quando quel flusso si
rompe alle tre di notte, qualcuno lo sa.

## 8 · Adozione e valore

Solo se esiste telemetria: activation rate · time-to-value · adozione per funzionalità e ruolo ·
completamento e drop-off dei flussi · frequenza e ricorrenza d'uso · funzioni mai o raramente usate ·
retention coerente col tipo di prodotto · errori e richieste di supporto per flusso · funzioni
implementate senza uso osservabile · percorsi alternativi che indicano difficoltà nel flusso
principale.

**Se la telemetria non esiste, il blocco si dichiara non misurabile**: si segna come non verificato
ciò che dipendeva da lì, e si passa al piano di strumentazione.

---

## Il piano di strumentazione

Si produce **solo per i KPI non ricavabili dai dati esistenti**, e contiene solo ciò che serve per
rispondere alle domande rimaste senza risposta in questo audit.

Per ogni metrica:

| Campo | Cosa contiene |
|---|---|
| Evento | il nome, nella convenzione del progetto |
| Proprietà | i campi che servono a segmentare, e solo quelli |
| Punto di emissione | dove nel codice, con `path:riga` |
| Finalità | a quale domanda dell'audit risponde |
| Priorità | alta/media/bassa, rispetto a quella domanda |
| Criterio di successo | quale valore direbbe che la cosa è a posto |
| Vincoli di privacy | dati personali coinvolti e come si evitano |

Ogni evento del piano risponde a una domanda scritta nel report.
