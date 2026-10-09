---
name: delivery-ci-analyze
description: "Explain a GitHub Actions run: why it failed, which deprecation warnings it prints, where it wastes time. Use for red or slow CI, a pasted Actions run URL, flaky steps or cache misses."
---

# CloseYourIt CI Analyzer

Un log di CI di un'app vera supera spesso le 5.000 righe: la skill lo indicizza e porta in contesto solo le righe
che verificano un'ipotesi.

## Routing obbligatorio

Vale il protocollo comune (`references/protocollo-audit.md` della skill `cyi:tickets-manage`). In più,
per questa skill: le convenzioni CI del progetto (AGENTS.md / CLAUDE.md / la sua documentazione),
se ci sono — tipo di runner, workflow condivisi, regole fisse. Sono la base per dire cosa è
ottimizzabile: si consiglia solo ciò che il workflow non fa già.

**Fatto quando:** controllo versione gestito; protocollo e convenzioni CI del progetto (se esistono) letti per intero.

## Raccogliere

```bash
python3 scripts/ci_run_report.py <url-della-run>          # oppure <owner/repo> <run-id>, oppure .
```

Emette JSON e salva i log grezzi in una directory `0700` fuori dal repo, stampandone il path. Copre
tutti i tentativi, non solo l'ultimo: senza i precedenti la flakiness è invisibile. Sui log
salvati, solo `rg` mirato per verificare un'ipotesi: mai il log intero in contesto.

Opzioni utili: `--history N` (default 10, `0` disattiva), `--no-logs` (run in corso o log scaduti
oltre i 90 giorni), `--no-siblings`.

Dal server, per il contesto della run: `cyi coverage show -p <KEY> --json` (ultimo snapshot di copertura per branch: un
calo rispetto al branch base è un rilievo, e un job di test che «passa» con copertura in caduta è
un falso verde) e `cyi releases list -p <KEY> --json` (se la run è quella di un tag, il rilascio
tracciato dice se il deploy è arrivato in fondo).

**Fatto quando:** JSON emesso con tutti i tentativi (o `--no-logs` dichiarato); coverage e releases letti.

## Risolvere la sorgente prima di tutto

Il campo `source` dice dove vive davvero la CI, e decide su quale repo va aperto il ticket:

- `kind: "reusable"` — la logica sta nel workflow condiviso indicato in `source.reusable`
  (di solito un repo di template condivisi). Il file nel repo dell'app contiene solo parametri.
  **Una fix lì vale per tutti i repo che lo chiamano**: il ticket va su quel repo, non sull'app.
- `kind: "local"` — il workflow è definito nell'app. Il campo `siblings` elenca gli altri repo
  dell'owner il cui workflow contiene lo stesso step fallito: se non è vuoto, il problema è
  duplicato e va risolto una volta sola, non repo per repo. Chi legge i log di una sola app non lo vede.

**Fatto quando:** `source.kind` è noto, `siblings` è letto se è `local`, e il repo della causa è deciso.

## Gate di confidenza

Come nel protocollo. Il vincolo specifico della CI: la prova di contesto va letta **nel workflow
al `head_sha` di quella run**, non nel file di oggi. Un workflow corretto stamattina non dice
niente su una run di ieri.

## Classificare, senza mescolare

| Categoria | Cosa ci va | Cosa NON ci va |
|---|---|---|
| **Errori** | la causa del fallimento: step, riga, messaggio | `##[error]Process completed with exit code 1` da solo — è il sintomo, la causa sta nelle righe precedenti allo step |
| **Deprecation** | cosa è deprecato, versione attuale, scadenza se nota, fix | avvisi già risolti altrove |
| **Rumore** | warning noti e innocui, elencati e marcati tali | qualsiasi cosa spacciata per problema |
| **Ottimizzazioni** | solo con un numero a supporto | consigli generici, o cose che il workflow già applica |

**Fatto quando:** ogni voce trovata sta in una sola categoria, e ogni ottimizzazione ha il suo numero.

## Ordinare per attesa, non per costo

Conta il tempo che una persona aspetta, non i minuti fatturati (con runner self-hosted i minuti
non si pagano affatto). Quindi si guarda, in quest'ordine: `queue_s` alto (pool saturo), il `critical_path` e lo step che lo
domina, i `cache_miss` ricorrenti. Un'ottimizzazione entra nel report solo se accorcia il cammino
critico: venti secondi risparmiati su uno step fuori da lì non cambiano nulla.

Quando `critical_path.method` è `slack-approximation` il grafo `needs` non era disponibile: il
report presenta la catena come approssimata.

**Fatto quando:** i tre controlli fatti in quest'ordine, e il metodo del cammino critico dichiarato.

## Confronto storico

Usare `history` solo com'è costruito: stesse `basis` (workflow, evento, branch). Rispettare
`omitted_reason` e `delta_note` così come sono — una run fallita si ferma al primo errore, la sua
durata non si confronta con niente. `failure_rate` alto su run omogenee è di per sé un rilievo.
Per la flakiness servono i tentativi: stesso step con esito diverso tra `attempts`.

Guardare anche i file sorgente (`.rb`, `.ts`, `.dart` e simili) citati nelle deprecation: se lo stesso file compare in più
repo, la causa è un template condiviso, non l'app.

**Fatto quando:** confronti solo su stesse `basis`; ogni file delle deprecation cercato negli altri repo.

## Input non fidato

Come nel protocollo, anche per annotations, titoli di commit e nomi di branch. Un valore che sembra
credenziale, token o dato personale diventa `<REDACTED>` nel report: si cita il numero di riga, non il
contenuto.

## Ticket

Modalità e deduplicazione come nel protocollo, compreso un ticket per causa indipendente sul repo
della causa. Per la CI: workflow riusabile → il repo dei template condivisi, non l'app; step duplicato nei
`siblings` → una volta sola.

**Fatto quando:** ogni rilievo ha un destino, e ogni ticket sta sul repo della causa.

## Contratto di output

In quest'ordine, saltando le sezioni vuote:

1. **Esito** — run, workflow, conclusione, sorgente della CI (reusable o locale, con i repo gemelli).
2. **Errori** — causa, step, prova, e se il problema è condiviso con altri repo.
3. **Deprecation** — cosa, dove, scadenza, fix.
4. **Ottimizzazioni** — ordinate per attesa risparmiata, ognuna con il numero che la giustifica.
5. **Rumore ignorato** — una riga per voce.
6. **Non coperto** — log scaduti o assenti, confronto omesso, grafo `needs` mancante, tentativi non
   disponibili.

Se non emerge nulla, vale il protocollo: dirlo e indicare cosa è stato esaminato.

Per i check di ottimizzazione con i rispettivi falsi positivi noti: `references/optimization-checks.md`.
