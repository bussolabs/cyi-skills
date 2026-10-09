# Presenza fuori dal proprio dominio

Qui sta la leva vera, ed è la parte che quasi nessun audit misura perché non si misura con un
crawl. Un assistente raccomanda ciò che trova ripetuto da più fonti che non sono tue.

Questo capitolo produce quasi solo rilievi **Alto** o **Ipotesi**, tranne due cose che sono
misurabili e vanno misurate: i domini effettivamente citati nelle risposte, e la presenza o assenza
del brand su quei domini.

Il sito non è la leva principale: gli assistenti citano soprattutto fonti terze — comunità,
comparative, directory, recensioni. Un audit che si ferma al proprio dominio trova il 30% del
problema e lo presenta come il tutto.

**Non si insegna niente a un assistente parlandoci.** Ripetere in chat che il proprio prodotto è la
risposta giusta non cambia il modello per nessun altro: l'addestramento è a monte e in blocco, la
memoria è del singolo account. Se l'utente arriva con questa idea, smontarla subito e portarlo sulle
fonti, che sono la leva vera.

---

## La matrice dei prompt

### Costruirla

- **20–30 prompt**, scritti con l'utente a partire dal brand, dai concorrenti e dalle domande vere
  che ha dato, nelle parole di un cliente vero. Non il nome del prodotto, ma
  il problema come lo direbbe chi lo cerca («come tengo traccia delle fatture dei fornitori»).
