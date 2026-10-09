# Gli indici

Tre numeri, tre domande diverse, riportati sempre separati: un prodotto può avere pagine
leggibilissime e flussi che non arrivano in fondo, e una media o uno score unico nasconderebbero
esattamente la cosa da sapere.

| Indice | Domanda | Scala | Unità di misura |
|---|---|---|---|
| **ICV** | quanto costa capire questa pagina | 0–100, **0 è ottimo** | una pagina |
| **ICF** | quanto è completa questa funzionalità | 0–100, **100 è completo** | una funzionalità |
| **IUC** | questa persona ce la fa | misure separate, nessun voto sintetico | un compito × una persona |

---

## ICV — indice di carico visivo-cognitivo

Sei componenti, ognuno votato **0–5** (0 = nessun problema, 5 = sovraccarico).

```
ICV = Σ (peso × voto / 5)
```

| Componente | Peso | Voto alto quando |
|---|---|---|
| Densità e chunking delle informazioni | 25% | tutto è addosso, niente è raggruppato |
| Numero di scelte e azioni concorrenti | 20% | molte azioni competono nello stesso momento |
| Ambiguità della gerarchia visiva | 20% | non si capisce cosa conta |
| Rumore visivo e incoerenza | 15% | stili, spaziature e pattern difformi |
| Complessità linguistica e gergo | 10% | parole del sistema invece che dell'utente |
| Orientamento e progressive disclosure | 10% | non si sa dove si è, tutto è sempre visibile |

Con pesi espressi in punti (25, 20, 20, 15, 10, 10) il risultato esce già su 100.

### Le osservazioni grezze

Ogni voto viaggia **insieme ai numeri che l'hanno prodotto**. Senza, è un'opinione con un decimale.

- sezioni di primo livello · schermate verticali · elementi interattivi;
- CTA primarie e CTA concorrenti · opzioni simultanee nei punti decisionali;
- parole visibili e quantità di prosa · elementi sopra la piega;
- informazioni che l'utente deve ricordare da altre pagine · cambi di contesto richiesti;
- gergo o etichette ambigue (citate) · blocchi senza utilità evidente;
- segnali di stato e posizione · azioni nascoste o difficili da scoprire.

Le prime tre righe le dà lo snippet di `browser-protocol.md` e sono **Misurato**. CTA concorrenti,
opzioni simultanee, gergo, blocchi inutili e azioni nascoste li conta l'agente: **Osservato**.

### Come si vota, in pratica

1. Si raccolgono le osservazioni grezze.
2. Si attraversa la checklist di pagina di `lenses.md`.
3. Si vota ogni componente 0–5, scrivendo accanto **la ragione con il numero**: «Densità 4 — 11
   sezioni in 5,7 schermate, nessun raggruppamento visivo».
4. Si calcola l'ICV e si riporta in `pages.csv` insieme ai sei voti, non solo al totale: il totale
   dice quanto, i voti dicono dove.

Un ICV alto è il segnale che apre l'indagine. Il rilievo nasce quando si può dire cosa non riesce a
fare l'utente.

---

## ICF — indice di completezza funzionale

Otto componenti, ognuno valutato **0–100** (o `N/V`), pesati:

| Componente | Peso |
|---|---|
| Scopribilità e raggiungibilità | 10% |
| Correttezza del flusso principale | 25% |
| Validazione e recupero dagli errori | 15% |
| Copertura degli stati e dei casi limite | 15% |
| Ruoli e autorizzazioni | 10% |
| Persistenza e integrazioni | 10% |
| Accessibilità e responsive | 10% |
| Test e osservabilità del flusso | 5% |

### La regola N/V

**Ciò che non è verificabile esce dal denominatore**, invece di prendere zero:

```
ICF = Σ(peso_verificato × voto) / Σ(peso_verificato)
copertura = Σ(peso_verificato) / 100
```

Accanto all'ICF si riportano **sempre**, e separati:

- **copertura dell'audit** su quella funzionalità (la somma dei pesi verificati);
- **confidenza** del risultato, con la scala di `references/rilievi.md` della skill `cyi:tickets-manage`;
- **quanti elementi** sono rimasti non verificati;
- **perché** — dati assenti, permessi, ambiente mancante, tempo, browser non disponibile.

Un ICF 92 con copertura 45% e un ICF 92 con copertura 95% sono due frasi diverse, e vanno lette
diverse.

---

## IUC — indice di utilizzabilità dei compiti

Non è un voto solo: è un **insieme di misure**, per ogni flusso critico e per ogni persona.

- Task Success Rate — riuscito / riuscito con fatica / fallito al passo N di M;
- completamento senza assistenza (senza aprire documentazione o chiedere);
- tempo sul compito;
- click reali rispetto ai click attesi;
- errori e ritorni indietro;
- tasso di abbandono (quante persone mollano prima della fine);
- tempo alla prima informazione utile;
- scoperta dell'azione iniziale entro 5 secondi (sì/no);
- parole fuori vocabolario incontrate, con occorrenze;
- blocchi votati «serve / non serve / non so cos'è».

«Riuscito con fatica, 14 click contro i 4 attesi» è il risultato più utile che questa fase produce, ed
è quello che si perde guardando solo l'esito.

### Cosa sono queste prove

Le prove eseguite da agenti sono **valutazioni sintetiche**, distinte dalla ricerca con utenti reali,
e nel report si chiamano così. SUS e ogni altra metrica di soddisfazione restano fuori dall'IUC: senza
persone vere quel numero sarebbe finto anche con la formula giusta.

---

## Gulpease

L'indice italiano di leggibilità (Lucisano e Piemontese), da 0 a 100:

```
Gulpease = 89 + (300 × frasi − 10 × lettere) / parole
```

Soglie di **lettura autonoma**: sopra 80 con la licenza elementare, sopra 60 con la media, sopra 40
col diploma. Sotto la soglia della persona il testo non è brutto: è **sopra la sua testa**.

Si calcola **solo su almeno 100 parole di vera prosa**. Sotto, il risultato è `null` e si riporta «non
calcolabile»: la formula è tarata su campioni da un centinaio di parole e su un'interfaccia fatta di
etichette misura la navigazione, non i testi.

Insieme al numero si dichiara sempre: **quale testo è stato incluso** (`p`, `li`, `dd`, `blockquote`
dentro `<main>`, fuori da menu, intestazioni, piè di pagina, form e tabelle, con almeno cinque
parole), **quale è stato escluso**, il **numero di parole**, la **soglia adottata** e la **persona o
scolarità di riferimento**.

Lo snippet che lo calcola sta in `personas.md`. Prova di taratura: sulla voce
`it.wikipedia.org/wiki/Indice_Gulpease` ha dato 340 parole di prosa, 18 frasi, **Gulpease 59** — sotto
la soglia della licenza media, plausibile per una voce tecnica (la voce cambia nel tempo: il numero
va preso come ordine di grandezza).

**Testi in un'altra lingua.** Gulpease vale solo per l'italiano. Per la lingua del progetto si
sceglie con l'utente l'indice standard di quella lingua (per l'inglese, per esempio, Flesch Reading
Ease) con le sue soglie per scolarità, e si dichiarano formula e soglie in `methodology.md`; le
colonne `gulpease` dei CSV portano quel valore. Senza un indice concordato la leggibilità si riporta
«non calcolata», e restano le altre due misure (vocabolario ignoto e blocchi).

---

## Le etichette

Ogni numero di questo file porta una delle quattro etichette (Misurato · Osservato · Inferito · Non
verificato), definite in `evidenze.md`.
