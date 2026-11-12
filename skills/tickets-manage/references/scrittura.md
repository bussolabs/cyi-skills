# Scrivere i testi lunghi di un ticket

Come si scrive **dentro** un ticket CloseYourIt: analisi tecnica, resoconto di lavorazione,
commenti. Questa guida riguarda la **forma**; cosa va in quale campo lo dice
`references/tickets.md`. Vale per le persone e per gli agenti.

Regola di fondo: **chi apre un ticket deve capire in dieci secondi cosa è successo, cosa deve
sapere e cosa può rompersi, senza leggere tutto.** Il testo denso non è ricco: è solo testo che
costringe a leggerlo tutto per scoprire se conteneva qualcosa. E chi scrive riempie lo spazio
disponibile fino al tetto, se nessuno gli dice qual è la misura giusta: per questo ogni campo ha un
bersaglio.

## Le otto etichette

Sempre le stesse parole, in grassetto, seguite dai due punti, in quest'ordine. Chi legge impara
dove guardare **una volta sola**: è tutto il valore di uno schema fisso, e si perde appena si
inventa un'etichetta nuova.

Le etichette si scrivono **esattamente così, in italiano**, qualunque sia la lingua del team: il
server le riconosce per nome (`**Consigli:**` diventa un link, vedi sotto). Il testo dopo
l'etichetta va nella lingua dei ticket (`$CLOSEYOURIT_LANG`, vedi la `SKILL.md`).

| Etichetta | Cosa ci va | Si omette quando |
|---|---|---|
| `**Fatto:**` | cosa è cambiato, una frase | mai, nel resoconto |
| `**Approccio:**` | come si intende farlo: file, mosse, `path:riga` | mai, nell'analisi tecnica |
| `**Perché:**` | la decisione presa e l'alternativa scartata | la ragione è ovvia |
| `**Come si prova:**` | il modo concreto di verificare | lo dicono già gli scenari |
| `**Da sapere:**` | il prerequisito o la trappola per il prossimo | non ce ne sono |
| `**Rischi:**` | cosa può rompersi | niente può rompersi |
| `**Aperto:**` | cosa resta da fare **su questo ticket** | non resta niente |
| `**Consigli:**` | lavoro **nuovo**, fuori da questo ticket | non è emerso niente |

`Fatto:` e `Approccio:` sono la stessa etichetta in due tempi: `Approccio:` per il lavoro da fare,
`Fatto:` per quello fatto. Non compaiono mai insieme.

`Aperto:` e `Consigli:` non si sovrappongono: il primo è **debito di questo ticket**, il secondo è
**un ticket futuro**.

## Quali etichette in quale campo

| Campo | Tetto | Etichette |
|---|---|---|
| **Analisi tecnica** | 1.500 (bersaglio 900) | `Approccio:` · `Perché:` · `Rischi:` · `Aperto:` |
| **Resoconto** (`cyi tickets report`) | 20.000 (bersaglio 1.500) | `Fatto:` · `Come si prova:` · `Da sapere:` · `Rischi:` · `Consigli:` |
| **Commento** | 240 | **nessuna**: in 240 caratteri ci sta una frase, l'etichetta ruberebbe spazio |
| **Descrizione, scenari, DoD** | — | **nessuna**: li regola `references/tickets.md`, restano in linguaggio semplice |

`Consigli:` è ammesso anche nell'analisi tecnica (capita di vedere il lavoro nuovo già in fase di
piano), ma il posto naturale è il resoconto, dove si scrive a lavoro finito.

Il **bersaglio** non è il tetto: il tetto dice quanto puoi scrivere, il bersaglio quanto dovresti.
Superarlo non è un errore, è il segnale che stai raccontando invece di riassumere.

## `Consigli:` — la forma è obbligata

È l'unica etichetta con una forma vincolata, perché è l'unica che diventa un link: sulla scheda
del ticket ogni riga ha accanto un link che apre la creazione di un ticket nuovo, già compilato con
quel testo, collegato a quello di origine.

- **Un elenco puntato**, un consiglio per riga.
- **La riga si legge da sola**: diventerà il titolo di un altro ticket, letto da chi non ha idea
  di dove venga. "Sistemare anche l'altro" non è un consiglio, è un promemoria per te stesso.
- L'elenco è continuo: la sezione finisce alla prima riga vuota.

