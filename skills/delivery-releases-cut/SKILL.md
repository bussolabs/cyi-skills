---
name: delivery-releases-cut
description: "Cut a release: pick the SemVer level from the commits, write the CHANGELOG entry, push the `vX.Y.Z` tag that makes GitHub Actions deploy, then verify it. Use for «fai il rilascio», «rilascia», «cut a release»."
allowed-tools: Read, Grep, Glob, Bash, Edit
---

# CloseYourIt Release

Un rilascio è un tag `vX.Y.Z` sul branch principale con la sua riga di changelog. La CI fa tutto il resto:
suite, scan, lint, deploy. Qui si decide il numero, si scrive il changelog, si crea il tag e si
verifica che sia arrivato.

## Routing obbligatorio

1. Le convenzioni del progetto (`AGENTS.md` / `CLAUDE.md` più vicino, la sua documentazione), se
   ci sono: comando di rilascio (`make release`, solo un tag, …), CI, ambienti, regole di versione e
   di changelog. Dove esistono prevalgono sui default sotto.
2. Versione: SemVer. Si alza un solo numero e quelli alla sua destra tornano a zero; le pre-release
   hanno un suffisso; ogni tag stabile ha la sua sezione di changelog.
3. CI: i workflow in `.github/workflows/` dicono cosa parte su un tag e quale tag deploya dove.
4. Git: si rilascia dal branch principale `<base>`: quello predefinito di origin
   (`git -C <repo> symbolic-ref --short refs/remotes/origin/HEAD`, senza `origin/`), altrimenti
   `main`. Niente force-push, niente riscrittura di storia già pushata.
5. Voci di changelog, se il progetto non ha una forma sua: titolo in grassetto + 1–2 frasi corte,
   massimo 300 caratteri, niente racconto.
6. Flutter: a ogni rilascio sale anche il build number (`+N` di `pubspec.yaml`); il primo rilascio è
   `0.0.1`; il tag si crea solo con la CI di `<base>` già verde.

**Fatto quando:** il comando di rilascio del progetto è noto e le regole sopra sono lette.

## Preflight

1. `git -C <repo> fetch origin` e confronto con `origin/<base>`: si rilascia solo da un clone allineato.
2. Working tree pulito. Modifiche non committate di un'altra sessione → fermarsi e dirlo.
3. Ultimo tag: `git describe --tags --abbrev=0`. Commit da rilasciare: `git log <tag>..origin/<base>
   --oneline`. Lista vuota → si dice che è tutto rilasciato e ci si ferma.
4. Contare **dal tag**, non da `origin/<base>`, e guardare di chi sono i commit: altre sessioni
   possono aver lasciato lavoro non finito.
5. CI dell'ultimo commit su `<base>`: `gh run list --branch <base> --limit 1`. Si tagga solo su verde:
   da rossa, `gh run rerun` se era un flake, altrimenti si passa a `cyi:delivery-ci-analyze`.
6. `cyi releases list -p <PROJECT>`: l'ultimo rilascio tracciato deve coincidere con l'ultimo tag;
   se non coincide, la CI di quel tag non ha finito o è fallita: prima quello. Lista vuota → il
   progetto non registra i rilasci dalla CI: è una nota nel report, non un blocco.

**Fatto quando:** i sei controlli sopra passano, o il giro si è fermato dicendo quale fallisce.

## Decidere il livello

Dai commit fra il tag e `<base>`, secondo SemVer (o le regole di versione del progetto):

- breaking (API rotta, contratto o CLI cambiato, feature rimossa) → MAJOR;
- feature compatibile → MINOR;
- solo correzioni → PATCH;
- più tipi nello stesso tag → vince il più alto;
- sotto `1.0.0` le feature vanno in MINOR e i breaking sono ammessi in MINOR.

Il numero proposto va detto all'utente con la riga di motivazione, salvo richiesta esplicita di
rilascio autonomo («fai il rilascio»): in quel caso si procede senza conferme intermedie e ci si
ferma solo per impedimenti reali (CI rossa, working tree sporco, segreti mancanti).

**Fatto quando:** c'è un numero `vX.Y.Z` con la sua riga di motivazione.

## Changelog

