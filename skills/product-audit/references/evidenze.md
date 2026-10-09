# Il contratto delle evidenze

Vale dalla Fase 1 alla consegna. Il gate a cinque elementi e la scala di confidenza vengono dal
protocollo comune e da `references/rilievi.md` della skill `cyi:tickets-manage`; qui stanno solo le aggiunte di questa skill.

## Cosa contiene un rilievo

**URL preciso** · **screenshot o misura riproducibile** · **osservazione verificabile** · **impatto
sull'utente o sul business** · **proposta delimitata** · **severità** P0/P1/P2/P3 · **impatto**
alto/medio/basso · **sforzo** S/M/L · **confidenza** · **ruolo e stato osservati** · **`path:riga`**
quando disponibile · **ticket già esistente** se c'è.

Il gate è quello comune di `references/rilievi.md` della skill `cyi:tickets-manage`. In più, qui il rilievo
porta la proposta delimitata con severità, impatto e sforzo. Il resto è ipotesi e va nella lista
separata.

| Severità | Significato |
|---|---|
| P0 | blocca completamente un compito critico |
| P1 | grave difficoltà, risultato errato, perdita di dati o violazione importante |
| P2 | problema con workaround |
| P3 | rifinitura senza impatto sostanziale |

Un'osservazione verificabile è un numero quando la cosa si conta — «58 servizi occupano una schermata
intera e spingono il blocco Database sotto la quinta», al posto di «la pagina è lunga» — e la
citazione esatta quando è testo. I rilievi parlano di ciò che l'utente riesce o non riesce a fare: il
gusto estetico resta fuori dal report.

## Le etichette dei numeri

Ogni numero, in ogni tabella e in ogni CSV, porta una delle quattro:

| Etichetta | Significa |
|---|---|
| **Misurato** | dal DOM, da uno strumento, da un conteggio ripetibile |
| **Osservato** | visto e riportato, non contato |
| **Inferito** | dedotto dal codice o da un altro numero |
| **Non verificato** | dichiarato mancante, con il motivo |

Quando il DOM è accessibile, i conteggi si prendono dal DOM. Una stima ricavata guardando uno
screenshot è **Osservato**, sempre.

## La confidenza

Scala di `references/rilievi.md` della skill `cyi:tickets-manage`. Qui «più di un caso indipendente» significa due record, due
pagine dello stesso tipo, due ricariche, o due persone diverse (la Fase 3 precisa la sua in
`personas.md`).

Nel report restano separati: fatti confermati · risultati ad alta confidenza · inferenze · ipotesi da
verificare · parti non osservabili. Un'area senza difetti rilevanti si dichiara pulita elencando cosa
è stato verificato, come chiede il protocollo.

## Deduplicare

Quattro confronti, in quest'ordine:

1. **Fra agenti** — lo stesso difetto visto in due aree è un rilievo solo, con l'elenco delle pagine.
2. **Contro i ticket aperti** — per comportamento e pagine coinvolte, come da protocollo.
3. **Contro il codice** — una proposta già implementata dietro un permesso o una condizione esce dai
   rilievi.
4. **Fra manifestazioni della stessa causa** — nove pagine senza stato vuoto sono un pattern
   sistemico, un rilievo solo.
