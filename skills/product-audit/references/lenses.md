# Le sette lenti

Le soglie sono punti di attenzione, non verdetti: un numero oltre soglia **apre** l'indagine, non la
chiude.

Le regole di design system, i18n e componenti si leggono alla fonte: le convenzioni del progetto
(AGENTS.md / CLAUDE.md / la sua documentazione), se ci sono, e il suo catalogo componenti.

---

## Struttura della pagina

**Segnale** — `schermate` oltre 4, oppure più di 8 sezioni di primo livello, oppure la ragione per cui
si apre la pagina che sta sotto la seconda schermata.

**Evidenza** — i numeri dello snippet: schermate, sezioni, `titoli_sezione` in ordine,
`sopra_la_piega`. Più il ramo di view: quanti partial, quante righe ciascuno.

**Lettura** — una pagina lunga non è un difetto; una pagina lunga in cui il blocco più consultato è in
fondo lo è. La domanda è «perché uno apre questa pagina»: se la risposta sta alla quinta schermata, o
la sezione sale, o la pagina si divide. Dividere conviene quando le sezioni rispondono a domande
diverse e vengono consultate in momenti diversi — e quando il carico può seguirle, perché una
divisione che rende comunque tutto non toglie lavoro al server.

**Falsi positivi** — un elenco lungo perché i dati sono tanti non è una pagina mal strutturata: è una
tabella che vuole paginazione. Una pagina che si legge dall'alto in basso una volta sola (un wizard,
un riepilogo) è lunga per costruzione. E una sezione condizionale vuota sul record guardato parla
solo di quel record: verificare su due o tre record prima di dire «sempre».

---

## Percorso

**Segnale** — il compito più frequente dell'area richiede più di due click dall'ingresso; oppure una
pagina non ha un'uscita verso il passo successivo; oppure l'azione d'ingresso non esiste.

**Evidenza** — la sequenza di URL percorsa, contata. `link_in_main` e `bottoni` dallo snippet: una
pagina di dettaglio con zero link in uscita è un'isola, e il numero lo dimostra.

**Lettura** — il valore di un prodotto integrato è passare da un oggetto all'altro; una pagina che
mostra «3 environment collegati» come testo morto rompe proprio la promessa per cui esiste. Un
pulsante che nomina un oggetto («Token agent») invece di un'intenzione («Collega un server») è un
ingresso che l'utente non riconosce.

**Falsi positivi** — l'assenza di un'azione può essere una scelta di permessi: verificare che manchi
anche per un ruolo che può, o dichiarare che è stata osservata con un solo account. E un percorso
lungo su un'operazione rara e distruttiva è protezione, non attrito.

---

## Stati

**Segnale** — non si riesce a vedere lo stato vuoto, quello di errore, o quello con molti dati. Oppure
il vuoto c'è ma è una riga di testo senza via d'uscita.

**Evidenza** — l'URL con un filtro che non ha risultati (si costruisce in querystring, senza toccare
form), un record senza dati collegati, una lista con centinaia di righe. `stato_vuoto` dallo snippet
dice se un componente dedicato esiste.

**Lettura** — lo stato vuoto è la prima cosa che vede chi comincia, ed è l'unico momento in cui il
prodotto può spiegarsi. «Nessun risultato» senza un'azione lascia l'utente fermo. Un grafico senza
dati che disegna una linea a zero invece di dichiarare «nessun dato» non è vuoto: è **sbagliato**, e va
riportato come tale.

**Falsi positivi** — un vuoto sobrio in una pagina secondaria non merita un ticket. E un vuoto che non
si riesce a raggiungere in produzione perché i dati ci sono sempre resta un'ipotesi: si dichiara che
non è stato osservato.

---

## Coerenza col design system

**Segnale** — due pagine dello stesso spazio hanno header diversi, azioni in posizioni diverse, chip in
una sì e nell'altra no; oppure la stessa informazione ha colore semantico in una pagina e nessun colore
nell'altra.

**Evidenza** — le due pagine affiancate, con il pezzo di markup di entrambe e la regola scritta
nell'`AGENTS.md`/`CLAUDE.md` o nel catalogo componenti che una delle due viola.

**Lettura** — l'incoerenza costa attenzione a ogni cambio di pagina, e di solito segnala una pagina
scritta a mano invece che con i componenti. Il caso più utile è quello in cui la scala semantica esiste
già altrove: se il dettaglio colora un valore oltre soglia e la lista no, basta applicare ciò che
c'è.

**Falsi positivi** — una differenza voluta e documentata non è un'incoerenza. E un componente condiviso
reso con parametri diversi può essere corretto: prima di scrivere il rilievo, guardare la chiamata nel
codice.

---

## Prestazioni percepite

