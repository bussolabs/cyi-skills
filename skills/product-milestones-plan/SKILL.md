---
name: product-milestones-plan
description: "Plan from what waits on CloseYourIt: rank ideas, set milestones, group the backlog, convert ideas into tickets, find missing alert rules. Use for «cosa facciamo dopo», «pianifica la milestone», «prepara lo sprint», roadmap."
allowed-tools: Read, Grep, Glob, Bash
---

# CloseYourIt Planning

Idee, milestone, ticket aperti e regole di alert stanno già sul server, ma in quattro liste
separate. Questa skill le mette insieme e propone cosa lavorare dopo, con la **prova** (nel senso del
protocollo) accanto a ogni scelta.

## Routing obbligatorio

Vale il protocollo comune (`references/protocollo-audit.md` della skill `cyi:tickets-manage`). In più:
`references/tickets.md` della skill `cyi:tickets-manage` per la forma di un ticket nato da un'idea, e la panoramica del
progetto (`cyi kb context`) per sapere cosa il prodotto è oggi.

## Modalità

Come nel protocollo. Le mutazioni di questa skill sono: `ideas convert`, `tickets create` per le
fette, `tickets dependencies add`, `milestones create` / `update`, `tickets update` per assegnare
una milestone, `alerts create` / `update`. Partono su richiesta esplicita, dopo aver mostrato la
bozza. `milestones delete` e `ideas delete` sono
irreversibili e restano fuori da questa skill.

## Raccogliere

Otto letture, tutte con `--json` perché servono i campi per incrociare le liste (flag in
`--help`): `cyi ideas list`, `cyi ideas show`, `cyi milestones list`, `cyi tickets list`,
`cyi usage list`, `cyi alerts list`, `cyi errors list`, `cyi releases list`.

**Fatto quando:** tutti gli otto comandi hanno risposto, o il report dice quale è fallito e perché.

## Ragionare

1. **Idee**: voti e commenti sono l'interesse dichiarato; `usage` e `errors` sono l'interesse
   osservato. Un'idea con molti voti su una parte del prodotto che nessuno usa vale meno di una
   con pochi voti su una route che fa 40% del traffico. Ogni idea proposta cita entrambi.
2. **Milestone**: una milestone senza scadenza o senza ticket è un contenitore vuoto; un ticket
   `open` con priorità alta e senza milestone è lavoro senza data. Entrambi sono rilievi.
3. **Capacità**: il ritmo dei rilasci (`releases`) e le durate reali dei ticket (autopilot,
   `timings.js` se disponibile) dicono quanto entra in una milestone: la proposta sta lì dentro.
4. **Alert**: per ogni segnale che il progetto emette (errori, uptime, metriche, server) deve
   esistere una regola in `cyi alerts list` con un canale di consegna. Un segnale senza regola è un
   guasto che nessuno vedrà di notte.
5. **Doppioni**: un'idea che descrive un ticket già aperto si collega (`ideas link`) o si archivia
   con il riferimento; si converte solo un'idea senza ticket.

**Fatto quando:** ogni idea, milestone, ticket senza milestone e segnale ha il suo **destino** nel
report, e ogni idea proposta cita interesse dichiarato e osservato.

## Domande all'utente

Le decisioni si chiedono a turni: in un turno tutte le domande a cui si può rispondere adesso,
numerate, ognuna con la risposta consigliata:

❓ **D1** — **<titolo>**: <domanda>
➡️ <risposta consigliata>

Una domanda che dipende da un'altra ancora aperta aspetta il turno dopo, che parte solo dopo le
risposte. Ciò che si ricava da `cyi` o dal codice non si chiede.

## Tagliare in fette

Un'idea o una milestone diventa ticket come **fette verticali**:
- ogni fetta è un percorso stretto ma completo attraverso tutti gli strati (dati, server, UI, test),
  dimostrabile o verificabile da sola, abbastanza piccola per una sessione di un agente;
- un eventuale prefactoring è la prima fetta; ogni fetta dichiara quali altre la bloccano;
- eccezione: una modifica meccanica larga su tutto il codice (rinomina, cambio di tipo) va in
  sequenza expand → migrate a lotti → contract; ogni lotto è bloccato dall'expand, il contract da
  tutti i lotti.

Lo spezzatino si mostra numerato, una riga per fetta: `N. <titolo> — bloccato da: <numeri o
nessuna> — consegna: <cosa si vede o si verifica>`, e si itera finché l'utente lo approva. Poi si
crea ogni ticket e si registra ogni «bloccato da» con `tickets dependencies add` (sotto).

**Fatto quando:** spezzatino approvato, un ticket per fetta, ogni «bloccato da» registrato come dipendenza.

## Materializzare, su richiesta

```bash
cyi tickets create -p <KEY> --title "<Fetta>" --kind story --json   # --kind story esplicito: il default di `tickets create` è bug
cyi tickets dependencies add <ID> <BLOCKER> -p <KEY>        # ordine: prima il ticket bloccato, poi chi lo blocca
cyi tickets update <CODE> -p <KEY> --milestone-id <ID>      # senza --replace: con --replace il server svuota gli altri campi
```

Il resto è in `--help`: `cyi ideas convert`, `cyi milestones create`, `cyi alerts create`.

`ideas convert` produce una bozza AI del ticket e il collegamento nativo all'idea: va letta e
corretta secondo `references/tickets.md` della skill `cyi:tickets-manage` prima di considerarla fatta. Un'idea in più fette
converte così la prima fetta (bozza ristretta a quella fetta); le altre nascono con `tickets create`.

**Fatto quando:** ogni mutazione richiesta è riuscita e ogni ticket convertito rispetta `references/tickets.md` della skill `cyi:tickets-manage`.

## Contratto di output

Quello del protocollo, con questa struttura: **prossima milestone proposta** (titolo, scadenza,
ticket dentro, perché ci stanno); **idee da convertire** con la prova dichiarata e osservata e il
loro spezzatino in fette; **idee da archiviare o collegare**; **ticket senza milestone** e **milestone
vuote**; **segnali senza alert**; decisioni lasciate all'utente, come turno di domande.
