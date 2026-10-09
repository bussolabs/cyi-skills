# cyi:tickets-autopilot — Gotcha (guadagnati sul campo)

Errori reali incontrati costruendo/eseguendo questo workflow. Leggi PRIMA di lanciare, ti risparmiano ore.

**Ogni voce che dipende da una versione porta la versione della CLI con cui e' stata verificata.**
Un gotcha e' append-only e nessuno lo pota: senza la versione, un avvertimento vero ieri resta
scritto come se fosse vero oggi — ed e' gia' successo con `cyi tickets lease`. Se una voce non ha
versione, vale per il comportamento del workflow, non per una versione di uno strumento.

## Lancio dei processi background

- **`run_in_background` gira in ZSH, non bash.** Due conseguenze:
  - **zsh NON fa word-splitting** delle variabili non quotate. `bash driver KEY $CODES` passa TUTTI i
    codici come UN argomento → branch name invalido → tutto salta. Fix: `bash -c 'exec bash "$1" "$2"
    KEY $(cat "$3")' _ driver.sh repo codes.txt` (il `$(cat)` in bash splitta), oppure passa i codici
    literal inline (`ABC-1 ABC-2` — token gia' separati).
  - Un glob `*` che non matcha ABORTISCE il comando (nomatch). Guarda gli `rm foo.*` in cleanup.
- **NON fare doppio-background.** `nohup cmd &` DENTRO `run_in_background` fa tracciare all'harness il
  launcher, non il processo vero (che parte detached e non ti notifica). Lancia il driver/suite come
  comando `run_in_background` DIRETTO (nessun `&` interno).
- **`sleep` foreground e' bloccato** in questo harness → i watcher usano loop `sleep 20` in background.

## Fan-out & merge

- **La sessione headless non fa streaming** (`claude -p` stampa solo l'output finale): il session log
  resta vuoto fino a fine sessione — NORMALE. Segnali di progresso: il ticket passa a In Progress su
  cyi, i commit compaiono sul branch, i file del worktree cambiano mtime.
- **Leak worktree→main.** A volte le modifiche della sessione compaiono anche nel main working tree
  (uncommitted). Se non gestito, il `git merge` fallisce con `local changes would be overwritten` →
  il ticket salta → i successivi mergiano modificando gli stessi file hub → cascata di conflitti veri.
  Fix: **stash-guard pre-merge** nel driver (`git stash push -u` se main sporco escl `.claude/`). Con
  0 sessioni foreign attive gli artefatti stashati sono ridondanti (il lavoro vero e' sul branch).
- **Con un'altra sessione attiva sul repo lo stash-guard le porta via il lavoro.** I suoi file non
  committati finiscono in `stash@{0}` (`driver-guard-<KEY>-<CODE>`); se il pop va in conflitto
  (tipico: tutti e due aggiungono sotto `[Unreleased]`) il driver logga `STASH-ORPHANED` e il lavoro
  resta nello stash, sparito dal working tree senza errori. Prima del driver `git status --short`:
  con modifiche altrui non lanciare la coda su quel repo, o un ticket alla volta ripristinando subito.
  Ripristino: `git stash pop` → CHANGELOG con entrambe le voci → `git add CHANGELOG.md` → `git reset -q`
  → `git stash drop stash@{0}`.
- **Conflitti residui → re-run**, non merge manuale: reset del ticket a Open + ri-driver. Ripartendo
  dal main aggiornato il fix si costruisce sopra i fratelli gia' mergiati → merge pulito. Il merge a
  mano su file hub (README/CHANGELOG/config/i18n) e' rischioso.
- **Ogni ticket branca dal main AGGIORNATO** (serial): questo evita la maggior parte dei conflitti
  semantici perche' il ticket N+1 vede il fix di N.
- **Il merge lo fa il DRIVER dopo che la sessione e' uscita, MAI la sessione** (che ha il divieto
  esplicito). Un eventuale hook di review a fine sessione vede il diff SOLO se la sessione si ferma
  su un branch non mergiato.
- **Timing in-flight**: controllando lo stato puoi cogliere l'istante di transizione (0 commit, 0
  sessioni) e credere a un hang. Ricontrolla il session log (mostra "In Review" + commit) prima di
  concludere che e' bloccato.

## Limite di sessione Anthropic

- 30+ sessioni lo toccano. Sintomo nel session log: `You've hit your session limit · resets HH:MM`,
  `You've hit your weekly limit · resets Aug 19 at 10pm`, oppure `Claude usage limit reached ... reset
  at 3am`, con `rc=1` in ~9s. Se la quota e' incerta, lancia prima il driver su **un** codice: un
  limite costa un ticket invece della coda.
- **Mac a batteria = worker morti.** `API Error: Your computer went to sleep mid-response`, rc=1 in
  pochi minuti, zero commit → `TICKET-NOCHANGE`. `caffeinate -dimsu` non basta: prima di una coda lunga
  `pmset -g batt` deve dire `AC Power`. Il ticket va solo rimesso in coda; al primo `NOCHANGE` sospetto
  leggi `<WORKDIR>/logs/<KEY>/<CODE>.session.log` prima di ogni altra ipotesi.
- **Continuare la coda dopo il limite e' una perdita, non una resilienza.** Per ogni ticket rimasto
  il driver prenderebbe e rilascerebbe il lease (tombstone), creerebbe ed eliminerebbe un worktree
  completo, porterebbe lo stato a In Progress e di nuovo a Open: minuti persi, zero righe di codice,
  e una coda che sulla board sembra gia' passata.
- Ora `session_limit_reset` (lib.sh) riconosce il segnale della CLI — uscita non-zero e messaggio di
  limite in testa a una delle ultime righe — e il driver scrive
  `DRIVER-HALTED reason=session-limit resets=... restanti=N` e **esce dal ciclo**. I rimasti non
  vengono nemmeno guardati. Il ticket interrotto torna Open e **non** spende un tentativo sterile:
  non e' colpa sua.
- **Mai dal testo del modello.** Un ticket sui limiti d'uso fa scrivere al worker proprio quelle
  parole in una risposta riuscita (rc 0): leggerle come limite fermava tutta la coda per sempre.
- Un driver fermato dal credito NON scrive `DRIVER-END`: la coda e' sospesa, non finita. Chi orchestra
  deve poter distinguere i due casi senza indovinare.

## Ticket che non producono mai niente

- Un ticket che esce senza commit torna Open, quindi al giro dopo viene riprovato. Se il motivo non e'
  transitorio, lo si riprova per sempre: una sessione bruciata a ogni passata. Oltre
  `AUTOPILOT_STERILE_MAX` (2) il driver lo salta **prima** del lease e logga `TICKET-STERILE`.
- **Il conteggio sta nei commenti del ticket, non nei log.** La prima versione lo teneva nei driver
  log sotto `/tmp`: funzionava, ma un ticket messo da parte non si sbloccava piu'. Per rimetterlo in
  coda avresti dovuto cancellare file a mano, e nessuno poteva vedere perche' quel ticket non veniva
  mai lavorato. Ora vale la stessa regola delle domande al cliente: un marcatore
  `<!-- cyi:tickets-autopilot:sterile:v1 attempt=N -->` e **una risposta di una persona lo rimette in
  coda con i tentativi azzerati**.
- I tentativi si contano **dopo l'ultimo commento umano**: ogni intervento ridà al ticket i suoi due
  giri, senza contatori da azzerare e senza comandi da ricordare.
- **Zero commit non vuol dire fallimento.** Se a fine sessione il ticket e' In Review, Resolved o
  Closed (verifica senza modifiche: CVE gia' chiuso, lavoro gia' su main) il driver logga
  `TICKET-VERIFIED` e non scrive il commento sterile.
- Un tentativo segnato a torto (limite non riconosciuto, Mac addormentato) si azzera con un commento
  **senza marcatore** autopilot: i tentativi si contano dopo l'ultimo commento umano.
- **Ogni commento dell'autopilot deve portare il suo marcatore**, compreso quello che il worker lascia
  quando non riesce a rendere verdi i test (`blocked:v1`). Senza, quel commento sembra una risposta
  umana e il ticket riparte da solo: gira a vuoto e nessuno se ne accorge.
- **Il TSV di `clarification-state.js` non si legge con `IFS=$'\t' read`.** Il tab e' spaziatura, e
  bash fonde le sequenze di spaziatura in un separatore solo: con `question_id` vuoto i campi
  slittano e il conteggio dei tentativi finisce in un'altra variabile — il ticket non arriva mai alla
  soglia. Si usa `tsv_field` (che passa da `cut`), come fa il driver.

## Test / lint (il gate che ha morso js/dart)

- Le sessioni eseguivano i test ma NON `prettier`/`dart format`/`rubocop` → la CI js/dart falliva sul
  **FORMATO** (non sui test). Lo step 5b del prompt lo previene. rails/rubocop era gia' pulito.
- Prompt **commit-early**: committa appena i test dell'AREA sono verdi, MAI l'intera suite come gate
  pre-commit (troppo lenta su rails 700+ file spec → la sessione esce prima di committare = lavoro
  perso). La suite completa la fa l'orchestratore/CI.

## Heartbeat

- **I conteggi cumulativi hanno ucciso il battito.** La prima versione decideva se svegliarsi con
  `grep -c TICKET-NOCHANGE` su TUTTO il log: dal primo fallimento in poi il conteggio restava > 0,
  quindi ogni heartbeat ri-armato usciva a `i=0`. Su una run vera con 58 NOCHANGE l'aggiornamento
  arrivava di continuo, sempre uguale, esattamente quando serviva leggerlo con calma. Ora si guardano
  **solo le righe nuove** (offset in `<LOG>.beat`).
- **Lo stato non si ripassa a mano.** `TOTAL_BASE` e `MERGED_AT_LAST` erano argomenti: bastava
  sbagliarli o leggere il log di una run precedente per un falso REL-READY. Ora stanno nel file di
  stato accanto al log, e dopo un rilascio si chiama `heartbeat.sh --mark-release <LOG>`.
- **`pgrep -f ticket-driver.sh` e' globale**: con piu' repository in parallelo diceva solo "qualcuno
  e' attivo". Il driver scrive `DRIVER-START pid=$$` e l'heartbeat fa `kill -0` su quel pid.
- **Un aggiornamento e' inutile se non dice da quanto.** Il ticket in corso e' l'ultimo
  `TICKET-START` **senza** `TICKET-DONE` successivo; i minuti trascorsi si confrontano con la mediana
  che `timings.js` misura sulle run passate.
- **Un solo watcher per tutta la run.** Prima ne serviva uno per log e l'aggregazione multi-progetto
  se la scriveva a mano l'orchestratore.
- Resta valido: **resetta il driver log (`: > log`) PRIMA dell'enumerate** al re-lancio. E prima di
  rilasciare verifica sempre `git log <ultimo-tag>..<base>` — ora lo fa `release.sh`, che rifiuta se
  non c'e' nessun commit nuovo.

## Rilascio

- **Il rilascio e' `scripts/release.sh <REPO> <vX.Y.Z> [--check]`**, non una sequenza a memoria. Il
  livello semver lo scegli tu leggendo `git log <ultimo-tag>..<base>`; lo script fa il resto e si
  rifiuta nei casi che sono costati tempo: niente di nuovo dopo l'ultimo tag, tag gia' esistente
  (locale o su origin), `[Unreleased]` vuoto o marcato "Da fare", repository sporco.
- **Push su repository privati di un'organizzazione**: l'account gh attivo puo' dare 404. `git_push_repo` usa il
  remote e il credential helper configurati; MAI `gh auth switch` (cambia account per tutti).
- **Reconcile origin prima del tag**: un push concorrente (Dependabot) su origin/<base> rompe il push
  non-fast-forward. `origin_reconcile` fetcha+mergia il bump triviale; il tag deploya comunque i fix
  (il bump entra nel rilascio successivo). `release.sh` lo chiama da solo.
- **Rilascio leggero**: rubocop sui soli file cambiati dall'ultimo tag + CHANGELOG + tag → la **CI fa
  da gate** (full suite + scan + lint) PRIMA di deployare. Se la CI fallisce, niente deploy (safe):
  fixi + tag successivo. Non serve rieseguire la full suite in locale ad ogni rilascio (~30 min).
- **Bump versione**: `release.sh` aggiorna manifest E costanti hardcoded (`package.json`,
  `.claude-plugin/plugin.json`, `pubspec.yaml` con il build number `+N` alzato di uno, js
  `src/version.ts`, dart `lib/src/version.dart`, ruby `lib/**/version.rb`, python
  `src/*/_version.py`). rails: nessun file versione (la versione E' il git tag via
  `APP_GIT_TAG`→`/version`). Un file versione di forma nuova va aggiunto allo script, non bumpato a mano.
- **Tag fallito: mai spostarlo, versione successiva.** Anche se non ha pubblicato: un gate di rilascio
  nella CI puo' rifiutare un tag ricreato su un altro commit.
- **Il tag parte un secondo dopo `main`.** `release.sh` pusha branch e tag di fila: un gate del tag che
  pretende la CI di main gia' verde sullo stesso commit (tipico dei rilasci sugli store) legge
  `none` e salta le build. Il tag resta valido: `gh run rerun <run-id>` quando la CI di main e' verde.
- **Retry dopo un rilascio rosso**: rilanciare `release.sh` con lo stesso numero rifiuta (`[Unreleased]`
  gia' vuoto, commit "Release vX" gia' pushato). Si corregge, si aspetta la CI verde su main, poi
  `git tag -a vX -m vX && git push origin vX` a mano e `heartbeat.sh --mark-release <LOG>`.
- **dart pub.dev publish** usa il reusable ufficiale `dart-lang/setup-dart` → forzato su runner
  GitHub-hosted + OIDC. Puo' fallire con `repository not found` al checkout quando l'organizzazione
  ha esaurito il budget di GitHub Actions: e' un'azione dell'utente, non un difetto del rilascio.

## Non rilasciare / tenere fuori

- Se un repo ha lavoro CONCORRENTE marcato "non pronto" nel CHANGELOG (`### Da fare ... poi publish`),
  NON rilasciarlo: spediresti lavoro altrui incompleto. Rilascia solo i repo con `[Unreleased]`
  completo.

## Ticket sempre In Review, mai auto-approve

- Le sessioni portano i ticket a **In Review** (gate umano di approvazione), MAI `cyi tickets approve`
  (che li chiuderebbe saltando la review). L'orchestratore non chiude i ticket.

## Chiarimenti ai clienti

- Non riconoscere una risposta dal solo nome autore: operatore e autopilot possono usare lo stesso account.
  La fonte di verita sono ordine dei commenti e marcatori HTML `cyi:tickets-autopilot:*`.
- Un ticket `waiting` senza risposta va saltato prima di creare il worktree. Una risposta e un commento
  successivo privo di marcatori autopilot; al passaggio seguente il ticket torna lavorabile.
- `TICKET-WAITING` e `TICKET-ESCALATED` non sono `NOCHANGE`: non indicano limite sessione o errore e
  non devono fermare le code degli altri ticket.

## Presa in carico (lease)

- **`cyi tickets lease` c'e' dalla CLI 0.19.0** (`claim`, `renew`, `release`).
  Fino alla 0.15.0 non esisteva: le rotte c'erano ma su `/api/v1` per gli **agent host** (token
  `cyi_ah_`), non su `/cli/v1`. Con una CLI vecchia `lease_claim` esce non-zero con un output che non
  contiene `R409-LEASE-001` → ritorna 1 → il driver logga `TICKET-CLAIM-ERROR` e **salta ogni
  ticket**: la run gira a vuoto. Il preflight (`cyi tickets lease --help`) resta obbligatorio: e' un
  controllo sulla macchina che esegue, non sulla versione che qualcuno ricorda.
