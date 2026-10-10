---
name: tickets-autopilot
description: "Work a CloseYourIt backlog autonomously, ticket by ticket, in isolated worktrees with heartbeat updates."
disable-model-invocation: true
---

# CloseYourIt Autopilot

Orchestrare una coda delimitata di ticket CloseYourIt. Questo flusso può consumare molto tempo e
molta quota, e può creare branch, commit, aggiornamenti di ticket, tag e push. L'esecuzione autonoma
e i rilasci partono solo su richiesta esplicita dell'utente: chiedere di guardare o di pianificare
autorizza a censire e presentare il piano, non a eseguire.

## Letture obbligatorie

Prima di eseguire:

- `references/gotchas.md`
- `references/tickets.md` della skill `cyi:tickets-manage` (le regole dei ticket)
- le convenzioni del repository (`AGENTS.md`, `CLAUDE.md`, `README.md`): worktree, test, lingua
- le regole di test del progetto

Worktree: uno per ticket, fuori dal checkout principale, mai annidati; il driver li crea in
`<repo>.worktrees/<CODE>` (se la cartella che contiene il repo sta sotto `apps/`, in
`<cartella>-worktrees/<repo>/<CODE>` accanto al repo) sul
branch `ticket/<CODE>`. Se il repository prescrive un'altra posizione, va detto prima di partire.

Gli altri riferimenti si leggono solo quando servono: `references/configurazione.md` prima del
passo 5 o se l'utente cambia un default; `references/esiti.md` quando l'heartbeat riporta un evento
diverso da `TICKET-DONE`; `references/rilascio.md` solo con un rilascio autorizzato.

**Fatto quando:** le letture obbligatorie sono fatte e la cartella `scripts/` è risolta da questo file.

## Parole

- **presa**: la presa in carico lato server di un ticket (`cyi tickets lease`), la mutua esclusione
  che usano anche gli agent host e le persone.
- **sterile**: una sessione del worker uscita senza commit.
- **prerequisito**: un ticket che deve essere finito (Resolved o Closed) prima che un altro possa
  partire (`cyi tickets dependencies list`). In Review non è finito.

Ingressi: uno o più percorsi assoluti di repository con le key dei progetti CloseYourIt, oppure una
cartella radice che li contiene ricorsivamente.

## Domande all'utente

Piano, decisioni aperte, via libera: si chiede a giri. Ogni domanda che si può fare adesso va nello
stesso giro, numerata, con la risposta consigliata; poi si aspettano le risposte prima del giro dopo.

```
❓ **D1** — **<titolo>**: <domanda>
➡️ <risposta consigliata>
```

## Flusso

1. Per una cartella radice, eseguire `scripts/discover-repositories.js <ROOT>`: unisce i remote
   GitHub `origin` locali con `cyi projects github-map --connected-only --json`. Segnalare e saltare
   i repository locali senza corrispondenza univoca: la corrispondenza viene dalla mappa, mai dal
   nome della cartella.
2. Preflight di autenticazione, branch base puliti, worktree orfani, disponibilità della CI e key di
   progetto per ogni repository trovato. Verificare che `cyi tickets lease --help` risponda: senza
   quel sottocomando ogni presa fallisce e il driver salta tutti i ticket, quindi va detto e ci si
   ferma prima di avviare la run.
3. Censire la coda prima di toccare qualsiasi cosa: `node scripts/census.js <KEY...> --human` (senza
   `--human` per il JSON). È in sola lettura (`tickets statuses`, `tickets list`, `tickets show`,
   `tickets dependencies list`): classifica ogni ticket lavorabile, ordina quelli pronti e incorpora
   le mediane per progetto che `scripts/timings.js` ricava dai driver log passati. Un ticket con un
   prerequisito non finito va in **in-attesa-di-prerequisiti**, con i bloccanti elencati, e resta
   fuori da `order` e `order_then`: si lavora un ticket sbloccato al suo posto. Il server non li
   filtra, li segna solo con `blocked` (dettagli in `references/gotchas.md` §Censimento).
4. Presentare il piano come primo giro di domande: conteggi per categoria, ordine di lavorazione,
   stima con la dimensione del campione su cui poggia, numero di ondate di sessioni; nello stesso
   giro le decisioni che il censimento apre (i ticket «poi, se dai l'ok», i `da-decidere`, il taglio
   della coda). Poi **fermarsi**: worktree, sessioni e cambi di stato partono solo dopo
   l'approvazione. L'approvazione vale per quella coda: se cambia l'insieme dei progetti, si censisce
   e si ripresenta.
5. Preparare l'ambiente del driver (`scripts/lib.sh`, mappatura degli stati, `AUTOPILOT_WORKDIR`,
   `AUTOPILOT_TEMPLATE`) come in `references/configurazione.md`. Gli stati, se non esportati, li
   risolve il driver.
6. Dare al driver l'`order` del censimento — i ticket pronti, già ordinati. `enumerate_all_codes`
   resta solo come ripiego quando il censimento non è potuto girare.
7. Eseguire `scripts/ticket-driver.sh` una volta su un solo ticket pilota. Verificare presa, creazione
   del worktree, esito del worker, test, transizione del ticket, review, merge locale pulito e rilascio
   della presa.
8. Proseguire serialmente per repository. Armare **un solo** `scripts/heartbeat.sh <DRIVER_LOG...>`
   su tutti i log con `run_in_background` e riferire ogni rapporto testualmente. Il watcher tiene il
   suo stato in `<LOG>.beat`, quindi al ri-armo basta rilanciarlo; riporta solo ciò che è successo dal
   battito precedente e si sveglia in anticipo solo su un evento **nuovo** che richiede una persona.
   Una riga `AVVISI:` diversa da `-` è già stata mandata dallo script al comando di notifica, se
   configurato (`AUTOPILOT_NOTIFY_CMD`): basta riferirla.
9. Ricensire ai giri successivi: i ticket con risposta ripartono da soli, e quelli i cui prerequisiti
   sono diventati Resolved o Closed passano fra i pronti.
10. Eventi del driver — chiarimento (`DOMANDE:`, al terzo giro escalato), `DRIVER-HALTED`
    (`reason=session-limit` o `claude-missing`), `TICKET-STERILE`, `TICKET-HELD`, conflitto, test rossi: si gestiscono come
    in `references/esiti.md`. Il merge resta al driver, mai forzato.
11. Rilasciare solo se esplicitamente autorizzato, con `scripts/release.sh` come in
    `references/rilascio.md`.
12. Lasciare i ticket completati In Review per l'approvazione umana; Resolved lo decide una persona.

**Fatto quando:** il driver ha scritto `DRIVER-END` (o `DRIVER-HALTED`, riportato con l'ora di reset),
ogni ticket lavorato è In Review, in attesa di risposta, escalato o sterile, ogni ticket in attesa di
prerequisiti è elencato con i suoi bloccanti, e l'utente ha l'elenco.

## Sicurezza

- Preservare il lavoro sporco non collegato.
- Push solo normali: mai force-push.
- Gli hook sulle operazioni distruttive restano attivi.
- Credenziali fuori da log e remote.
- Il deploy parte solo dal tag, nella CI del progetto (GitHub Actions): mai deploy dalla macchina
  locale.
- Smettere di dispacciare lavoro nuovo prima di gestire un rilascio, un conflitto, un limite di quota
  o un gate fallito.
- Su conflitto, test rossi, worker esaurito o stato esterno ambiguo, preservare worktree e branch.
