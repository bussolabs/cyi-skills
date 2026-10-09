# Fase 1 — inventario funzionale

È la fase che regge tutte le altre: senza inventario, «funziona» e «manca» sono opinioni.

## Le fonti da incrociare

Nessuna basta da sola. Una funzionalità si capisce solo confrontandone almeno tre.

| Fonte | Dove si legge | Cosa dice | Cosa resta da provare |
|---|---|---|---|
| Navigazione | registro di navigazione del progetto, menu, sidebar | cosa è **raggiungibile** cliccando | se funziona |
| Route | `config/routes.rb`, router del framework | cosa è indirizzabile | se ha un ingresso visibile |
| Controller / API / service | il ramo dei controller e dei service | cosa succede davvero | se qualcuno ci arriva |
| Modelli e workflow | modelli, macchine a stati, migrazioni | quali stati esistono e quali transizioni | quali sono raggiungibili |
| Policy, ruoli, permessi | policy, ability, `before_action` | chi può fare cosa | cosa vede chi non può |
| Feature flag | configurazione dei flag | cosa è spento e per chi | da quanto e perché |
| Job e processi asincroni | job, cron, code | cosa accade dopo il click | se qualcuno guarda i fallimenti |
| UI raggiungibile | il browser, Fase 2 | cosa un utente trova | cosa esiste dietro |
| Documentazione e requisiti | README, `docs/`, ticket chiusi | cosa era previsto | cosa è stato consegnato |
| Test | suite, e2e, fixture | cosa è protetto da una regressione | se il test somiglia alla produzione |
| Integrazioni | client, webhook, credenziali dichiarate | cosa dipende da fuori | se funziona oggi |
| Telemetria | eventi, metriche, log strutturati, dashboard | cosa viene usato | cosa serve |

La differenza fra due fonti **è** il rilievo: una route senza voce di menu, un modello con uno stato
che nessuna vista mostra, una funzione documentata che non esiste nel codice, un job che nessuno
osserva.

## I nove stati

Ogni funzionalità riceve esattamente uno stato.

| Stato | Quando |
|---|---|
| **Completa e verificata** | ingresso, happy path, permessi, errori e stati provati e funzionanti |
| **Funzionante ma incompleta** | l'happy path riesce, ma mancano casi limite, errori, ruoli o feedback |
| **Implementata ma non raggiungibile** | il codice c'è, l'utente non ha modo di arrivarci |
| **Raggiungibile ma non funzionante** | l'ingresso c'è, il compito non si porta a termine |
| **Presente ma non verificabile** | non c'è modo di provarla in questo audit (dati, permessi, ambiente) |
| **Documentata ma assente** | promessa da documentazione o UI, senza implementazione |
| **Implementata ma non documentata** | esiste e funziona, nessuno lo dice |
| **Ridondante o apparentemente inutilizzata** | duplica un'altra strada, o nessun segnale d'uso |
| **Non applicabile** | la dimensione non si applica a questa funzionalità |

**«Completa» richiede di averla vista funzionare**, o di averlo dedotto da un test che copre davvero
il comportamento — e in quel caso la prova è il test, con `path:riga`. Una route, un componente o del
codice che sembra implementarla bastano solo a candidarla.

## La telemetria d'uso

Sta sul server: `cyi usage list` elenca route (`Controller#action`), job e chiavi
custom **davvero eseguiti**, per ambiente. È la prova che distingue «apparentemente inutilizzata»
(ipotesi) da «mai eseguita in produzione da N giorni» (fatto); `cyi usage reporters` dice da quando il
dato è affidabile. Senza reporter attivi lo stato resta un'ipotesi, si scrive che l'uso «non è
osservabile», e la mancanza di telemetria diventa essa stessa un rilievo.

## La checklist di completezza

Per ogni funzionalità, dove applicabile. È anche la griglia che produce l'ICF (`indices.md`).

- **Ingresso riconoscibile** — un utente che vuole quella cosa trova il punto di partenza senza
  saperne il nome tecnico.
- **Happy path funzionante** — il caso normale arriva in fondo.
- **Autorizzazioni corrette** — chi può, può; chi non può, riceve un diniego chiaro e non un errore.
- **Validazione** — input mancanti, sbagliati, lunghi, con caratteri speciali, duplicati.
- **Gestione degli errori** — l'errore si capisce, dice cosa fare, e il lavoro non si perde.
- **Stati** — vuoto, caricamento, un elemento, molti elementi, errore, permesso negato.
- **Persistenza** — quello che si salva resta, e resta coerente dopo un refresh.
- **Integrazioni** — le dipendenze esterne funzionano, e il loro fallimento è gestito.
- **Feedback** — l'utente sa che è successo qualcosa, e cosa.
- **Test adeguati** — i confini (0/1/N), i permessi, gli errori, non solo l'happy path.
- **Osservabilità** — quando si rompe in produzione, qualcuno se ne accorge.
- **Documentazione coerente** — quel che è scritto è quel che fa.

Ogni voce prende **sì / no / N/V**. Il **N/V non vale zero**: esce dal denominatore e finisce
nell'elenco delle cose non verificate, con il motivo.

## Come si lavora la fase

1. Elencare le aree dalla Fase 0 e, dentro ciascuna, le funzionalità candidate.
2. Per ognuna, raccogliere le fonti e annotare le **differenze fra fonti**.
3. Assegnare lo stato e compilare la checklist con l'evidenza accanto: `path:riga`, URL, nome del
   test, riga di documentazione.
4. Marcare le funzionalità che la Fase 2 e la Fase 3 dovranno verificare davvero. L'inventario
   propone, il browser conferma.
5. Portare tutto in `features.csv` (colonne in `artifacts.md`).

## Trappole

- **Il codice morto sembra una funzionalità.** Un controller senza route, un componente che nessuna
  view rende: prima di scriverlo come «implementata ma non raggiungibile», cercare chi lo chiama.
- **Un feature flag spento non è una funzione mancante.** È una funzione spenta: si dichiara così, con
  il nome del flag.
- **Una funzione dietro un permesso non è irraggiungibile.** Va verificata con un ruolo che può, o
  dichiarata «osservata con un solo account».
- **La documentazione invecchia più in fretta del codice.** Quando divergono, vince ciò che si osserva,
  e la divergenza è essa stessa un rilievo.
- **Un test verde non è una funzione che funziona.** Guardare cosa asserisce: un test che chiama il
  service e salta il controller lascia scoperto l'ingresso.
- **Le funzionalità grosse vanno spezzate.** «Gestione utenti» non ha uno stato solo: invitare,
  cambiare ruolo, disattivare e reimpostare la password sono quattro funzioni con quattro esiti.
