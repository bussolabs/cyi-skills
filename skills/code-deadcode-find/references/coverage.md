# La copertura — la parte più facile da sbagliare

## Le tre condizioni di utilizzabilità (tutte e tre, o l'asse si spegne)

1. **Freschezza**: `age_days ≤ 14`, e nessun commit sul file più recente del timestamp del
   resultset (per-file lo scanner marca `deriva`).
2. **Completezza del run**: `last_run.line ≥ minimum_coverage_line − 5`. Motivo empirico: 9
   resultset su 13 nella fleet stavano fra 7,9% e 50,6% — residui di run parziali.
3. **Deriva dichiarata**: `files_in_resultset_missing_on_disk` sotto il 5%, altrimenti il
   resultset descrive un'altra revisione.

Quando falliscono, il referto NON tace: la sezione «perché la copertura non è utilizzabile» coi
numeri È il risultato — e il censimento resta col tetto a Ipotesi.

## Il formato verificato del resultset

- Più command coesistono (`rspec-shard-1`, `rspec-shard-2`, `RSpec`) e si **uniscono sommando**
  gli hit: sono complementari per costruzione. Un file a zero in uno shard e caldo in un altro è
  un file caldo.
- Le due chiavi per suite: `coverage` (i file CARICATI) e `tracked_files` (quelli che la
  configurazione copriva e nessuno ha caricato). **`mai_caricato` si legge da `tracked_files`.**
  Attenzione: su 4 repo su 5 quella chiave è vuota, perché in test Rails carica tutto — lì il
  segnale utile è `zero_percento` (caricato e mai eseguito) più il ramo mai preso.
- I rami hanno chiave `"[:if, 0, 34, 6, 34, 57]"` con figli `[:then, …]` / `[:else, …]`:
  tipo, id, riga e colonna di inizio/fine. **Gli hit della condizione padre sono la discriminante
  di tutto**: senza, non distingui un `else` mai preso in un metodo chiamato 412 volte da un ramo
  in un file mai caricato.
- Rinormalizzazione dei path via `coverage/workspace.txt` quando presente (gli shard CI girano in
  un'altra cartella); su macOS `/var` e `/private/var` sono lo stesso posto.

## Da dove arriva un resultset buono

1. `coverage/.resultset.json` locale, se le tre condizioni passano.
2. `cyi coverage show -p <KEY>`: l'estratto pubblicato dalla CI dal branch di default
   (CYSK-25/26) — dice subito se la misura è credibile.
3. Artifact CI degli shard (retention 1 giorno).
4. Esecuzione locale della suite SOLO su autorizzazione esplicita, col costo dichiarato
   (closeyourit-rails: 13.150 esempi, ~61 minuti seriali).

**Mai** dedurre la copertura per-file da `.last_run.json`: contiene solo il totale.
