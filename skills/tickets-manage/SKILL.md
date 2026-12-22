---
name: tickets-manage
description: "CloseYourIt tickets and signals through the `cyi` CLI: create, deduplicate, inspect, update or comment on a ticket, or look up one error, log or monitor already identified. Use whenever the user says ticket without naming Jira or GitHub, or mentions closeyour.it or `cyi`."
---

# CloseYourIt

Usa la CLI `cyi` già autenticata. Il suo token e i segreti di configurazione restano fuori dal
transcript: non si leggono e non si stampano, nemmeno il prefisso del token.

## Convenzioni condivise

- `$CLOSEYOURIT_REPOS_ROOT` è la cartella che contiene i repository di chi usa le skill. Variabile
  vuota: il report dice «cartella dei repository non configurata (`CLOSEYOURIT_REPOS_ROOT`)» e
  quello che ne dipende si chiede all'utente.
- `$CLOSEYOURIT_KB_ROOT` è la tua knowledge base locale, se ne hai una: ci si cercano le
  convenzioni del progetto. Variabile vuota: il report dice «knowledge base non configurata
  (`CLOSEYOURIT_KB_ROOT`)» e si prosegue senza indovinare un percorso.
- `$CLOSEYOURIT_LANG` è la lingua in cui rispondere (`it`, `en`, `de`…): risposte, report, testo dei
  ticket e commenti al cliente. Variabile vuota: per ticket e commenti al cliente vale la riga
  `Ticket language:` della sezione `## CloseYourIt` del repository (la scrive `/cyi:setup-init`), se
  c'è; altrimenti la lingua della conversazione, e senza conversazione (lavoro automatico) quella del
  ticket. Fanno eccezione le etichette fisse di
  `references/scrittura.md`, che il server riconosce per nome.
- `$CLOSEYOURIT_SECRETS_SYNC` decide se `cyi secrets sync` chiede conferma: `ask` (default, anche a
  variabile vuota) oppure `auto`. Dettagli in `references/sicurezza.md`.
- Prima dei file su disco, chiedere al server cosa deve sapere chi lavora sul progetto:
  `cyi kb context -p <KEY>` e `cyi guidance show -p <KEY>`, con la key trovata come dice «La key del
  progetto» qui sotto.
- Le skill di audit (bug-hunter, ci-analyzer, seo, geo, deep-audit, triage) seguono
  `references/protocollo-audit.md`: routing, modalità, risoluzione del progetto, gate di
  confidenza, deduplicazione, contratto di output. Ogni skill scrive solo le sue differenze.

## La key del progetto

Ogni skill CloseYourIt trova la key così, e in nessun altro modo:

1. Nel file di istruzioni del repository (`AGENTS.md` o `CLAUDE.md` più vicino) la sezione
   `## CloseYourIt` con la riga `Project key: ABC`. La scrive la skill `/cyi:setup-init`.
2. Se manca: `cyi projects github-map --connected-only --json`, e tenere la sola voce il cui
   `repository.full_name` coincide con il remoto `origin` (`owner/repo`, senza badare alle maiuscole).
3. Se manca anche quella, o le voci sono più di una: mostrare `cyi projects list`, chiedere
   all'utente quale progetto e suggerirgli `/cyi:setup-init`, così la volta dopo la key è scritta.

Mai indovinare una key. La key trovata si conferma con `cyi projects show <KEY>`.

## Instradare la richiesta

- Creazione o manutenzione di ticket: leggere per intero `references/tickets.md`; per analisi
  tecnica, resoconto e commenti anche `references/scrittura.md`.
- Errori, performance, log, uptime o server: leggere per intero `references/osservabilita.md`.
- Segreti, token, asset dei server o esecuzione in produzione: leggere per intero
  `references/sicurezza.md`.
- Un rilievo da riportare (audit, verifica, «è un bug?»): `references/rilievi.md`.
- Una pagina della knowledge base CloseYourIt da scrivere o giudicare: `references/formati-kb.md`.
- Errore non banale della CLI: leggere il codice d'errore e il messaggio esatti, poi
  `references/cli-trappole.md` prima di sperimentare.
- Prima di concludere che un comando manca, che un elenco è completo o che uno stato è cambiato:
  `references/cli-trappole.md`.

**Fatto quando:** ogni documento che corrisponde alla richiesta è letto per intero, e ogni
conclusione su comandi mancanti, elenchi completi o stati cambiati è passata da `references/cli-trappole.md`.

## Invarianti

1. Eseguire `cyi whoami | sed '/^Token:/d'` (`whoami` stampa il prefisso del token); se non autenticato, chiedere all'utente di lanciare
   `cyi login` e fermarsi.
2. Risolvere il repository interessato e la key del progetto come dice «La key del progetto».
3. Elencare i ticket esistenti ed evitare i duplicati.
4. Tenere distinti descrizione per l'utente, scenari, Definition of Done e analisi tecnica.
5. Ogni causa e ogni identificatore citato viene dal codice o dal server. I valori di lookup
   mutabili si risolvono a runtime.
6. Un ticket nuovo nasce dopo che l'utente ha visto la bozza e l'ha confermata, salvo che abbia
   chiesto esplicitamente un flusso di triage autonomo.
7. Riportare il codice del ticket risultante. L'URL solo se la CLI lo restituisce: non si
   costruisce a mano, perché ogni istanza CloseYourIt ha il suo indirizzo.
8. Prima di lavorare a mano un ticket, bloccarlo alle macchine: `cyi tickets eligibility <CODE> -p <KEY>
   --block --reason "worked by hand"`. Se lo si crea per lavorarlo subito, il blocco viene subito dopo
   `tickets create`: una macchina lo prende entro circa un minuto. Se una macchina ci sta già lavorando,
   non lavorarlo e dirlo all'utente.

Per i segnali promuovibili usare `cyi errors promote` o `cyi metrics promote`, così restano il
collegamento nativo e la deduplicazione lato backend. Un ticket promosso si arricchisce con i
commenti (`cyi tickets comment`): una modifica parziale non passa mai da un update full-replace.

Le operazioni sensibili davvero volute le esegue l'utente direttamente (elenco completo, per
categoria, in `references/sicurezza.md`). Da questa skill, quindi, mai: leggere o esportare valori
segreti (anche come file, con `cyi secrets assets download`), mutare un vault CloseYourIt (anche
`cyi shared`, gli asset segreti e le approvazioni di `cyi vault requests`), creare, ruotare o
revocare credenziali e accessi, modificare asset sensibili dei server, eseguire `cyi run` con
segreti di produzione. `cyi secrets sync` propaga anche i valori di
produzione: segue `$CLOSEYOURIT_SECRETS_SYNC`, e dice sempre su quale progetto agisce. Se una di queste
operazioni CloseYourIt è bloccata, non usare provider alternativi.

**Fatto quando:** `cyi whoami` è riuscito senza token nel transcript, la key del progetto è unica,
i ticket esistenti sono confrontati, e il report riporta il codice di ogni ticket creato o toccato
(con l'URL solo se la CLI l'ha restituito).
