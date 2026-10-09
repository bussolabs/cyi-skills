# cyi:tickets-autopilot — Rilascio

Da leggere solo quando l'utente ha autorizzato esplicitamente un rilascio, o quando l'heartbeat
segnala che il lotto di rilascio è pieno. Le trappole vissute stanno in `gotchas.md` §Rilascio.

- `scripts/release.sh <REPO_ABS> <vX.Y.Z> --check` prima, poi senza `--check`.
- Il livello semver lo si sceglie leggendo `git log <ultimo-tag>..<base>` contro le regole di
  versione del progetto (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`). In mancanza vale SemVer:
  cambio incompatibile → major, funzione nuova → minor, solo correzioni → patch; più tipi nello
  stesso tag → vince il più alto; sotto `1.0.0` le feature vanno in MINOR e i breaking sono
  ammessi in MINOR.
- Branch: quello di `AUTOPILOT_BASE_BRANCH`; se non è impostata, il branch predefinito di origin
  (`origin/HEAD`), altrimenti `main`.
- Lo script supporta solo Keep a Changelog: le voci stanno sotto `## [Unreleased]`, già
  committate; la sezione `## [X.Y.Z] - <data>` la crea lo script.
- Lo script rifiuta una versione che non ha niente di nuovo dietro, un tag già esistente, un
  CHANGELOG vuoto o marcato come non pronto, e un merge con origin che va in conflitto (lo annulla).
  `--check` non scrive niente, nemmeno il merge: dice solo se origin è avanti.
- Committa solo `CHANGELOG.md` e i file di versione che conosce, e li elenca. Per un file di
  versione che non conosce (`Cargo.toml`, `pyproject.toml`, …) stampa `ATTENZIONE`: va alzato a mano.
- Pusha il branch, poi il tag. Branch protetto → il push fallisce, il tag locale viene tolto e il
  commit di rilascio passa dal flusso del progetto.
- Il tag fa partire GitHub Actions, che è il gate vero.
- Dopo un rilascio, lanciare `scripts/heartbeat.sh --mark-release <LOG>` così il conteggio del lotto
  riparte.
