# Trappole

Da leggere prima di lanciare crawl o Lighthouse, e prima di trarre una conclusione da un loro numero.
Ognuna viene da un audit vero.

## Lighthouse e misure

- **Un punteggio SEO verde di Lighthouse dice pochissimo.** Controlla una decina di elementi formali.
  Un sito auditato con questa skill segnava 100 fin dall'inizio mentre 45 delle sue 54 pagine non
  avevano alcun `<h1>`.
- **La home non è il sito.** I difetti si concentrano sulle pagine di cui nessuno fa lo screenshot:
  form, pagine di dettaglio, pagine «chi siamo». Auditare una pagina per tipo, minimo.
- **Le misure locali portano rumore.** Con il throttling simulato le metriche oscillano di ±0,3 s
  circa — la stessa dimensione delle differenze che si stanno inseguendo. Giudicare sulla produzione,
  o sulla mediana di più run.
- **Misurare su una build pulita.** Una cache di prerender stantia può servire pagine che citano
  asset non più esistenti: auditare quella build produce rilievi su uno stato che nessuno vedrà mai.

## Crawl e rendering

- **L'HTML servito non è il DOM.** Dati strutturati iniettati da un plugin, contenuto caricato via JS
  e link costruiti a runtime sono invisibili a una fetch semplice — e a volte anche ai crawler.
  Confrontare i due e riportare la differenza: «nessuno schema trovato» si conclude solo dal DOM.
- **Un crawl parziale non può trovare le pagine orfane.** Fermarsi al limite e riportare «34 URL
  della sitemap sono irraggiungibili» descrive il limite, non il sito.
- **Chrome headless scrive il dump e poi non esce.** Aspettare la fine del processo trasforma ogni
  pagina in un timeout, e il fallimento è silenzioso. Lo script incluso lo termina appena il DOM è
  completo: riusarlo invece di reinventare la chiamata.

## Strumenti

- **Gli strumenti sovra-riportano.** Un contrast checker scritto durante un audit ha segnalato 39
  problemi; 4 erano veri. Verificare ogni riga prima che arrivi a un ticket.
