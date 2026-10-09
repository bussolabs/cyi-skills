# Scrivere un ticket CloseYourIt (`cyi`)

Come si scrive un **buon** ticket su CloseYourIt (`closeyour.it`, CLI `cyi`). Regola di fondo: **il
corpo del ticket deve essere comprensibile da chiunque, anche da chi non è tecnico**. Il deepdive
tecnico esiste, ma vive **separato** nell'analisi tecnica, non nel corpo. Il corpo è **uguale per
tutti i kind** (`bug` / `story` / `task` / `epic`): il kind cambia solo dominio e interfaccia, non la
forma di scrittura. Questa guida è sul **contenuto**; la forma dei testi lunghi sta in
`references/scrittura.md`, le trappole della CLI in `references/cli-trappole.md`.

Il corpo si scrive nella lingua dei ticket stabilita nella `SKILL.md` (`$CLOSEYOURIT_LANG`). Gli
esempi qui sono in italiano.

## Anatomia di un ticket

| Campo | Cosa contiene | Registro | Obbligo |
|-------|---------------|----------|---------|
| **Titolo** | Cosa succede / cosa si vuole, in una riga | Semplice | Sempre |
| **Descrizione** | 2-3 frasi che spiegano il problema o l'obiettivo | Semplice | Sempre |
| **Scenari** (BDD) | Come si prova la modifica: Dato/Quando/Allora/Mi aspetto | Semplice | **≥1 sempre** |
| **Definition of Done** | Le condizioni che dicono "quando è fatto" | Semplice | Sempre (≥1) |
| **Analisi tecnica** | `path:riga`, causa, stack, file da toccare | Tecnico (deepdive) | Opzionale |
| **Assets** (mockup) | Immagini/PDF che aiutano chi lavora il ticket | — | Opzionale, **dopo** |

Il minimo tecnico del backend è "titolo + (descrizione **oppure** ≥1 scenario)". Questa skill alza
l'asticella: **sempre titolo + descrizione + ≥1 scenario + almeno una DoD**. L'analisi tecnica è dove
va tutto il gergo.

## Titolo e descrizione — semplici, per chiunque

Titolo: una riga che dice **cosa** succede o **cosa** si vuole, leggibile in due secondi. Descrizione:
2-3 frasi sul **cosa/perché**, mai sul **come**. Nomi di classe, endpoint, stack trace e messaggi
d'errore grezzi vanno nell'analisi tecnica.

- ❌ Titolo: `NoMethodError in Orders::Create#call su nil.address`
- ✅ Titolo: `Il salvataggio di un ordine va in errore quando manca l'indirizzo`

- ❌ Descrizione: "`address_id` arriva nil, `customer.addresses.find_by(id: …)` ritorna nil, la
  validazione esplode con un 500."
- ✅ Descrizione: "Quando si salva un ordine senza scegliere l'indirizzo, l'operazione fallisce con un
  errore poco chiaro invece di chiedere gentilmente di selezionarlo."

## Scenari — sempre almeno 1, per provare la modifica

Uno scenario serve a **chiunque** per verificare che la modifica funzioni, senza leggere codice. Si
scrive in linguaggio naturale, in quattro momenti:

- **Dato che** … (la situazione di partenza)
- **Quando** … (l'azione dell'utente)
- **Allora** … (cosa succede)
- **Mi aspetto** … (il risultato corretto)

Esempio (semplice, senza tecnicismi):

> **Dato che** sto creando un nuovo ordine
> **Quando** non scelgo l'indirizzo e premo "Salva"
> **Allora** vedo un messaggio che mi chiede di scegliere l'indirizzo
> **Mi aspetto** che l'ordine non venga salvato finché non lo scelgo

Consigliato **più di uno**: caso normale (happy path) + caso limite + caso d'errore. Nomi di classe ed
endpoint stanno nell'analisi tecnica, non negli scenari.

## Definition of Done — sempre presente, semplice

Le condizioni dicono **"quando il lavoro è fatto"**. Una riga per condizione, ognuna verificabile e
comprensibile da chiunque. Sempre almeno una, in parole semplici.

