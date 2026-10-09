# cyi:tickets-autopilot — Esiti del driver, chiarimenti e presa

Da leggere quando l'heartbeat riporta un evento che non è `TICKET-DONE` (`TICKET-WAITING`,
`TICKET-ESCALATED`, `TICKET-STERILE`, `TICKET-HELD`, `DRIVER-HALTED`, conflitto, test rossi), e
prima di toccare il prompt del worker o il ciclo dei ticket.

## Chiarimenti al cliente

- Quando manca una decisione funzionale, il worker aggiunge un commento `DOMANDE:` comprensibile al
  cliente con il marcatore nascosto di attesa; si rimuove il worktree vuoto e si prosegue la coda.
  `clarification-state.js` rende il ticket di nuovo lavorabile dopo il primo commento non-autopilot.
- Dopo due cicli di chiarimento, marcare il ticket come escalato tramite il suo marcatore, lasciarlo
  In Progress, riportarlo nell'aggiornamento e chiedere l'intervento umano al posto di un terzo giro.
- L'incertezza tecnica si risolve dal repository; si chiedono solo le decisioni di prodotto
  indispensabili.
- Le domande visibili usano parole semplici, nella lingua dei testi al cliente
  (`references/configurazione.md` §Default), un concetto per domanda, al massimo tre domande, e
  opzioni concrete con un default consigliato quando serve.
- I commenti per il cliente parlano di prodotto; lo stato dell'automazione lo portano i marcatori
  HTML nascosti.
- I commenti sono la fonte di verità duratura — per i chiarimenti come per le sessioni sterili. Un
  commento successivo all'ultimo marcatore è una risposta quando non porta un marcatore autopilot,
  anche se arriva dallo stesso account che usa la CLI. Perciò ogni commento dell'autopilot porta il
  suo marcatore, compreso quello che un worker lascia quando non riesce a rendere verdi i test
  (`blocked`).
- I ticket in attesa lasciano liberi i fratelli e gli altri repository.

## Sessioni sterili

`TICKET-STERILE` vuol dire che il ticket ha già bruciato `AUTOPILOT_STERILE_MAX` sessioni sterili.
Il conteggio vive nei commenti del ticket, accanto ai marcatori di chiarimento, quindi sopravvive a un
riavvio e chiunque lo vede — e **un qualsiasi commento umano sul ticket lo rimette in coda con i
tentativi azzerati**. Viene saltato prima della presa. Riportarlo come lavoro che una persona deve
guardare, dicendo che è rispondere al ticket a sbloccarlo; la soglia resta quella.

## Presa in carico dei ticket

Il driver prende la presa lato server prima di creare il worktree, la rinnova mentre il worker lavora
e la rilascia su ogni uscita. Un ticket già preso — da un altro autopilot, da un agent host o da una
persona — viene loggato come `TICKET-HELD` e saltato, così nessun ticket è lavorato due volte. La presa
la gestisce solo il driver; i worker la lasciano stare.

## Quando la run si ferma da sola

- **Credito finito** (`DRIVER-HALTED reason=session-limit`, senza `DRIVER-END`). È credito finito,
  non un fallimento della coda: la coda è sospesa, non finita. I ticket rimasti restano intatti
  (nessuna presa, nessun worktree, nessuno stato mosso) e quello in lavorazione torna Open senza
  spendere un tentativo. Riportare l'ora di reset e ri-armare un driver solo dopo il reset e il via
  dell'utente, con lo stesso ordine di censimento.
- **Coda finita** (`DRIVER-END`). Tutto ciò che era lavorabile è stato lavorato; l'heartbeat manda un
  riepilogo di chiusura.

- **Worker mancante** (`DRIVER-HALTED reason=claude-missing`, codice di uscita 3). Il binario
  `claude` non si trova: nessun ticket è stato toccato. Installarlo o impostare `AUTOPILOT_CLAUDE`,
  poi rilanciare con lo stesso ordine.

Un driver fermato dal credito omette `DRIVER-END` di proposito: chi vedesse la run come completa
archivierebbe una coda che ha ancora lavoro dentro.

## Conflitti e stati ambigui

Su conflitto, test rossi, worker esaurito o stato esterno ambiguo, preservare worktree e branch e
riportare la condizione; il merge resta al driver, mai forzato. `TICKET-CONFLICT` arriva anche quando
il checkout principale non è sul branch base: il driver non mergia nel branch di qualcun altro.
