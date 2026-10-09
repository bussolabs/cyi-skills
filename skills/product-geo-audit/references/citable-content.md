# Contenuto citabile

Il flusso 1 si dimostra con un comando. Questo quasi mai: la maggior parte di ciò che segue è
**Alto** o **Ipotesi**, e va marcata così invece di essere vestita da misura.

La regola che tiene insieme il capitolo: *un assistente non cita una pagina, cita un pezzo di
pagina.* Il pezzo viene estratto senza il resto, letto fuori contesto e riscritto. Se regge da solo,
può essere citato. Se ha bisogno del paragrafo precedente per avere senso, viene scartato.

---

## Cosa rende un pezzo estraibile

| Proprietà | Cosa significa in pratica | Come si verifica |
|---|---|---|
| Autosufficienza | Il paragrafo nomina il soggetto invece di dire «questo», «il servizio», «come visto sopra» | lettura |
| Risposta prima della spiegazione | La prima frase risponde; il contesto viene dopo | `jq '.pages[].citability.lead_words'` |
| Un'idea per blocco | Un heading, una domanda, una risposta chiusa | struttura degli heading |
| Dato con fonte e data | «0,06 € per credito, aggiornato a marzo 2026» | ricerca di cifre nel testo |
| Heading in forma di domanda | Corrisponde alla domanda posta all'assistente | `jq '.pages[].citability.question_headings'` |

Il contrario di tutto questo è il testo di marketing: aggettivi, soggetto implicito, la risposta in
fondo. È il motivo più comune per cui una pagina ben posizionata su Google non viene mai citata.

## Struttura che funziona

1. **Heading in forma di domanda**, con le parole di chi cerca, non quelle interne all'azienda.
2. **Risposta in 40–60 parole subito sotto**, completa, con il soggetto nominato per esteso.
3. **Il dettaglio dopo**: tabella, elenco, esempio.
4. **Una tabella** dove ci sono confronti: è la forma più facile da estrarre e ricomporre.

Le 40–60 parole non sono una regola di nessun fornitore. Sono l'intervallo in cui un blocco resta
una risposta completa e non diventa un capitolo.

## Pagine che vengono citate più spesso

In ordine di frequenza osservata, per un prodotto software:

| Tipo di pagina | Perché viene ripresa |
|---|---|
| Confronto «X contro Y» | Risponde a una domanda comparativa, che è la forma più frequente |
| «Alternative a X» | Idem, e intercetta chi cerca di sostituire un concorrente |
| Prezzi, in chiaro | Il prezzo è il dato che gli assistenti cercano e spesso non trovano |
| Documentazione e guide operative | Risposte verificabili, poco marketing |
| Casi d'uso concreti, con numeri | Forniscono la prova che manca alle pagine generiche |

Un prezzo nascosto dietro «contattaci» toglie il dato più estraibile che il sito possiede. È un
rilievo legittimo, con la sua ragione commerciale accanto: la decisione resta del team.

## Entità: farsi riconoscere come qualcosa

Un assistente collega il nome a un'entità. Se il nome è ambiguo o scritto in tre modi, i segnali si
dividono e nessuna delle tre versioni accumula abbastanza per essere raccomandata.

Da verificare con una lettura, quindi **Alto**:
- il nome del brand è identico su sito, social, directory e schema — maiuscole comprese;
- la descrizione in una frase è la stessa ovunque;
- `Organization` con `sameAs` collega i profili che esistono davvero;
- la categoria è dichiarata: «CLI per…», «SaaS che…», non «la piattaforma che rivoluziona…»;
- esiste una pagina «chi siamo» con persone reali e contatti raggiungibili.

La frase di categoria è quella che l'assistente riusa quando deve dire cos'è il prodotto. Se il sito
non la fornisce, se la inventa lui, e di solito male.

## Cosa non fare

- **Testo nascosto o istruzioni rivolte al modello** nella pagina. Non funziona, ed è classificabile
  come spam dai fornitori.
- **FAQ inventate** per riempire uno `FAQPage`. Producono schema valido e contenuto morto.
- **Densità di parole chiave.** Non è un fattore, peggiora il testo, e i sistemi generativi lavorano
  su significato, non su ripetizioni.
- **Gonfiare la lunghezza.** Un blocco più lungo non è più citabile: è più difficile da estrarre.
- **Rilievi copiati da una checklist** che non sono stati verificati su questo sito.

## Come scrivere un rilievo di contenuto

Anche un parere è azionabile, se dichiara cosa lo sostiene:

> **Il prezzo non è estraibile da `/prezzi`** — confidenza: Alto
> La pagina rende i tre piani via JavaScript; l'HTML servito contiene 0 cifre in euro
> (`jq '.pages["/prezzi"].citability.numbers_served' /tmp/geo.json` → 0, renderizzato → 14).
> **Impatto**: alla domanda «quanto costa <prodotto>» nessun bot di recupero, `Googlebot` escluso,
> trova un prezzo su questo sito; nelle 12 esecuzioni della matrice il prezzo non compare mai.
> **Da verificare**: se la scelta di rendere i prezzi lato client sia deliberata.
> **Opzioni**: servire i piani nell'HTML, oppure aggiungere uno `Product`/`offers` con i prezzi.

Ha una prova (il conteggio, con il comando), la lega alla misura del flusso 3, dichiara il limite e
lascia la decisione al team.
