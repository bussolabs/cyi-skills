# Sicurezza: segreti e asset operativi

Cosa un agente può fare con la CLI `cyi` su segreti, token e server, e cosa resta all'utente.
Vale per ogni agente che usa queste skill.

## Operazioni consentite agli agenti

- Inventari che mostrano solo nomi e metadati, mai valori: `cyi secrets list`,
  `cyi secrets assets list`, `shared-list` e `versions`, `cyi shared list`, `cyi personal list`,
  `cyi vault requests list`.
- Inventari di credenziali senza secret: `cyi tokens list`, `cyi tokens provisions show`,
  `cyi servers tokens list`, `cyi agents tokens list`, `cyi service-accounts list` e `show`,
  `cyi service-accounts tokens list`.
- `cyi servers list`, `cyi servers show` e `cyi servers ignored-containers <id>` senza `--set` né
  `--clear`: osservabilità in sola lettura.
- Ticket, errori, metriche, log e monitor secondo `references/tickets.md` e
  `references/osservabilita.md`.
- `cyi run -p <KEY> -e <env>` su ambienti non di produzione e `cyi personal run`, soltanto per
  comandi autorizzati che non stampano l'ambiente.

## Sincronizzazione del vault

- `cyi secrets sync -p <KEY>`: copia i valori cifrati del vault del progetto nei secret degli
  Environment GitHub collegati, senza mostrarli. Non riceve un environment: propaga **anche
  produzione**. Prima di lanciarlo si dice sempre a schermo su quale progetto agisce. Poi decide
  `$CLOSEYOURIT_SECRETS_SYNC`:
  - `ask`, o variabile vuota: si lancia solo quando l'utente lo chiede per quel progetto;
  - `auto`: si lancia senza chiedere conferma quando il lavoro lo richiede (per esempio dopo che
    l'utente ha cambiato il vault).
  Qualunque altro valore vale come `ask`.

## Operazioni bloccate

Elenco completo per categoria, sulla CLI 0.34.1. Un comando nuovo che rientra in una categoria è
bloccato anche se qui non compare.

- **Leggere o esportare valori segreti**: `cyi secrets get` e `download`, `cyi secrets assets
  download` (decifra un file segreto su disco), `cyi personal get` e `download`; `cyi run` e
  `cyi personal run` con un comando che stampa l'ambiente (`printenv`, `env`, `set`).
- **Mutare un vault**: `cyi secrets set`, `import` e `delete`; `cyi secrets assets upload`,
  `shared-upload`, `archive`, `purge`, `rollback`, `delegate` e `undelegate`; `cyi shared set` e
  `delete`; `cyi personal set`, `import` e `delete`; `cyi vault requests approve` e `reject`.
- **Creare, ruotare o revocare credenziali e accessi**: `cyi tokens create`, `provision`, `rotate`
  e `revoke`, `cyi tokens provisions retry`; `cyi servers tokens create` e `revoke`;
  `cyi agents tokens create` e `revoke`; `cyi service-accounts create`, `update` (cambia dove legge
  i segreti) e `delete`, `cyi service-accounts tokens create` e `revoke`; `cyi invitations create`
  e `resend` (stampano il link di accesso) e `revoke`; `cyi members remove`, `set-role` e
  `set-access`. I comandi `create` e `rotate` mostrano il secret una sola volta.
- **Asset operativi dei server**: `cyi servers delete`, `pause`, `resume`, `rename`, `revoke` e
  `unrevoke`; `cyi servers ignored-containers` con `--set` o `--clear`; `cyi projects link-server`
  e `unlink-server`.
- **Esecuzione in produzione o per conto d'altri**: `cyi run` con environment `production`, `prod`
  o `prd` (inietta secret di produzione in un comando arbitrario); `cyi puck connect` (fa eseguire
  a un assistente remoto comandi su questa macchina).

Queste operazioni restano bloccate anche se il comando non stampa esplicitamente un valore. Se sono
davvero necessarie, l'utente le esegue direttamente nel terminale dopo aver verificato progetto,
environment e impatto. Il blocco non si aggira: i secret restano fuori dalla chat e fuori dal disco.

## Note

- Gli id di environment e di token sono opachi: un UUID da solo non dice se un asset è di produzione.
- Le operazioni in sola lettura non autorizzano a modificare lo stesso asset.
