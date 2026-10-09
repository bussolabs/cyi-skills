# Contenuti, intento e keyword

La parte tecnica si dimostra con un comando. Questa no: quasi tutto ciò che segue è **Alto** o
**Ipotesi**, mai **Confermato**, a meno che non arrivi da Search Console.

La regola che tiene insieme il capitolo: *se non puoi mostrare il dato, dichiara che stai dando un
parere.* Un audit che spaccia giudizi per misure fa danni, perché il team li tratta come fatti.

---

## Search Console

Da leggere quando la richiesta riguarda posizionamento, impression o «il traffico è calato», con o
senza accesso.

- Chiedere all'utente l'accesso. Se manca, il report elenca le domande che restano senza risposta
  (tabella sotto).
- Quando c'è: copertura, query, impression e CTR per pagina, azioni manuali. È l'unico flusso che
  dice cosa fanno davvero i motori di ricerca.
- Un dato assente resta un'ipotesi: una pagina senza impression può essere nuova, oppure esclusa
  dall'indice.

## Cosa serve, e cosa dire quando manca

| Domanda | Serve | Senza |
|---|---|---|
| Per quali query compare questa pagina? | Search Console | Non rispondere. Dire che serve l'accesso |
| Quali query perdono posizioni? | Search Console, confronto periodi | Non rispondere |
| Due pagine competono sulla stessa query? | Search Console | Solo un sospetto, da verificare |
| Il contenuto risponde all'intento? | SERP attuale per la query | Parere, dichiarato tale |
| Il volume di ricerca giustifica la pagina? | strumento keyword | Non inventare numeri |

Non stimare mai un volume di ricerca a memoria. Un numero inventato in un ticket viene poi usato per
decidere.

## Intento di ricerca

Quattro tipi, e il formato che ciascuno si aspetta:

| Intento | L'utente vuole | Formato che vince |
|---|---|---|
| Informazionale | capire | guida, spiegazione, definizione |
| Navigazionale | arrivare a un posto preciso | homepage, pagina di prodotto |
| Commerciale | confrontare | comparativa, recensione, alternative |
| Transazionale | agire | pagina prodotto, prezzi, form |

Il disallineamento di intento è la causa più comune di una pagina che non si posiziona pur essendo
ben scritta: una pagina di vendita non entrerà mai fra i risultati di una query informazionale.

**Come verificarlo davvero**: cercare la query e guardare cosa Google mostra già. Se i primi dieci
risultati sono guide e la pagina è un listino, la diagnosi è quella — ed è una verifica, non
un'opinione. Riportare la SERP osservata e la data.

## Copertura e cannibalizzazione

**Cannibalizzazione**: due o più pagine dello stesso sito competono sulla stessa query. Google ne
sceglie una, spesso non quella giusta, e l'autorità si divide.

Segnali, in ordine di forza:
1. Search Console mostra la stessa query su più URL con impressioni divise — **Confermato**.
2. Due pagine hanno title e argomento quasi coincidenti — **Alto**.
3. Somiglianza a occhio dei contenuti — **Ipotesi**.

Rimedi, dal meno al più invasivo: differenziare l'angolo delle due pagine; consolidare con canonical;
unire e redirigere con 301. La scelta è del team: l'audit riporta il fatto e le opzioni.

## Profondità e qualità

Il conteggio di parole non è un fattore di ranking. È utile solo per confronto: una pagina di 200
parole che compete con risultati da 2000 probabilmente non copre l'argomento.

Da guardare, in ordine:
- La domanda dell'utente trova risposta **sopra la piega**, o dopo tre schermate di preamboli?
- Ci sono le sottodomande che la SERP mostra come "People also ask"?
- Il contenuto è aggiornato dove l'argomento lo richiede — prezzi, versioni, normative?
- C'è qualcosa che i concorrenti non hanno: dati propri, esperienza diretta, esempi originali?

L'ultima è quella che sposta davvero, ed è quella che nessuno strumento misura.

## E-E-A-T

Esperienza, competenza, autorevolezza, affidabilità. Non è un punteggio: è un insieme di segnali che
i valutatori umani di Google usano, e che pesano molto su temi di salute e finanza.

Verificabili con una lettura, quindi **Alto**:
- l'autore è dichiarato, con una biografia che ne motiva la competenza;
- le affermazioni hanno fonti raggiungibili;
- esistono contatti reali e una pagina "chi siamo";
- le date di pubblicazione e aggiornamento sono presenti e credibili;
- il sito dichiara chi lo gestisce.

Su un portfolio o un sito personale la maggior parte di questi è già soddisfatta dall'identità del
proprietario: non trasformarli in rilievi per gonfiare il report.

## Link interni

Quello che si può misurare dal crawl:
- pagine raggiungibili solo dalla sitemap (orfane) — **Confermato**, a crawl completo;
- profondità di clic dalla home: oltre tre livelli, le pagine ricevono meno attenzione;
- pagine importanti con pochissimi link entranti.

Quello che resta parere: se l'anchor text sia descrittivo, se la pagina collegata sia quella giusta.

## Cosa non mettere in un ticket

- Volumi di ricerca o stime di traffico non verificati.
- "Migliorare la qualità del contenuto" senza dire quale domanda resta senza risposta.
- Densità di keyword: non è un fattore, e ottimizzarla peggiora il testo.
- Rilievi copiati da un checklist generico che non sono stati verificati su questo sito.

## Come scrivere un rilievo di contenuto

Anche un parere può essere azionabile, se dichiara cosa lo sostiene:

> **Intento disallineato su `/servizi/consulenza`** — confidenza: Alto
> La pagina è un listino. Per la query «come scegliere un consulente Rails», i primi dieci
> risultati (verificati il 5 ago 2026) sono tutti guide comparative.
> **Impatto**: la pagina difficilmente entrerà in quella SERP nella forma attuale.
> **Da verificare**: le impressioni reali su Search Console, che al momento non è accessibile.
> **Opzioni**: aggiungere una sezione comparativa, oppure una pagina guida separata che rimandi al
> listino.

Ha una prova (la SERP osservata, con data), dichiara il limite (niente Search Console) e lascia la
decisione al team.
