# Contratti vendorizzati

Copie dei bundle canonici dei contratti CloseYourIt, che vivono in un repository privato, pinnate da
un `LOCK.json` accanto alla cartella della versione. Le prove di questo repository leggono questi file
invece di ricordarsi cosa diceva il contratto.

**Copia ripulita.** Rispetto al canonico, README, descrizioni ed esempi sono ripuliti dai riferimenti
all'installazione di chi mantiene il progetto (codici ticket, nomi di repository, persone). La
semantica degli schemi e' la stessa: tipi, campi obbligatori, enum, nomi dei campi e `$id` non
cambiano. Per questo `SHA256SUMS` e il `sha256sums` del `LOCK` descrivono la copia ripulita, non i
byte del canonico; `commit` resta il commit canonico da cui la copia e' partita.

| Bundle | Chi lo usa qui |
|---|---|
| `agent-result/v1` (`LOCK.json`) | `skill-result-contract.test.mjs` — gli stati che ogni skill puo' emettere, e l'uscita di ciascuna fase, letti da `$defs.<fase>_result.properties.state.enum` |
| `agent-result/v2` (`LOCK.v2.json`) | idem: `plan` e `autopilot` dichiarano `contract_version: 2`, e `planner_result.already-done` esiste **solo** qui — gli stati attesi sono l'unione delle due versioni, perche' il server accetta entrambe |
| `agent-clarification/v1` (`LOCK.json`) | `clarification-contract.test.mjs` — le nove fixture ufficiali dello stato dei chiarimenti, i campi che il cancello legge e il marker documentato nel README del contratto |

`contract-vendored.test.mjs` verifica che la copia sia integra e pinnata: `SHA256SUMS` che elenca
esattamente i file presenti, checksum di ognuno, digest dichiarato nel `LOCK`.

## Ri-vendorizzare

Quando il canonico cambia, la copia si **rifa'**, non si modifica a mano:

```sh
rm -rf test/contracts/agent-clarification/v1
cp -R <contratti-canonici>/agent-clarification/v1 test/contracts/agent-clarification/v1
```

poi si ripete la pulizia (nessun riferimento all'installazione, semantica degli schemi intatta), si
riscrive `SHA256SUMS` e si stampa il suo digest:

```sh
(cd test/contracts/agent-clarification/v1 && find . -type f ! -name SHA256SUMS | sort | xargs shasum -a 256 > SHA256SUMS)
shasum -a 256 test/contracts/agent-clarification/v1/SHA256SUMS
```

e nel `LOCK.json` si aggiornano `commit` (il commit canonico su `main` da cui si e' copiato, che deve
esistere davvero) e `sha256sums` (il digest appena stampato). Una patch anticipata sarebbe
`commit: null` con una nota: qui non e' ammessa, e `contract-vendored.test.mjs` la rifiuta.

## Cosa questi controlli NON vedono

Che il commit pinnato sia ancora l'ultimo del canonico. Per saperlo serve leggere il repository
canonico, che e' privato, e questo repository non ha una credenziale per farlo. Non e' stato aggiunto
un job che passa sempre al suo posto.
