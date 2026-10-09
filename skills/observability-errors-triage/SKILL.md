---
name: observability-errors-triage
description: "Triage the production signals CloseYourIt collects (errors, slow queries, uptime, logs, server alerts): separate noise from real failures and promote the real ones to tickets. Use for «fai il triage», «cosa sta rompendo in produzione», «il sito è giù?», «perché è scattato l'alert»."
allowed-tools: Read, Grep, Glob, Bash
---

# CloseYourIt Triage

I segnali sono già sul server. Questa skill li legge tutti insieme, separa il rumore dai guasti, e
trasforma il guasto in un ticket con le prove dentro. La skill `cyi:tickets-manage` è la meccanica del
singolo comando; qui c'è il giro completo.

## Routing obbligatorio

Vale il protocollo comune (`references/protocollo-audit.md` della skill `cyi:tickets-manage`: routing,
modalità, risoluzione del progetto, gate di confidenza, deduplicazione, contratto di output). In
più: `references/osservabilita.md` della skill `cyi:tickets-manage` è la pipeline canonica di questa
skill, e le regole di alerting del progetto (AGENTS.md / CLAUDE.md / la sua documentazione), se ci sono.

**Fatto quando:** il protocollo, i suoi documenti e i due riferimenti sopra (se esistono) sono letti per intero.

## Modalità

Come nel protocollo: il giro finisce con il report. Ogni mutazione — `errors resolve` / `ignore` /
`mute` / `merge` / `split`, `errors promote`, `metrics promote`, `monitors pause` — parte dopo il sì
dell'utente e compare nel report. `errors delete` e `monitors delete` sono irreversibili: li lancia
l'utente, mai questa skill. Nessuna lettura di segreti, nessun comando con segreti di produzione,
nessun dato personale o log grezzo nei ticket.

## Raccogliere, in JSON, solo il pertinente

```bash
cyi errors list -p <KEY> --status unresolved --page N --json   # senza --status escono anche risolti e ignorati
cyi metrics list -p <KEY> --page N --json                       # paginato: va scorso tutto
cyi monitors show <ID> -p <KEY> --json                          # lo stato vero sta in `current_status` e `last_checked_at`
cyi logs list -p <KEY> --json                                   # vuoto anche quando il progetto non invia log
cyi alerts list --page N --json                                 # paginato: va scorso tutto
cyi tickets list -p <KEY> --page N --json                       # paginato: serve tutto per riconoscere i doppioni
```

Il resto è lettura semplice, flag in `--help`: `cyi errors show`, `cyi metrics show`,
`cyi monitors list`, `cyi servers list`.

Le liste sono paginate a **10 righe** e non lo dicono: si scorre `--page` finché una pagina torna
con meno di 10 righe, così il triage copre tutto e non solo i dieci segnali più recenti. `errors
list` senza `--status` include anche risolti e ignorati. Le metriche sono aggregati dal primo
campione (`first_seen_at` può essere di mesi fa): il `max` racconta un incidente passato, il
`last_seen_at` dice se il gruppo è vivo.

Finestra dichiarata prima di iniziare. Senza project key univoca ci si ferma al passo di
risoluzione del protocollo.

**Fatto quando:** finestra dichiarata, e ogni lista paginata letta fino a una pagina con meno di 10 righe.

## Correlare

1. Scartare subito: risolto, ignorato, silenziato, già collegato a un ticket aperto, duplicato di un
   gruppo già visto. Registrare il motivo di ogni scarto.
2. Ordinare per severità, frequenza e recency: cento occorrenze vecchie di un mese contano meno di
   dieci di stanotte.
3. Per ogni gruppo di errore seguire stack, culprit e log tramite trace ID; aprire i file indicati
   e distinguere fatto, causa verificata, ipotesi.
4. Un monitor giù e un gruppo di errori nuovo nella stessa finestra sono un incidente solo.
5. Un alert scattato senza segnale sotto è una regola da rivedere, non un guasto.
6. Il rumore (stesso errore da un bot, da un crawler, da un pre-launch report di Google Play) si
   propone da silenziare, con la prova che è rumore.

**Fatto quando:** ogni segnale è candidato, scartato con motivo, rumore con prova, o alert da rivedere.

## Verificare ogni candidato

Gate del protocollo. In più, per un segnale: ID del gruppo, frequenza e primo/ultimo visto,
ambiente, culprit o URL, e il ticket aperto più vicino con il motivo per cui non è lo stesso.

**Fatto quando:** ogni candidato è un rilievo con tutti questi elementi, oppure sta tra le ipotesi.

## Materializzare

- Errori e metriche verificati → `cyi errors promote <ID> -p <KEY> --json` /
  `cyi metrics promote <ID> -p <KEY> --json`: tengono il collegamento nativo e la dedup lato server.
- Uptime, log ricorrenti e anomalie server senza promote → ticket net-new secondo
  `references/tickets.md` della skill `cyi:tickets-manage`, con gli ID dei segnali in `--technical-analysis`.
- Arricchire con `cyi tickets comment`, come nel protocollo.
- Rumore verificato, dopo il sì dell'utente: `cyi errors bulk-triage`, `cyi errors mute`,
  `cyi errors merge` (flag in `--help`).

**Fatto quando:** ogni rilievo ha un destino, e ogni ticket net-new porta gli ID dei segnali.

## Contratto di output

Quello del protocollo, con in testa una riga di stato: «produzione ok» oppure «incidente in corso»
con il segnale che lo dimostra. Poi i segnali promossi o da promuovere, i segnali scartati con il
motivo, le regole di alert da rivedere, e le decisioni che restano all'utente (silenziare, unire,
chiudere).
