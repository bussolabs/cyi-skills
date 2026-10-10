# Contratti vendorizzati (CYSK-33)

Copie **byte per byte** dei bundle canonici di
[`closeyourit-docs/contracts`](https://github.com/bussolabs/closeyourit-docs/tree/main/contracts),
pinnate da un `LOCK.json` accanto alla cartella della versione. Le prove di questo repository leggono
questi file invece di ricordarsi cosa diceva il contratto.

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
cp -R <closeyourit-docs>/contracts/agent-clarification/v1 test/contracts/agent-clarification/v1
shasum -a 256 test/contracts/agent-clarification/v1/SHA256SUMS
```

e nel `LOCK.json` si aggiornano `commit` (il commit di `closeyourit-docs` su `main` da cui si e'
copiato, che deve esistere davvero) e `sha256sums` (il digest appena stampato). Una patch anticipata
sarebbe `commit: null` con una nota: qui non e' ammessa, e `contract-vendored.test.mjs` la rifiuta.

## Cosa questi controlli NON vedono

Che il commit pinnato sia ancora l'ultimo del canonico. Per saperlo serve leggere
`closeyourit-docs`, che e' privato: il workflow riusabile
`bussolabs/closeyourit-docs/.github/workflows/contracts-sync.yml` fa esattamente quel confronto, ma
pretende un secret `docs_token` con `contents: read` su quel repository, e questo repository oggi non
ce l'ha (`gh secret list` elenca solo `CYI_PIN_TOKEN`). Non e' stato aggiunto un job che passa sempre
al suo posto: appena il token esiste, il chiamante e' quello documentato in
`closeyourit-docs/contracts/README.md`, con `lock_path: test/contracts/<nome>/LOCK.json`.
