---
name: setup-init
description: "One-time setup of a repository for the CloseYourIt skills: check the cyi login, find the project key, record branch, changelog, version files, release and test command in AGENTS.md or CLAUDE.md, report the machine variables."
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Bash, Edit, Write
---

# CloseYourIt Init — preparare il repository

Una volta per repository e per macchina: dopo, le altre skill CloseYourIt trovano project key e
fatti del progetto senza indovinarli. Rilanciarla è sicuro: riscrive solo la sua sezione.

## Invarianti

1. Il token resta fuori dal transcript: niente `cyi whoami` nudo, niente file di configurazione
   della CLI letti, nessun valore di variabile stampato (unica eccezione: l'URL dell'istanza).
2. Si scrive un solo file (`AGENTS.md` o `CLAUDE.md`), solo la sezione `## CloseYourIt`, solo dopo
   il sì dell'utente. Niente commit se l'utente non lo chiede.
3. Ogni fatto viene dal repository o dal server. Un fatto che non si trova si chiede o si scrive
   `none`: mai inventato.

## 1. CLI e istanza

```bash
cyi --version
cyi whoami >/dev/null && echo "logged in" || echo "not logged in"
```

- `cyi` manca: dire all'utente di installare la CLI CloseYourIt e fermarsi.
- Non autenticato: dire all'utente di lanciare `cyi login` (istanza self-hosted:
  `cyi login --api-url https://<il-tuo-host>`) e fermarsi.
- Autenticato: `cyi whoami | sed '/^Token:/d'` dà account e organizzazione senza il prefisso del token.
- Istanza: `whoami` non mostra l'URL. Vale `printenv CLOSEYOURIT_API_URL` se impostata (è un
  indirizzo, non un segreto); altrimenti quella del login, `https://app.closeyour.it` di default.

**Fatto quando:** versione della CLI, stato del login e istanza in uso sono nel report, senza token.

## 2. Progetto

Se il file di istruzioni ha già `Project key:` nella sezione `## CloseYourIt`, partire da quella e
confermarla. Altrimenti confrontare il remoto con la mappatura del server:

```bash
repo=$(git remote get-url origin | sed -E 's#^(git@[^:]+:|[a-z+]+://[^/]+/)##; s#\.git$##')
cyi projects github-map --connected-only --json \
  | jq -r --arg repo "$repo" '.data[]
      | select((.repository.full_name // "" | ascii_downcase) == ($repo | ascii_downcase))
      | "\(.project_key)\t\(.project_name)\t\(.repository.default_branch)"'
```

Un solo candidato: è la key. Zero o più (repo non collegato, remoto diverso, monorepo): mostrare
`cyi projects list` e chiedere all'utente quale. Mai scegliere al posto suo.

**Fatto quando:** `cyi projects show <KEY>` risponde per l'unica key trovata o indicata dall'utente.

## 3. Fatti del progetto

Rilevarli dal repository (sola lettura), poi mostrarli all'utente in una tabella da confermare:

| Riga | Come si trova |
|---|---|
| `Default branch` | `git symbolic-ref --short refs/remotes/origin/HEAD` (senza `origin/`); se manca, il `default_branch` della mappatura |
| `Changelog` | `CHANGELOG.md` con `## [Unreleased]` → `keep-a-changelog`; altro formato → `custom (<file>)`; nessun file → `none` |
| `Version files` | quelli presenti tra `package.json`, `Cargo.toml`, `pyproject.toml`, `pubspec.yaml`, `*.gemspec`, `version.rb`, `VERSION`, `build.gradle*`, `*.csproj`; nessuno → `none` |
| `Release` | un workflow in `.github/workflows/` che parte su `push: tags` → `tag vX.Y.Z triggers <file>`; nessuno → `none` |
| `Test command` | quello che il README o il file di istruzioni già indicano; altrimenti dallo stack (`npm test`, `bundle exec rspec`, `cargo test`, `pytest`, `flutter test`, `go test ./...`) |
| `Ticket language` | `$CLOSEYOURIT_LANG` se impostata; altrimenti chiedere (`it`, `en`, …) |
| `Staging channel` (facoltativa, non fa parte delle sette) | `beta` solo se l'utente la aggiunge perché un tag di prerelease apre davvero un canale beta; la legge `cyi:tickets-release-staging`, assente = nessun canale |