- ✅ "L'utente vede un messaggio chiaro se manca l'indirizzo"
- ✅ "Il salvataggio non va più in crash"
- ✅ "L'ordine si salva solo con un indirizzo valido"
- ❌ "`requires_address` non solleva `RecordInvalid`" (è gergo → sta nell'analisi tecnica)

## Analisi tecnica — qui si va in profondità

L'unico campo dove il deepdive è **benvenuto**. Ci va tutto ciò che aiuta chi implementa:

- `path:riga` dei file coinvolti
- la **causa probabile**, scritta come **ipotesi** e non come fatto se non è stata vista nel codice
- stack, messaggi d'errore esatti, note d'implementazione, file da toccare

È separato dal corpo apposta: chi legge solo il corpo capisce il ticket; chi lo implementa scende qui.

**Forma obbligata**, quattro etichette in grassetto, le ultime tre solo se hanno contenuto:
`**Approccio:**` (file, mosse, `path:riga`) · `**Perché:**` (la decisione e l'alternativa scartata) ·
`**Rischi:**` · `**Aperto:**`. È ammesso anche `**Consigli:**`, per il lavoro nuovo già visto. Il bersaglio è 900 caratteri, il tetto 1.500: chi lo satura sta
raccontando invece di riassumere. Le regole per esteso (resoconto, commenti, l'etichetta
`Consigli:` che diventa un link) stanno in `references/scrittura.md`.

## Assets (mockup) — dopo la creazione, se aiutano

Se un mockup o uno screenshot rende il ticket più chiaro per chi lo lavora, si allega **dopo** aver
creato il ticket:

```bash
cyi tickets attach <CODE> -p <KEY> --file ./mockup.png
```

Tipi ammessi: `png` / `jpeg` / `gif` / `webp` / `pdf` / `txt`, max 10 MB. Un mockup **HTML** viene
rifiutato anche rinominato `.txt`: il server guarda i primi byte del file. Si antepone una riga di
testo semplice (non markup) prima di `<!DOCTYPE html>` e si allega come `.txt`.

## Domande al team — sezione Domande

Se qualcosa non è chiaro e serve la risposta di qualcuno, **dopo** aver creato il ticket si aggiungono
le domande nella **sezione Domande** del ticket, una per chiamata (max 240 caratteri ciascuna):

```bash
cyi tickets questions ask ABC-12 -p ABC --body "L'indirizzo mancante deve dare errore o usare quello di fatturazione?"
cyi tickets questions ask ABC-12 -p ABC --body "Vale anche per gli ordini creati dall'app o solo dal sito?"
```

Le domande stanno solo lì, né nei commenti né nel corpo. `--blocking` ferma gli agenti finché non c'è
risposta; `--shared` la rende visibile anche al cliente. Elenco e risposte: `cyi tickets questions list`.

## Come si crea (CLI)

Un solo comando, corpo completo (vale per ogni kind):

```bash
cyi tickets create -p ABC --kind bug \
  --title "Il salvataggio di un ordine va in errore quando manca l'indirizzo" \
  --description "Salvando un ordine senza indirizzo, l'operazione fallisce con un errore poco chiaro." \
  --scenarios '[{"title":"Indirizzo mancante","step_given":"sto creando un ordine","step_when":"non scelgo l indirizzo e premo Salva","step_then":"vedo un messaggio che me lo chiede","step_expected":"l ordine non viene salvato finché non lo scelgo"}]' \
  --condition "L'utente vede un messaggio chiaro se manca l'indirizzo" \
  --condition "Il salvataggio non va più in crash" \
  --technical-analysis "**Approccio:** validare address_id prima del find_by in app/services/orders/create.rb:52. **Aperto:** default a indirizzo di fatturazione?" \
  --status open --priority medium
```

- `--scenarios '<JSON>'` per N scenari; per **un solo** scenario bastano le scorciatoie
  `--step-given` / `--step-when` / `--step-then` / `--step-expected`.
- `--condition` è **ripetibile** (una per riga di DoD).
- `--kind` accetta **solo** `bug` / `story` / `task` / `epic` (default `bug`). Regola pratica: `story`
  per ciò che l'utente vede cambiare, `task` per il lavoro tecnico, `epic` per il contenitore, `bug`
  per ciò che è rotto.
- `--status` e `--priority` sono facoltativi (default `open` e `medium`) e accettano codice, etichetta
  o id. Si usa il **codice** (`open`, `in_progress`, `high`): è stabile, mentre le etichette cambiano
  da un'organizzazione all'altra. I valori ammessi: `cyi tickets statuses` e `cyi tickets priorities`.
- Con `--json`, un errore esce come JSON (`.error.code`, `.error.message`) con exit 1: si legge il
  messaggio, non solo il codice d'uscita.

## Regole ferree

- SEMPRE titolo + descrizione comprensibili a un **non-tecnico**: cosa/perché, mai come.
- SEMPRE **≥1 scenario** semplice (Dato/Quando/Allora/Mi aspetto) per provare la modifica.
- SEMPRE almeno una **DoD** semplice e verificabile.
- Il deepdive tecnico SOLO in `technical_analysis`: gergo, nomi di classe e stack trace restano fuori dal corpo.
- Assets (mockup) **dopo** la creazione, via `cyi tickets attach`, se rendono il ticket più chiaro.
- Domande nella **sezione Domande** (`cyi tickets questions ask`), mai come commento né nel corpo.
- Prima di creare, SEMPRE cercare i duplicati (`cyi tickets list`), come dice la `SKILL.md`.
- Un ticket `Open` e lavorabile può essere preso da un agente automatico entro pochi minuti dalla
  creazione. Se lo lavori tu in sessione, subito dopo il `create` lancia
  `cyi tickets eligibility <CODE> -p <KEY> --block`. Metti nel corpo **tutte** le decisioni: un worker
  già partito legge i commenti solo all'avvio.
- `In Review` non prova la consegna: il commento «Fatto» di un agente non è codice. Prima di
  `cyi tickets approve` (che porta il ticket al primo stato di chiusura) verifica che il codice sia
  raggiungibile dal ramo principale: `git branch -r --contains <sha>` deve includere il ramo
  principale remoto (per esempio `origin/main`), non solo il ramo del ticket. Poi rileggi lo stato
  con `cyi tickets show`: un agente può averlo spostato nel frattempo.