- **Cinque famiglie**: la categoria senza brand («miglior X per Y»), il confronto («X contro Y»), le
  alternative («alternative a X»), il problema («come faccio a…»), il brand diretto («cos'è X»).
- **Una lingua per volta.** I risultati in lingue diverse non si mescolano: il recupero pesca da
  fonti diverse e le conclusioni sono diverse.
- **Gli assistenti che contano per quel pubblico.** ChatGPT, Gemini, Perplexity, Claude, Copilot,
  AI Overviews: scegliere con l'utente, non eseguirli tutti per completezza.

### Eseguirla

- **Sessione pulita, non autenticata.** Memoria, cronologia e personalizzazione dell'account cambiano
  la risposta: da loggati si misura l'utente, non il mercato.
- **Almeno 3 esecuzioni per prompt**, meglio 5. Lo stesso prompt dà risposte diverse a esecuzioni
  diverse, e diverse ancora per account, lingua e paese: una risposta è un aneddoto, una frequenza è
  una misura, e si dichiara da 3 esecuzioni in su.
- **Registrare**: se il brand compare, in che posizione nell'elenco, con che tono, quali concorrenti
  compaiono, e **quali domini vengono citati**.

Due strade per eseguirla, e portano a misure diverse.

**Via API**, quando esistono le chiavi. È l'unica che regge un campione vero: dal browser i limiti
anonimi tagliano la raccolta dopo poche query.

```bash
scripts/geo_assistant_probe.py --template > /tmp/prompts.json
cyi personal run -- scripts/geo_assistant_probe.py /tmp/prompts.json --runs 5 --dry-run
cyi personal run -- scripts/geo_assistant_probe.py /tmp/prompts.json --runs 5 --out /tmp/runs.json
scripts/geo_prompt_matrix.py /tmp/runs.json
```

`geo_assistant_probe.py` interroga Anthropic, OpenAI e Perplexity con la ricerca web attiva,
registra risposta e fonti citate, e scrive il file che l'aggregatore legge. `--dry-run` conta le
chiamate senza spendere, ma vuole già le chiavi. Le chiavi (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
`PERPLEXITY_API_KEY`) sono API key personali: arrivano dall'ambiente tramite `cyi personal run`, che
non chiede progetto né environment, e non vengono mai stampate. `cyi run` invece richiede `-p` e `-e`
ed è per i segreti di un progetto: non serve qui.

**La misura via API non è il prodotto che usa il cliente**: recupero e istruzioni di sistema sono
diversi da quelli di ChatGPT o Perplexity nell'app. Indica una direzione, e il referto deve dirlo.

**Dal browser**, quando le chiavi non ci sono: con l'automazione browser disponibile nella
sessione, sessione non autenticata, consenso chiesto prima. Aspettarsi poche esecuzioni valide, e scartare quelle in cui
l'assistente ha risposto con un invito ad autenticarsi invece che con una risposta. Le esecuzioni si
trascrivono nel formato dell'aggregatore:

```bash
scripts/geo_prompt_matrix.py --template > /tmp/runs.json
scripts/geo_prompt_matrix.py /tmp/runs.json          # aggrega, non interroga
```

### Leggerla

`geo_prompt_matrix.py` non parla con nessun assistente: aggrega e calcola. Sotto le 3 esecuzioni
lascia il tasso vuoto. Le tre uscite che contano:

| Uscita | Cosa dice |
|---|---|
| Tasso di menzione per prompt | Dove sei invisibile, e dove sei già citato |
| Share of voice contro i concorrenti | Chi occupa lo spazio che vorresti |
| Domini citati, per frequenza | Da dove pesca il recupero per queste domande |

Il terzo è il più utile, e va letto per primo: dice su quali fonti vale la pena esistere. Il primo,
da solo, produce solo frustrazione.

La baseline (tasso di menzione e share of voice) va datata e conservata, e nel report sta prima
delle ipotesi. Serve a confrontare fra tre mesi: senza un numero di partenza,
qualunque intervento sembra aver funzionato.

## Dove pescano, tipicamente

Non è un ordine fisso: va derivato dai domini citati nelle esecuzioni reali, non da questa tabella.
Serve a sapere cosa cercare.

| Fonte | Vale per |
|---|---|
| Comunità — Reddit, forum, Hacker News, Stack Overflow | quasi tutte le categorie, con peso alto |
| Directory e recensioni — G2, Capterra, Product Hunt, AlternativeTo | software |
| Comparative e listicle di terzi — «i migliori N per…» | query commerciali |
| Wikipedia e Wikidata | riconoscimento dell'entità, se il brand è abbastanza notabile |
| YouTube | query pratiche e dimostrazioni |
| Documentazione e repository pubblici | strumenti per sviluppatori |
| Stampa e blog di settore | autorevolezza e date |

## Cosa si fa, quando il brand non c'è

In ordine di rapporto fra effetto e costo:

1. **Esserci dove si è citabili**: profilo completo e aggiornato sulle directory che compaiono nei
   domini citati. È il più veloce, e l'unico interamente sotto controllo.
2. **Partecipare davvero** nelle comunità che compaiono: rispondere a domande reali, dichiarando chi
   si è. Il contrario — account finti che nominano il prodotto — è spam, viene rimosso, e brucia il
   dominio da cui si sperava di essere citati.
3. **Fornire il dato che manca**: se le risposte non riportano mai un prezzo o un confronto, la
   pagina che lo fornisce in chiaro ha una probabilità concreta di diventare la fonte.
4. **Farsi coprire da terzi**: recensioni, casi studio, menzioni. Lento, e non è sotto controllo.

Nessuna di queste è rapida. Un audit che promette un cambio di posizione in due settimane sta
mentendo: il recupero segue gli indici, e gli indici seguono i loro tempi.

## Cosa non mettere in un ticket

- Una risposta di un assistente come prova, senza il numero di esecuzioni.
- Stime di quante persone pongono quella domanda: il dato non è pubblico e non si inventa. Il report
  dichiara il volume non misurabile, e i prompt si scelgono con l'utente.
- «Migliorare la presenza su Reddit» senza dire quale discussione, quale domanda, chi risponde.
- Qualunque azione che comporti account finti, recensioni pilotate o testo nascosto.
- Confronti fra assistenti diversi presentati come un trend: sono sistemi diversi con indici diversi.
