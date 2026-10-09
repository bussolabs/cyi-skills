# Triage dell'osservabilità

Come si trasformano segnali verificati (errori, metriche, log, monitor, server) in ticket
azionabili tramite `cyi`.

## Preflight

1. Verificare l'identità con `cyi whoami | sed '/^Token:/d'`; se serve, l'utente esegue `cyi login`.
2. Risolvere repository e project key con la regola «La key del progetto» della `SKILL.md`.
3. Raccogliere in JSON soltanto i domini pertinenti: errori, metriche, log, monitor e server.
4. Elencare i ticket esistenti prima di creare o promuovere.

## Correlazione

- Scartare segnali risolti, ignorati, già collegati o duplicati da un ticket aperto.
- Ordinare per severità, frequenza e recency.
- Per gli errori, correlare stack, culprit e log tramite trace ID.
- Aprire i file indicati dal segnale e distinguere fatti, causa verificata e ipotesi.
- Nei ticket vanno solo dati non sensibili: niente dati personali, token o contenuti riservati.

## Creazione

- Error group: `cyi errors promote <id> -p <KEY> --json`.
- Metric group: `cyi metrics promote <id> -p <KEY> --json`.
- Il ticket promosso si arricchisce con `cyi tickets comment`. Su `cyi tickets update` si passano
  solo i campi da cambiare: `--replace` azzera ogni campo omesso.
- Log ricorrenti, uptime e anomalie dei server, che non hanno un promote, seguono la creazione
  normale di `references/tickets.md`.
- La modalità report non modifica sistemi esterni.
- La creazione autonoma è ammessa soltanto quando l'utente la chiede esplicitamente.

## Output

Riportare ticket creati o promossi, segnali saltati con il motivo e casi che richiedono una
decisione umana.
