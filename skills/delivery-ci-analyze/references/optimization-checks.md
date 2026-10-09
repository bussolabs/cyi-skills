# Check di ottimizzazione

Solo controlli automatizzabili sui dati che `ci_run_report.py` produce. Le convenzioni CI
del progetto **non** sono ripetute qui: stanno nei suoi AGENTS.md / CLAUDE.md / documenti, se ci
sono, e vanno lette da lì.

Ogni check richiede la sua evidenza. Senza, resta un'osservazione.

---

## Attesa prima di partire

**Segnale** — `jobs[].queue_s` alto rispetto a `exec_s`.

**Evidenza** — il valore su più job dello stesso tentativo, e `runner_labels` che dicono su quale
pool di runner girano.

**Lettura** — se più job aspettano insieme, il pool di runner è saturo: nessuna modifica al
workflow lo risolve. Il rimedio sta nella capacità del pool (più runner, o job spostati su runner
ospitati), da segnalare a chi gestisce i runner.

**Falsi positivi** — un solo job con coda alta mentre gli altri partono subito non è saturazione: è
un vincolo di `needs`, e la coda misurata parte comunque dalla creazione del job.

---

## Step che domina il cammino critico

**Segnale** — `critical_path.chain` più lo step con `duration_s` maggiore dentro quel job.

**Evidenza** — la percentuale sul totale della run. Un intervento vale solo se lo step è **sul**
cammino critico.

**Falsi positivi** — con `critical_path.method: "slack-approximation"` il grafo `needs` non era
disponibile: la catena è indicativa, va dichiarata tale. Uno step lento in un job parallelo che
finisce molto prima della run non allunga niente.

---

## Cache che non fa hit

**Segnale** — `patterns.cache_miss` ricorrente, soprattutto se la stessa chiave manca su run
consecutive.

**Evidenza** — la chiave dagli `examples` (il testo dopo `Cache not found for input keys:`) e il
confronto con `cache_hit` nella stessa run.

**Lettura** — un miss isolato dopo un cambio di lockfile è normale. Un miss sistematico sulla stessa
chiave significa che la cache non viene mai salvata o che la chiave contiene qualcosa che cambia a
ogni run.

**Falsi positivi** — il primo run dopo un bump di versione del toolchain manca sempre.

---

## Setup pesante ripetuto

**Segnale** — lo stesso step di installazione (`bundle install`, `pub get`, `setup-*`) presente in
più job, ognuno con durata non trascurabile.

**Evidenza** — le durate step per step nei job coinvolti e l'assenza di una cache condivisa fra
quei job.

**Falsi positivi** — job che girano su runner diversi non possono condividere lo stato: la
ripetizione è necessaria, non uno spreco.

---

## Shard sbilanciati

**Segnale** — job con la stessa chiave (`test (shard 1/4)`, `test (shard 2/4)`) e `exec_s` molto
diversi tra loro.

**Evidenza** — il rapporto tra la shard più lenta e la più veloce. La run finisce con la più lenta:
è quella il costo reale.

**Falsi positivi** — una shard `skipped` ha durata quasi nulla e non va confrontata.

---

## Artifact su percorso inesistente

**Segnale** — annotation `No files were found with the provided path: <path>`.

**Evidenza** — lo step di upload nel workflow al `head_sha` e lo step che avrebbe dovuto produrre
quel percorso.

**Lettura** — o l'upload punta al posto sbagliato, o lo step che genera i file non è stato eseguito
perché la run è fallita prima. Distinguere i due casi guardando le `conclusion` degli step
precedenti: nel secondo caso non è un difetto del workflow.

---

## Action a una major non aggiornata

**Segnale** — annotation di runtime deprecato (`patterns.actions_runtime_deprecation`) o versione
vecchia nel workflow al `head_sha`.

**Evidenza** — la major corrente, verificata: `gh api repos/{owner}/{action}/releases/latest`. Mai
per memoria.

**Falsi positivi** — l'avviso di runtime Node può riguardare una action annidata dentro un'altra:
il fix sta nella action che la include, non necessariamente in quella nominata.

---

## Concurrency mancante

**Segnale** — nessun blocco `concurrency` a livello di workflow nel file al `head_sha`.

**Evidenza** — il file stesso. Se la CI arriva da un reusable workflow, il controllo va fatto sul
chiamante: è lì che il gruppo di concorrenza ha effetto.

**Falsi positivi** — sui tag non si cancella nulla di proposito (un deploy in corso non va
interrotto): la condizione che esclude i tag è corretta, non una dimenticanza.

---

## Duplicazione tra repo

**Segnale** — `source.kind: "local"` con `siblings.repos` non vuoto.

**Evidenza** — i nomi degli step condivisi restituiti dal confronto.

**Lettura** — il problema esiste su tutti i repo elencati. Un ticket per repo è rumore: o un solo
ticket che li copre, o — meglio — la proposta di spostare quel workflow nel repo dei template
condivisi, dove la fix vale una volta per tutte.

**Falsi positivi** — il confronto cerca lo stesso **nome di step**: repo che fanno la stessa cosa
chiamandola diversamente non compaiono, e l'assenza dalla lista non prova che siano sani.