Le voci vanno sotto `## [Unreleased]` di `CHANGELOG.md` (Keep a Changelog) e si committano
prima del tag. La sezione `## [X.Y.Z] - <data>` la crea lo script al rilascio, spostandoci le
voci; se `[Unreleased]` manca o è vuota, lo script rifiuta. Una voce per cambiamento visibile
all'utente, nella forma del punto 5 del routing; i commit di manutenzione interna restano fuori.

**Fatto quando:** `[Unreleased]` ha, committata, una voce per ogni cambiamento visibile, ognuna
nella forma del progetto (di default entro 300 caratteri).

## Tag

Lo script è `scripts/release.sh` della skill `cyi:tickets-autopilot`, nella cartella delle skill
installate dell'agente corrente (`<SKILLS_DIR>` sotto):

```bash
bash <SKILLS_DIR>/tickets-autopilot/scripts/release.sh <REPO_ABS> vX.Y.Z --check   # all checks, no writes
bash <SKILLS_DIR>/tickets-autopilot/scripts/release.sh <REPO_ABS> vX.Y.Z           # changelog, commit, push branch + tag
```

Lo script fa la meccanica; il livello lo decide questa skill. Rilascia da `AUTOPILOT_BASE_BRANCH`
se impostata, altrimenti da `<base>`. Committa solo `CHANGELOG.md` e i file di versione che
conosce; per gli altri (`Cargo.toml`, `pyproject.toml`, …) stampa `ATTENZIONE`: si alzano a mano
prima. Supporta solo Keep a Changelog: con un changelog di altra forma, o senza, si fanno a mano
gli stessi controlli e lo stesso commit, poi `git tag -a vX.Y.Z -m vX.Y.Z` e il push; se un
controllo non è verificabile, ci si ferma e lo si dice. Pre-release per staging: suffisso
`-beta` / `-rc1` sul numero calcolato; solo il tag stabile deploya in produzione. Un tag pushato è
definitivo, mai riusato o spostato: se è sbagliato, si crea il successivo corretto.

Flutter: il comando è quello del progetto (`make release`). Nello stesso commit della versione alza
il `+N` di `pubspec.yaml`: quello del tag precedente + 1, oppure il valore attuale se è già più alto.
Il gate del tag lo verifica e vuole la CI di `<base>` già verde.

**Fatto quando:** `--check` passa e il push del tag `vX.Y.Z` è riuscito.

## Verifica

1. `gh run list --limit 3` e `gh run watch <id>` finché il deploy è concluso.
2. `cyi releases list -p <PROJECT>`: il nuovo tag compare, con il commit giusto (lista vuota →
   il progetto non registra i rilasci: lo si scrive nel report).
3. Se il progetto espone la versione in esercizio (per esempio `curl -s https://<host>/version`):
   deve dire il nuovo tag. Se non la espone, lo si scrive nel report.
4. Errori nuovi nei minuti successivi: `cyi errors list`. Ogni gruppo nuovo dopo il
   deploy è un rilievo da riportare.
5. Pacchetti (npm, RubyGems): la prova è il documento della singola versione,
   `curl -o /dev/null -w '%{http_code}' https://registry.npmjs.org/<pkg>/<ver>` o
   `https://rubygems.org/api/v1/gems/<gem>.json`. `npm view`, `dist-tags` e `/api/v1/versions`
   passano da cache e ritardano anche venti minuti. Un publish rosso può aver pubblicato: con
   `E403 … previously published` si passa al numero successivo, e la versione bruciata resta nel
   CHANGELOG sotto il suo numero.

**Fatto quando:** ogni punto pertinente sopra ha un esito osservato, errori nuovi compresi.

## Contratto di output

Tag creato, livello e motivo in una riga, voce di changelog, run CI con esito, versione osservata,
esito di `cyi releases`, errori nuovi dopo il deploy o «nessuno», e cosa è stato saltato e perché.

## Le uniche mutazioni: commit di rilascio e tag

Deploy, redeploy e rollback passano solo dalla CI del progetto, niente dalla macchina locale: mai
`--force`. Da qui si pushano solo il commit di rilascio su `<base>` e il tag. Se `<base>` è protetto
il push del branch fallisce: lo script toglie il tag locale, e il commit di rilascio passa dal
flusso del progetto (PR) prima del tag. Il rollback è un tag nuovo o un intervento chiesto all'utente.
