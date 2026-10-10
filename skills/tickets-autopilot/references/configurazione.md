# cyi:tickets-autopilot — Default e variabili d'ambiente

Da leggere prima del passo 5 del Flusso (preparazione del driver), e quando l'utente chiede di
cambiare un default.

## Default

- Intervallo dell'aggiornamento: 20 minuti (`--interval`). Un solo watcher copre tutti i driver log.
- Lotto di rilascio: 5 ticket mergiati per progetto (`AUTOPILOT_RELEASE_EVERY`); `0` disattiva la
  soglia.
- I worker sono seriali dentro un repository e possono girare in parallelo fra repository indipendenti.
- La coda di un repository nuovo si allarga dopo un ticket pilota riuscito.
- Il censimento legge ogni ticket lavorabile con i suoi commenti, 6 `tickets show` alla volta; su un
  progetto con ~90 lavorabili impiega ben meno di un minuto. Per i soli ticket con prerequisiti
  aperti aggiunge un `tickets dependencies list`.
- TTL della presa: 1 ora, rinnovata ogni 20 minuti (`AUTOPILOT_LEASE_TTL`,
  `AUTOPILOT_LEASE_RENEW_EVERY`).
- Modello del worker: `AUTOPILOT_MODEL` (default `claude-opus-5[1m]`). Branch base:
  `AUTOPILOT_BASE_BRANCH`; se non è impostata, il driver usa `origin/HEAD` del repository e, in
  mancanza, `main`. Il ticket nasce da quel branch e ci viene mergiato solo se il checkout principale
  è su quel branch: altrimenti `TICKET-CONFLICT`, branch e worktree restano.
- Sessioni sterili prima di mettere un ticket da parte: `AUTOPILOT_STERILE_MAX` (default 2). Il
  censimento legge la stessa variabile del driver.
- Notifiche: spente di default. `AUTOPILOT_NOTIFY_CMD` può essere il percorso di un eseguibile
  (anche con spazi, senza virgolette) oppure una riga di comando con i suoi flag. In entrambi i casi
  il testo dell'avviso arriva come ultimo argomento e anche nella variabile `AUTOPILOT_NOTIFY_TEXT`,
  per i comandi che lo vogliono altrove (una pipeline, un corpo JSON). Partono solo gli avvisi della
  riga `AVVISI:`, i battiti di routine no; un comando che fallisce non ferma il battito.
- Binario del worker: `AUTOPILOT_CLAUDE` (percorso o nome) se impostata, altrimenti `claude` dal
  `PATH`. Se non si trova, il driver scrive `DRIVER-HALTED reason=claude-missing`, esce con codice 3
  e non tocca nessun ticket.
- Lingua dei testi al cliente (commenti del worker e del driver): `CLOSEYOURIT_LANG` se impostata;
  altrimenti la riga `Ticket language:` della sezione `## CloseYourIt` di `AGENTS.md` o `CLAUDE.md`
  del repository; altrimenti la lingua del ticket; inglese se non si capisce.

## Ambiente del driver

- Sourceare `scripts/lib.sh` e caricare la mappatura degli stati dell'organizzazione, sovrascrivibile
  con `AUTOPILOT_ST_*` (da esportare prima di lanciare il driver).
- `AUTOPILOT_WORKDIR="${SCRATCH:-/tmp}/cyi-tickets-autopilot"`.
- `AUTOPILOT_TEMPLATE` su `scripts/prompt-template.txt`.
- Worktree: `AUTOPILOT_WORKTREES_ROOT` se impostata (un worktree per ticket in
  `$AUTOPILOT_WORKTREES_ROOT/<CODE>`), altrimenti `<repo>.worktrees/<CODE>` accanto al repository.
  Serve quando le convenzioni del repository prescrivono un'altra posizione.
- Gli stati servono al prompt e a disfare uno stato che il worker ha messo su un lavoro che non è
  esistito. Se `ST_OPEN`, `ST_IN_PROGRESS` e `ST_IN_REVIEW` non sono esportati, il driver chiama da
  solo `resolve_status_ids` (codici standard, o `AUTOPILOT_ST_*`).
- `enumerate_all_codes` (in `lib.sh`) resta solo come ripiego quando il censimento non è potuto
  girare: restituisce tutti i codici in ordine numerico, compresi quelli che una persona si è
  riservata e quelli in attesa di prerequisiti.
