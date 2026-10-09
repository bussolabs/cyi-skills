# Trappole della CLI `cyi`

Comportamenti della CLI e del server che fanno arrivare a conclusioni sbagliate. I codici d'errore
(`R409-…`, `R422-…`) sono quelli che la CLI stampa: cercarli qui prima di sperimentare.

## «Il comando non esiste»

- Prima di dirlo: `which cyi` e `cyi --version`, poi confrontare con l'ultima versione pubblicata del
  pacchetto `@bussolabs/closeyourit-cli`. Se divergono si aggiorna la CLI con lo stesso strumento che
  l'ha installata, invece di aggirarla con chiamate HTTP a mano. Poi cercare il comando fra i ticket
  **risolti**, non solo fra gli aperti.
- I comandi di un gruppo si elencano con `cyi <gruppo> --help` (per esempio `cyi tickets --help`).
- Una copia vecchia della CLI, installata con un'altra versione di Node, può stare prima nel `PATH`:
  `which -a cyi` le mostra tutte. `npm -g uninstall` lanciato da un altro Node non la toglie (il
  prefix punta altrove): si toglie dal Node che l'ha installata, o a mano il suo symlink in `bin/` e
  la cartella del pacchetto.

## Elenchi paginati

- `cyi tickets list -p <KEY> --json` restituisce 10 ticket **completi** per pagina (descrizione,
  analisi, scenari, condizioni; `.status` è una stringa); i filtri sono in `cyi tickets list --help`.
  Ciclare fino a `meta.total_pages`, e rileggerlo dopo una scrittura di massa: i ticket nuovi entrano
  in cima e spostano gli altri.
- `cyi personal list` mostra 10 voci e non ha `--page`: il totale sta in `--json` → `.meta.total`.

## Stato e aggiornamenti dei ticket

- `cyi tickets update` cambia solo i campi passati; `--clear <campo>` ne svuota uno apposta.
  `--replace` svuota ogni campo omesso: per una modifica parziale si usa l'update semplice. Ogni
  update fa ricalcolare `agent_eligibility`: un'analisi che nomina un pezzo server mancante o
  lascia una domanda in `**Aperto:**` porta il ticket a `blocked`; rispondere e riscrivere lo
  riporta ad `allowed`. Vault o deploy nell'analisi lo tengono `blocked`: si spezza il ticket.
- `R409-TICKET-020` su `tickets status`: una lavorazione automatica tiene lo stato fino a 24 ore
  dall'ultimo segno di vita; `lease release` non lo scioglie. Prima di lavorare a mano un ticket
  `allowed`: `cyi tickets eligibility <CODE> -p <KEY> --block --reason "..."`.
- `R422-TICKET-014`: il ticket dipende da un altro non chiuso (`cyi tickets dependencies list`).
  Conta lo stato del bloccante, non il suo codice.
- Il commento passa anche quando lo stato è bloccato: cambiare stato **prima** di commentare
  «chiuso», e nei cambi di massa contare ok e falliti con il messaggio esatto.
- `cyi tickets links` elenca e `unlink` toglie, ma non c'è un comando per creare un collegamento:
  uno spostamento fra progetti si scrive nei commenti dei due ticket.

## Progetti e vulnerabilità

- `cyi projects create` crea un progetto senza environment: i secret falliscono con
  `R422-SECRET-001`, `cyi tokens create` con `R422-TOKEN-001`. Rimedio:
  `cyi projects set-environments -p <KEY> --code production --code staging` (sostituisce il set).
- `cyi vulnerabilities rescan` ricrea i finding con id nuovi: gli `ignore` fatti prima tornano
  `open`. Ignorare solo dopo l'ultimo rescan; controllo con `--status ignored --json`.
- Il `fixed_version` di un advisory può essere quello di un altro ramo major. Prima di alzare un
  override di major, leggere tutti i range su OSV:
  `curl -s -X POST https://api.osv.dev/v1/query -d '{"package":{"name":"<pkg>","ecosystem":"npm"}}'`.