- **`TICKET-HELD` non e' un errore.** Il ticket e' gia' tenuto da un altro lavoratore (un altro
  autopilot, un agent host o una persona): il driver passa al successivo, come per `TICKET-WAITING`.
  Non e' `NOCHANGE` e non indica limite di sessione.
- **Il `run_id` DEVE cambiare a ogni tentativo** (`lease_run_id` ci mette il timestamp). Al release il
  server scrive un tombstone su `(ticket, titolare, run_id)`: con un run_id stabile il secondo giro
  sullo stesso ticket verrebbe respinto per sempre con `R409-LEASE-002`, e quel ticket diventerebbe
  non lavorabile a vita. E' il tipo di guasto che si nota settimane dopo.
- **TTL corto + rinnovo, mai un TTL lungo.** `AUTOPILOT_LEASE_TTL` (1h) con rinnovo ogni 20 minuti: se
  il Mac muore il ticket torna libero in un'ora. Con un TTL di 8 ore resterebbe bloccato 8 ore.
- **Il rinnovatore orfano e' il rischio peggiore**: un driver ucciso senza fermarlo lascerebbe un
  processo che tiene vivo il lease *per sempre* — il TTL corto non salva, perche' qualcuno continua a
  rinnovarlo. Per questo il driver ha un `trap ... EXIT INT TERM` che lo uccide e rilascia il lease del
  ticket in corso. Se tocchi il ciclo dei ticket, non rompere quel trap.