```
**Consigli:**
- Il contatore caratteri manca sulla casella del resoconto: con un tetto a 20.000 nessuno sa quando sta esagerando.
- Il modulo di registrazione ha lo stesso controllo email senza normalizzazione: stesso bug, altra pagina.
```

## Come si scrive dentro un'etichetta

- **Una riga per concetto, sotto le 25 parole.** Se non ci sta, sono due concetti.
- **Il risultato, non il racconto.** Chi legge vuole lo stato finale, non "prima ho provato X, poi
  Y, poi ho scoperto Z". La storia dei tentativi sta nei commit, se serve.
- **Numeri e codici verbatim.** Run id, `path:riga`, messaggi d'errore esatti fra virgolette. Sono
  la parte che vale davvero: "la CI falliva" non serve a nessuno, `"setting up uid map: Permission
  denied"` sì.
- **Nel resoconto, `path:riga` solo sotto `Come si prova:` e `Da sapere:`.** Le prime righe le legge
  chi approva, che sta decidendo e non cerca un file.
- **`Fatto:` è una frase sola.** Dice cosa è cambiato; il racconto del lavoro non sta lì.
- **Un ticket che fa una domanda** ha la risposta in al massimo cinque righe semplici sotto
  `Da sapere:`, senza nomi di file. Le domande di conferma non sono testo del resoconto: si fanno
  nella sezione Domande del ticket, una per volta.
- **Struttura piatta: niente heading (`#`) e niente elenchi annidati.** L'etichetta in grassetto è
  già la struttura; un heading dentro un campo di 1.500 caratteri è rumore. L'elenco puntato solo per
  liste vere di tre o più elementi omogenei.
- **Se serve più spazio del campo, il testo è nel posto sbagliato.** Il lungo va nel resoconto, non
  spezzato in due commenti.

## Prima e dopo

Un commento lungo, com'era:

> Pronto per la review. CI verde su entrambi i job (run 4417). Tre giri di review hanno trovato tre
> difetti reali nell'import, tutti verificati prima di correggerli: 1. il file CSV con BOM faceva
> saltare la prima colonna, quindi l'email risultava vuota e la riga veniva scartata senza errore.
> L'ho corretto. 2. […continua per altri 1.700 caratteri…]

E com'è scritto ora, come resoconto:

```
**Fatto:** import clienti corretto, CI verde su entrambi i job (run 4417).
Tre difetti corretti: il BOM del CSV svuotava la prima colonna, le righe scartate
non comparivano nel riepilogo, il timeout fermava i file sopra i 5.000 record.

**Da sapere:** Excel salva i CSV con BOM per default; senza la correzione ogni
import da Excel perde le email senza dare errore.

**Rischi:** i file sopra i 50.000 record restano lenti: l'import non è ancora a lotti.

**Consigli:**
- L'export clienti scrive il CSV senza BOM: Excel apre male le lettere accentate.
```

Stessa informazione, un terzo del tempo per trovarla. Non si è tagliato nulla di ciò che serve al
prossimo: si è tolto il racconto di come ci si è arrivati.

## Regole ferree

- SEMPRE le otto etichette e **solo** quelle: una etichetta inventata rompe l'abitudine di chi legge.
- SEMPRE `Approccio:` nell'analisi tecnica e `Fatto:` nel resoconto; le altre solo se hanno contenuto.
- Il commento è una frase senza etichette: 240 caratteri non reggono altro.
- Dentro i campi del ticket, struttura piatta: niente heading, niente elenchi annidati.
- SEMPRE elenco puntato sotto `Consigli:`, una riga che si legge da sola.
- Il bersaglio prima del tetto: 900 sull'analisi, 1.500 sul resoconto.
- `Fatto:` è UNA frase. Il resto va sotto le altre etichette.
- Nel resoconto, `path:riga` SOLO sotto `Come si prova:` e `Da sapere:`.
- Un ticket che fa una domanda: la risposta in cinque righe semplici, le sue domande nella sezione Domande del ticket.
- Riscrivendo un ticket, i testi da usare così come sono (email, etichette, messaggi, HEX, endpoint)
  si riportano **integralmente** sotto `TESTO ESATTO`, con la spiegazione semplice sopra. La
  semplificazione vale per il gergo, non per i dati: togliere il copy cancella il requisito.
