# Gli artefatti

Un audit che vive solo nella chat non si confronta con quello dopo. I formati qui sotto sono fissi
apposta: **due audit si confrontano solo se le colonne coincidono**.

## Dove

Tutto dentro la root, sotto `audit/`. **Prima si verifica che non esista**:

- `audit/` non esiste → si crea e si usa;
- `audit/` esiste → si usa `audit/<YYYY-MM-DD>/`;
- esiste anche quella → `audit/<YYYY-MM-DD>-2/`, `-3`, e così via.

Ogni file esistente resta com'è: si scrive sempre in una cartella nuova. La cartella degli artefatti
è l'unica scrittura che questa skill fa nel progetto: il resto del working tree resta come l'ha
lasciato l'utente.

Se il progetto ha un `.gitignore`, si dice all'utente se `audit/` ci finirebbe dentro o no, e il
`.gitignore` resta com'è.

## Cosa

```
audit/<data>/
├── report.md                 il referto completo, i 13 capitoli
├── executive-summary.md      2 pagine: stato, rischi, verdetto, i cinque interventi
├── methodology.md            formule, viewport, ambienti, versione, limiti
├── pages.csv                 una riga per pagina osservata
├── features.csv              una riga per funzionalità
├── flows.csv                 una riga per compito × persona
├── findings.csv              una riga per rilievo
└── screenshots/              i file, con nomi stabili
```

CSV o JSON vanno bene entrambi, purché le colonne siano queste e l'audit successivo usi lo stesso
formato. Separatore virgola, intestazione in prima riga, UTF-8.

## `pages.csv`

```
url, area, ruolo, ambiente, versione, data, stato_record, viewport,
schermate, altezza_px, sezioni, elementi_interattivi, elementi_sopra_la_piega,
cta_primarie, cta_concorrenti, parole_visibili, overflow_orizzontale, target_sotto_44px,
tempo_prima_informazione_ms, gulpease, parole_di_prosa,
icv, icv_densita, icv_scelte, icv_gerarchia, icv_rumore, icv_lingua, icv_orientamento,
screenshot_desktop, screenshot_mobile, severita_massima, etichetta, confidenza, note
```

`stato_record`: `vuoto` · `uno` · `molti` · `errore` · `permesso_negato` · `non_osservato`.
`etichetta`: `misurato` · `osservato` · `inferito` · `non_verificato` — vale per i conteggi della
riga; le eccezioni si scrivono in `note`.

## `features.csv`

```
area, funzionalita, valore, ruoli, raggiungibilita, stato,
ingresso, happy_path, autorizzazioni, validazione, errori, stati, persistenza, integrazioni,
feedback, test, osservabilita, documentazione,
icf, copertura_icf, non_verificati, motivo_non_verificati,
evidenza, path_riga, telemetria, ticket_esistente, confidenza
```

`stato`: uno dei nove di `inventory.md`. Le dodici colonne della checklist: `si` · `no` · `nv`.

## `flows.csv`

```
persona, ruolo, compito, ambiente, esito, passi_attesi, passo_di_blocco,
click_attesi, click_reali, tempo_s, errori, ritorni_indietro, tentativi,
azione_iniziale_entro_5s, gulpease_minimo, soglia_persona, fuori_vocabolario,
blocchi_serve, blocchi_non_serve, blocchi_non_so,
record_creati, non_provato, confidenza
```

`esito`: `riuscito` · `riuscito_con_fatica` · `fallito`. Con `fallito`, `passo_di_blocco` è
obbligatorio.

## `findings.csv`

```
id, titolo, area, url, ruolo, stato_record, severita, impatto, sforzo, confidenza,
categoria, evidenza, misura, screenshot, causa_probabile, proposta, path_riga,
ticket_esistente, pattern_sistemico, etichetta
```

`id` stabile e leggibile (`P1-pagine-server-senza-uscite`): è la chiave che permette di dire, al giro
dopo, che quel rilievo è ancora aperto. `pattern_sistemico` porta l'id del pattern quando il rilievo è
una manifestazione di una causa comune.

## `screenshots/`

Nome stabile, minuscolo, senza spazi:

```
<area>--<pagina>--<ruolo>--<desktop|390>.png
```

Esempio: `server--show--admin--desktop.png`, `server--show--admin--390.png`. Stesso nome al giro
dopo = due immagini confrontabili.

Se lo screenshot non è disponibile (vedi il limite in `browser-protocol.md`), la colonna resta vuota e
il motivo sta in `methodology.md`. **Una colonna vuota col motivo vale più di un placeholder che
sembra una prova.**

## `methodology.md`

Root analizzata · formule di ICV, ICF e Gulpease così come sono state applicate · viewport desktop e
mobile · ambienti usati per ogni fase · versione e commit del checkout e della produzione, con la
differenza · ruoli usati · campione di record e stati · strumenti (browser e versione, CLI, prodotto di
osservabilità) · limiti · elementi non verificati e perché · artefatti creati in staging · e la
distinzione, dichiarata, fra misure, osservazioni e inferenze.

È il file che rende ripetibile l'audit: senza, il confronto fra due giri è aritmetica su numeri che
non parlano della stessa cosa.

## Cosa resta fuori dagli artefatti

- segreti, credenziali, token, valori di variabili d'ambiente;
- dati personali — nomi, email, telefoni, indirizzi di utenti veri;
- screenshot con informazioni sensibili non oscurate;
- log grezzi;
- contenuti non necessari a dimostrare il rilievo.

Un rilievo su una pagina di segreti descrive la pagina, senza il contenuto. Se uno screenshot mostra
dati personali e non si può oscurare, si descrive a parole e si dichiara che l'immagine è stata
scartata.