File di versione: solo quelli tracciati (`git ls-files`), tutti, separati da virgola.

**Fatto quando:** ogni riga della tabella ha un valore (anche `none`) e l'utente l'ha confermata o
corretta.

## 4. Scrivere la sezione

Il file: quello che c'è tra `AGENTS.md` e `CLAUDE.md`; se ci sono entrambi, quello che contiene
davvero le istruzioni del progetto (l'altro di solito è un rimando); se non c'è nessuno dei due, un
`AGENTS.md` nuovo con la sola sezione.

La sezione ha esattamente questa forma (le altre skill leggono le righe per nome, a inizio riga):

```markdown
## CloseYourIt

Project key: ABC
Default branch: main
Changelog: keep-a-changelog
Version files: package.json, lib/abc/version.rb
Release: tag vX.Y.Z triggers .github/workflows/release.yml
Test command: npm test
Ticket language: it
```

Idempotente: se `## CloseYourIt` esiste già, si sostituisce dal suo titolo fino al titolo `## `
successivo (o alla fine del file); altrimenti si aggiunge in fondo, dopo una riga vuota. Il resto del
file non si tocca, nemmeno la formattazione. Mostrare all'utente il diff (vecchia sezione contro
nuova, o la sezione aggiunta) e scrivere solo dopo il suo sì; poi `git diff --stat` conferma che è
cambiato soltanto quel file.

**Fatto quando:** il file contiene una sola sezione `## CloseYourIt` con le sette righe, e
`git diff` tocca solo quella sezione; oppure l'utente ha detto di no e il file è invariato.

## 5. Variabili della macchina

```bash
for v in CLOSEYOURIT_REPOS_ROOT CLOSEYOURIT_KB_ROOT CLOSEYOURIT_LANG CLOSEYOURIT_SECRETS_SYNC AUTOPILOT_NOTIFY_CMD; do
  [ -n "$(printenv "$v")" ] && echo "$v: set" || echo "$v: empty"
done
```

| Variabile | A cosa serve | Se è vuota |
|---|---|---|
| `CLOSEYOURIT_REPOS_ROOT` | cartella che contiene i tuoi repository | le skill che scorrono più repository chiedono la cartella |
| `CLOSEYOURIT_KB_ROOT` | la tua knowledge base locale, se ne hai una | le convenzioni si cercano solo nel repository e sul server |
| `CLOSEYOURIT_LANG` | lingua di risposte, report e ticket | la lingua della conversazione (o del ticket) |
| `CLOSEYOURIT_SECRETS_SYNC` | `ask` o `auto` per `cyi secrets sync` | `ask`: chiede conferma ogni volta |
| `AUTOPILOT_NOTIFY_CMD` | comando che riceve gli avvisi dell'autopilot | nessuna notifica |

Come impostarle (mostrarlo, non farlo):

- Claude Code: chiave `env` in `settings.json` (utente, o `.claude/settings.json` del progetto),
  per esempio `"env": { "CLOSEYOURIT_LANG": "it" }`.
- Codex: in `config.toml`, `[shell_environment_policy]` con `set = { CLOSEYOURIT_LANG = "it" }`.

Le impostazioni dell'agente si toccano solo su richiesta esplicita. Valgono dalla sessione dopo.

**Fatto quando:** il report elenca le cinque variabili con `set`/`empty`, senza nessun valore.

## 6. Chiusura

Report breve: istanza e organizzazione (mai il token); project key; file scritto (o «nessuna
modifica») con le righe della sezione; variabili vuote che conviene impostare, e perché; prossimo
passo: `/cyi:setup-map` per scegliere la skill giusta.

**Fatto quando:** il report ha tutte e cinque le voci.