**Segnale** — la prima informazione utile arriva dopo secondi; una tabella rende centinaia di righe
senza paginazione; la stessa pagina rifà tutto il lavoro a ogni aggiornamento automatico.

**Evidenza** — `tabelle` dallo snippet (righe e paginazione), `nodi_dom`, e le richieste di rete registrate
dal browser sulla propria pagina. Nel codice: cosa carica l'azione del controller.

**Lettura** — la lentezza che conta è quella fra il click e la risposta alla domanda dell'utente, non
il tempo totale. Una pagina che carica dodici blocchi per mostrarne uno è lenta anche quando il numero
in fondo sembra accettabile — ed è lo stesso motivo per cui dividerla in schede fa risparmiare lavoro,
non solo scorrimento.

**Falsi positivi** — una misura sola non è una misura: la rete e il primo caricamento senza cache
spostano tutto. Ripetere, e dichiarare che il numero viene dal browser di chi guarda, non da uno
strumento. Il tempo del server sta nelle metriche del prodotto, non qui.

---

## Larghezza ridotta

**Segnale** — a 390px qualcosa esce dallo schermo, si sovrappone, o sparisce senza alternativa;
`overflow_orizzontale` vero; `target_sotto_44px` diverso da zero.

**Evidenza** — l'override del viewport a 390×844 (`browser-protocol.md`), la misura ripetuta e lo
screenshot se c'è.

**Lettura** — una tabella che scorre in orizzontale dentro il suo contenitore va bene; una tabella che
fa scorrere la pagina intera no. Un'azione raggiungibile solo passando il mouse sopra qualcosa non
esiste su un telefono.

**Falsi positivi** — una console operativa può essere legittimamente da desktop: prima di scrivere il
rilievo, chiedersi se qualcuno userebbe davvero quella pagina dal telefono. Un layout che si adatta
male ma resta utilizzabile è «basso», non «alto».

---

## Lingua e contenuto

**Segnale** — etichette che nominano oggetti del sistema invece di intenzioni dell'utente; gergo
tecnico in un'interfaccia usata anche da non tecnici; testo non tradotto; due nomi diversi per la
stessa cosa fra interfaccia e guida.

**Evidenza** — la frase esatta, citata, con l'URL. Per l'incoerenza di vocabolario: le due frasi
affiancate. Per l'i18n: la chiave mancante nel file di locale.

**Lettura** — l'utente cerca il verbo di ciò che vuole fare. Un'istruzione che si contraddice nella
stessa pagina — «sostituisci il segreto qui sopra» dove due righe sopra c'è scritto che il segreto è
mostrato una volta sola — è un difetto di contenuto grave quanto un errore, perché blocca chi la segue
alla lettera.

**Falsi positivi** — il gergo giusto per il pubblico giusto non è un difetto: in una pagina per
sviluppatori «webhook» è la parola corretta. E una preferenza di tono, senza un utente che si blocca,
è un'ipotesi.

**Quando questa lente non basta** — «il gergo giusto per il pubblico giusto» presuppone di sapere qual
è il pubblico, e da dentro l'area non si sa. La Fase 3 risponde con dei numeri: la leggibilità
(Gulpease per l'italiano) confrontata con la scolarità della persona, e le parole del suo vocabolario
ignoto contate nella pagina. Vedi `personas.md`.

---

## Segnali d'indagine dell'ICV

Aprono l'indagine; il rilievo e il voto vengono dopo, dalle prove:

- più di 4 schermate verticali;
- più di 8 sezioni principali;
- più di 4 opzioni simultanee in un punto decisionale;
- azione principale sotto la seconda schermata;
- azioni con lo stesso peso visivo;
- pagina di dettaglio senza uscite verso il passo successivo;
- nessuna CTA chiaramente primaria;
- informazioni necessarie distribuite su più pagine;
- pattern analoghi che funzionano diversamente in due punti del prodotto.

## La checklist di pagina

Otto domande da porsi su ogni pagina prima di votare l'ICV:

1. **Focus singolo** — la pagina serve una domanda o cinque?
2. **Raggruppamento coerente** — le cose vicine hanno a che fare fra loro?
3. **Gerarchia immediata** — si capisce cosa conta senza leggere tutto?
4. **Una decisione alla volta** — o l'utente ne deve prendere tre insieme?
5. **Riconoscimento invece di memoria** — serve ricordare qualcosa vista altrove?
6. **Progressive disclosure** — il dettaglio raro è nascosto o sempre addosso?
7. **Orientamento** — si capisce dove si è e come si torna indietro?
8. **Coerenza fra pagine analoghe** — due pagine dello stesso tipo si comportano uguale?

L'ICV misura la **pagina**. Il carico che emerge solo mentre si prova a fare qualcosa lo misura la
Fase 3: sono due numeri diversi e non si sommano.
