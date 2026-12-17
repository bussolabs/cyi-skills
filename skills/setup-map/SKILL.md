---
name: setup-map
description: "Map of the CloseYourIt skills: which one fits your situation, and which ones start only by hand."
disable-model-invocation: true
---

# Mappa delle skill CloseYourIt

Non serve ricordarle tutte: chiedi qui. Rispondi all'utente con la riga della tabella che corrisponde
alla sua situazione, e con il comando da scrivere. Se la situazione non c'è, dillo.

Le skill con `/` davanti partono **solo a mano**: le scrive l'utente, il modello non le avvia. Le
altre partono anche da sole quando la richiesta corrisponde.

## Prima volta

| Situazione | Skill |
|---|---|
| Preparare un repository per le skill CloseYourIt (login, project key, fatti del progetto) | `/cyi:setup-init` |

## Il flusso principale: dall'idea al rilascio

1. `cyi:product-ideas-scout` cerca idee fuori (Product Hunt, concorrenti).
2. `cyi:product-milestones-plan` mette in ordine idee, milestone e backlog, e converte le idee in ticket.
3. `cyi:tickets-manage` crea o aggiorna il singolo ticket.
4. `/cyi:tickets-autopilot` lavora un ticket da solo, fino alla proposta di modifica (guida: `cyi skills get autopilot`).
5. `cyi:delivery-releases-cut` taglia il rilascio con il tag; GitHub Actions fa il deploy.

## Il flusso automatico di un ticket

Queste le avvia l'agent host di CloseYourIt, una dopo l'altra, su un ticket alla volta. A mano servono
solo per provarle.

1. `/cyi:tickets-triage` classifica il ticket e chiede ciò che manca (guida: `cyi skills get triage`).
2. `/cyi:tickets-plan` scrive il piano da far approvare (guida: `cyi skills get plan`).
3. `/cyi:tickets-implement` fa il lavoro e apre la proposta di modifica.
4. `/cyi:tickets-release-staging` unisce il lavoro approvato e lo porta in prova.
5. `/cyi:tickets-release-production` lo porta in produzione.

## Qualcosa non va

| Situazione | Skill |
|---|---|
| Errori, lentezze, sito giù, alert in produzione | `cyi:observability-errors-triage` |
| Bug nel codice, regressioni, casi limite | `cyi:code-bugs-hunt` |
| Codice che nessuno chiama (solo Rails) | `cyi:code-deadcode-find` |
| CI rossa o lenta | `cyi:delivery-ci-analyze` |
| Il prodotto intero: cosa funziona, cosa manca, quali ticket aprire | `/cyi:product-audit` |
| Il sito non si trova su Google | `cyi:product-seo-audit` |
| Gli assistenti AI non citano il prodotto | `cyi:product-geo-audit` |

## Pagine di closeyourit-rails

| Situazione | Skill |
|---|---|
| Costruire, rifare o rivedere una pagina (tabelle, schede, form, stati vuoti e di attesa) | `cyi:closeyourit-design-system` |

## Conoscenza

| Situazione | Skill |
|---|---|
| Far conoscere un progetto all'AI (fotografia del repository) | `/cyi:kb-init` |
| Salvare quello che si è imparato nella sessione | `cyi:kb-propose` |
| Archiviare nella knowledge base le pagine accettate | `/cyi:kb-consolidate` |
| Una decisione nuova sostituisce una scelta vecchia: correggere la conoscenza superata | `cyi:kb-supersede` |