- **Il worker non tocca mai il lease** (divieto esteso nel prompt): un `release` fatto da lui libera il
  ticket mentre ci sta ancora lavorando.
- **Ticket `agent_eligibility: pending`**: il censimento li mette in «da-decidere» e la coda sembra
  vuota. Il via libera dell'utente si registra con `cyi tickets eligibility <CODE> -p <KEY> --allow
  --reason "..."`. Subito dopo un agente lato server prende il lease per
  qualche minuto senza lavorarlo: il driver logga `TICKET-HELD`. Rilancia quei ticket a fine coda.

## Censimento della coda (`census.js`)

- **Il rifiuto di review non e' riconoscibile in modo strutturato.** Il server posta il motivo del
  rifiuto come **commento normale**, senza
  prefissi ne' `kind` dedicato: il dato strutturato vive nell'evento `review_rejected`, e `/cli/v1`
  non espone la cronologia. La categoria `rientrato-da-review` e' quindi un'**inferenza** (reviewer
  valorizzato + status tornato a open/in_progress + ultimo commento umano senza marcatori autopilot):
  vale come segnalazione, non come verita', e va presentata cosi' all'utente. La stessa firma la
  lascia un worker che finisce il lavoro senza portare il ticket In Review: prima di rilavorarlo,
  `git fetch` e cerca il codice ticket in `git log origin/main`. Se c'e', il lavoro e' riallineare
  lo stato (commento + In Review), non riscrivere.
- **Un `Resolved` dell'automazione non e' una prova.** Il pianificatore lato server puo' chiudere un
  ticket scrivendo che il lavoro era gia' nel codice quando non e' vero. Un Resolved con un solo
  commento di un agente lato server e nessun commit associato: `grep` nel codice prima di escluderlo; se il
  lavoro manca, riaprilo (`cyi tickets status`) e scrivilo nell'analisi.
- **`tickets show --json` include gia' i commenti**: una chiamata per ticket, non `list` + `comments`.
- **Gli status hanno un `code` stabile** (`tickets statuses --json`: open/in_progress/in_review/
  resolved/closed) mentre `tickets list` restituisce la **label**. Filtra mappando label→code: le
  label sono per-organizzazione e rinominabili — e' la stessa trappola dei reset di stato del driver.
- **Chiarimenti lato server** (verificato con la CLI 0.29.3): `census.js` e
  `clarification-state.js` leggono solo i commenti, quindi le domande di `cyi tickets questions list`
  e lo stato di `cyi tickets clarifications` restano fuori dalla loro vista.
- **Prerequisiti: il server li segnala ma non li filtra** (verificato con la CLI 0.30.0).
  `tickets list --json` e `tickets show --json` portano `blocked`/`workable` (`blocked` = almeno un
  prerequisito non in uno stato di categoria *done*), ma restituiscono comunque i ticket bloccati.
  Il censimento li mette in `in-attesa-di-prerequisiti` e
  chiama `tickets dependencies list <CODE> -p <KEY> --json` (array nudo, senza `data`) solo per
  loro, tenendo i bloccanti con `done: false`. *Done* = categoria `done` = Resolved e Closed;
  `tickets statuses --json` non espone la categoria, `dependencies list` si' (`status.category`).
  **In Review non e' done**: un bloccante che l'autopilot porta In Review non sblocca i dipendenti
  finche' una persona non lo risolve. Un bloccante in un progetto che l'account non vede resta
  elencato con `hidden: true` e codice nullo. Se un bloccato arriva comunque al worker, il server
  rifiuta il passaggio a In Progress con `R422-TICKET-014` (il prompt sa gia' come trattarlo).
- **Un ticket senza DoD o senza scenari finisce in `incompleto` solo se non e' gia' bloccato, in
  review o epic**: la categoria e' una sola per ticket. I `flags` (`senza_dod`, `senza_scenari`,
  `rientrato_da_review`) restano valorizzati comunque — leggi quelli per i conteggi, non le categorie.

## Stati che mentivano (chiusi con la presa in carico)

- **`NOCHANGE` diceva "resta Open" ma non era vero**: se il worker era gia' arrivato allo step 2, il
  ticket era `In Progress` con nessuno che ci lavorava, e sulla board sembrava preso. Ora il driver lo
  riporta a `Open`.
- **`CONFLICT` si autobloccava**: il worker aveva gia' messo `In Review` (step 9), il merge falliva, e
  al giro dopo il worker si fermava da solo perche' "gia' In Review" — il ticket restava fermo finche'
  non lo resettava un umano. Ora il driver lo riporta a `In Progress`.
- Entrambi i reset passano da `reset_status_if`, che confronta la **label** dello stato: le label sono
  per-organizzazione e rinominabili, quindi se qualcuno rinomina "In Progress" il reset smette di
  scattare in silenzio (logga `TICKET-STATUS-RESET-SKIPPED` solo se manca il codice stato, non se la
  label non combacia). Le `AUTOPILOT_ST_*` vanno esportate prima di lanciare il driver.
- Dopo due cicli non fare una terza domanda: marca `escalated` e chiedi intervento umano.
- **`TICKET-DONE` non vuol dire In Review.** Il worker non puo' spostare lo stato quando una
  lavorazione automatica lato server lo tiene (`R409-TICKET-020`, vale 24 ore dall'ultimo segno di
  vita, `lease release` non lo scioglie) e il driver non lo porta mai a In Review: a fine coda
  controlla lo stato reale dei ticket mergiati. Sblocco: pagina del ticket → tab **Automazione** →
  «Chiudi la lavorazione» (si butta il piano generato), poi `cyi tickets status <CODE> -p <KEY>
  --status in_review` passa al primo colpo. «Tieni per una persona» non sblocca.
