---
name: code-bugs-hunt
description: "Bug hunt in the source code: find concrete, reproducible correctness defects and back them with CloseYourIt errors, metrics and logs. Use for «cerca bug», regressions, edge cases, or suspicious code to verify."
---

# CloseYourIt Bug Hunter

Trovare difetti di correttezza riproducibili, collegarli alle prove operative e produrre rilievi
azionabili. Preferenze di stile restano fuori; un sospetto resta un'ipotesi.

## Routing obbligatorio

Vale il protocollo comune (`references/protocollo-audit.md` della skill `cyi:tickets-manage`): routing,
modalità, risoluzione del progetto, gate di confidenza, deduplicazione e contratto di output. In
più, per questa skill:

1. `references/osservabilita.md` della skill `cyi:tickets-manage` — come si leggono i segnali.
2. Le regole di test del progetto (AGENTS.md / CLAUDE.md / la sua documentazione), se ci sono:
   quali test esistono, cosa coprono, come si lanciano.

**Fatto quando:** il protocollo, i suoi documenti e i due riferimenti sopra (il secondo se esiste) sono letti per intero.

## Modalità

Come nel protocollo: anche «cerca bug», «verifica», «indaga» finiscono con il report.

## Delimitare l'audit

1. Risolvere radice del repository, branch corrente, stato sporco e percorsi o dominio richiesti.
2. Risolvere progetto, autenticazione e worktree come nel protocollo.
3. Preferire il perimetro esplicito dell'utente. Altrimenti auditare per intero un repository di
   dimensioni modeste; per un repository grande o un monorepo, dividere per domini a rischio e
   dichiarare il confine scelto.
4. Ispezionare manifest, entry point, test, cronologia recente pertinente e configurazione prima di
   formulare ipotesi.

**Fatto quando:** perimetro dichiarato, e manifest, entry point, test, cronologia e configurazione letti.

## Raccogliere prove indipendenti

### Codice e test

- Seguire gli input attraverso validazione, autorizzazione, transizioni di stato, persistenza, lavoro
  asincrono, integrazioni esterne e gestione degli errori.
- Sollecitare i confini logici: 0/1/N, relazioni mancanti, stati invalidi, isolamento fra tenant,
  permessi, confini temporali, retry, idempotenza, fallimenti parziali, concorrenza, serializzazione.
- Cercare eccezioni ingoiate, valori nullable non controllati, assunzioni superate, rami incompleti,
  scritture multi-passo non atomiche, default insicuri e divergenze fra implementazione e test.
- Eseguire i test, i linter, i type check o gli analizzatori statici più piccoli capaci di verificare
  un'ipotesi. In modalità report test e sorgenti restano come sono.

### Segnali CloseYourIt

- Elencare i ticket esistenti prima di stendere qualunque rilievo, per riconoscere i duplicati.
- Ispezionare i gruppi di errore non risolti, i gruppi di query o metodi lenti pertinenti e i log
  correlati.
- `cyi coverage show` (ultimo snapshot per branch pubblicato dalla CI): un percorso sospetto senza
  copertura è un candidato più forte, e la mancanza di test è un fatto da riportare, non un'ipotesi.
- `cyi usage list`: route e job davvero eseguiti. Un bug su un percorso mai eseguito
  ha impatto diverso da uno sulla route più usata; l'impatto si pesa con questo dato.
- Usare `cyi <argomento> --help` prima di affidarsi a una firma della CLI che può cambiare.
- Seguire trace ID, posizione nello stack, frequenza, recency, ambienti coinvolti e collegamenti
  esistenti.
- Guardare uptime o stato dei server solo quando possono corroborare il guasto sospettato.

Codice e osservabilità sono due flussi di prova **indipendenti**. Una corrispondenza alza la
confidenza; l'assenza di telemetria non dimostra che un percorso sia corretto.

Limite fisso per entrambi i flussi: mai recuperare valori segreti, mutare vault o asset dei server,
né usare dati o segreti di produzione nei comandi.

**Fatto quando:** ogni ipotesi ha la sua prova dal codice o dai test, è confrontata con ticket,
errori, metriche lente, log, coverage e usage, e ogni telemetria assente è annotata come tale.

## Verificare ogni candidato

Vale il gate comune di `references/rilievi.md` della skill `cyi:tickets-manage`. In più, per un bug servono:

1. `path:riga` esatto, percorso di esecuzione e comportamento o invariante violato;
2. un input o uno stato di innesco plausibile, ricavato dal codice, da un test esistente, da una
   riproduzione locale sicura o da un segnale operativo;
3. l'impatto concreto su utente o sistema;
4. una ricerca attiva di ciò che lo smentirebbe: guardie, chiamanti, comportamento del framework,
   test, ticket già aperti;
5. una gravità classificata per impatto e raggio, non per estetica del codice.

**Fatto quando:** ogni candidato che passa il gate comune e questi requisiti è un rilievo; ogni altro sta tra le ipotesi.

## Deduplicare e materializzare i ticket

Come nel protocollo. In più: un ticket nuovo per ogni comportamento indipendente, con percorso di
esecuzione, prova, output di riproduzione e causa sospetta solo nell'analisi tecnica.

**Fatto quando:** ogni rilievo ha un destino, e ogni ticket nuovo copre un solo comportamento.

## Contratto di output

Quello del protocollo, ordinato per gravità. Qui l'impatto è quello visibile all'utente o al
sistema, le prove sono posizioni esatte nel sorgente, la riproduzione è un innesco sicuro. Tra le
mancanze in coda vanno anche la mappatura di progetto e la telemetria.
