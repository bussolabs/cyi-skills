# Il report e le bozze di ticket

Dove vanno i file e con quali colonne: `artifacts.md`.

## I tredici capitoli

In quest'ordine:

1. **Executive summary** — stato del prodotto, punti di forza, rischi principali, verdetto sulla
   capacità d'uso reale, copertura e confidenza dell'audit, versione analizzata, versione in
   produzione, differenza fra le due.
2. **Scorecard** — ICV · ICF · IUC · accessibilità · responsive · performance · affidabilità · qualità
   dei test · osservabilità · maturità delle evidenze. Ognuno col suo valore, separato dagli altri.
3. **Mappa del progetto** — root, applicazioni, package, servizi, stack, componenti, relazioni, parti
   escluse e perché.
4. **Mappa delle aree e delle pagine** — URL visitati, screenshot, stati, ruoli, pagine non raggiunte
   e perché, copertura per area.
5. **Heatmap delle pagine** — ICV, altezza, sezioni, azioni concorrenti, leggibilità, mobile,
   accessibilità, prestazioni percepite, severità massima, confidenza.
6. **Matrice delle funzionalità** — area, funzionalità, valore, ruoli, raggiungibilità, stato, ICF,
   test, telemetria, evidenza, confidenza.
7. **Matrice dei flussi per persona** — persona, compito, esito, passi attesi e reali, click, tempo,
   errori, blocco, IUC, elementi creati in staging, parti non provate.
8. **Rilievi prioritari** — ordinati per severità, poi per rapporto impatto/sforzo.
9. **Pattern sistemici** — ricorrenze separate dai difetti isolati: quante volte, dove, causa comune,
   rischio, intervento sistemico.
10. **Funzionalità mancanti, incomplete, inutilizzate o ridondanti** — con fatti, inferenze e ipotesi
    distinti.
11. **Piano di intervento** — blocchi immediati, quick win, interventi strutturali, roadmap 30/60/90,
    dipendenze, rischi, verifiche da ripetere, metriche che dovrebbero migliorare.
12. **Piano di strumentazione** — solo per i KPI non ricavabili dai dati esistenti (`kpi.md`).
13. **Appendice metodologica** — root, formule, viewport, ambienti, versione e commit, ruoli,
    campione, strumenti, limiti, elementi non verificati, artefatti creati in staging, differenza fra
    misure, osservazioni e inferenze.

## Le domande finali

Il report si chiude con una risposta **netta** e diretta a ognuna:

il prodotto è utilizzabile oggi · da chi e per quali compiti · quali flussi sono realmente completi ·
dove si concentra il carico cognitivo · quali capacità esistono nel codice ma non sono utilizzabili ·
quali parti non generano valore osservabile · i cinque interventi col miglior rapporto
impatto/sforzo · quali affermazioni non possono ancora essere dimostrate · quali dati o strumenti
servono per dimostrarle · il livello di confidenza complessivo · quale parte va riesaminata per prima
dopo gli interventi.

## Le bozze di ticket

Il capitolo finale del report elenca i ticket da aprire, già deduplicati contro il backlog. Un ticket
per **problema indipendente**: «nove pagine non hanno lo stato vuoto» è un ticket solo, a meno che le
cause siano diverse.

Titolo, descrizione, scenari e Definition of Done restano comprensibili a un non tecnico. URL, misure,
`path:riga` e vincoli tecnici stanno nell'analisi tecnica, nella forma `Approccio:` · `Perché:` ·
`Rischi:` · `Aperto:`.

Vanno scritti **dentro** il ticket, perché chi lo lavora ne ha bisogno, i vincoli strutturali del
progetto letti da `AGENTS.md`/`CLAUDE.md` — compresa, se il progetto la prevede, la regola che un
mockup approvato viene prima del codice della view.

Il destino di ogni bozza è «in attesa di conferma»: la creazione avviene su ok esplicito, con la skill
`cyi:tickets-manage`.
