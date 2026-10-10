---
name: code-deadcode-find
description: "Map the code nobody calls in a Rails repository: census, three-axis reading (family, static evidence, coverage), candidates with proofs and blind spots. Never deletes; tickets only on explicit request. Trigger: \"codice morto\", \"dead code\", \"cosa non viene mai chiamato\"."
---

# dead-code — la mappa del codice che nessuno chiama

Lo scanner **raccoglie e normalizza. Non decide, non scrive, non cancella.** La decisione sta qui,
e la regola che governa tutto viene da una misura vera: 484 classi «mai citate» sul piano erano
quasi tutte vive. **Se il referto le presentasse come cancellabili, qualcuno cancellerebbe codice
funzionante.**

## 1. Esegui lo scanner

```bash
node scripts/dead_code_inventory.mjs <repo> --json          # inventario completo
node scripts/dead_code_inventory.mjs <repo> --no-coverage   # solo censimento (tetto: Ipotesi)
node scripts/dead_code_inventory.mjs <repo> --coverage <path/.resultset.json>
```

- Si ferma da solo su un worktree collegato: misura solo checkout principali.
- Se manca il resultset locale: `cyi coverage show -p <KEY>` dice se la CI ne ha pubblicato uno
  (la CI del progetto deve pubblicarlo). Eseguire la suite localmente SOLO su autorizzazione esplicita, dichiarando il costo.
- **Mai** dedurre la copertura per-file da `.last_run.json`.

**Fatto quando:** l'inventario JSON esiste e sai se la copertura c'è, da dove viene, o perché manca.

## 2. Le tre assi (dettaglio: references/taxonomy.md)

1. **Famiglia** — nominale (chi lo chiama scrive il nome: il censimento è una prova) vs
   **convenzionale** (il framework risolve da stringa/path/ereditarietà: falsi positivi ~100%).
   La convenzionale è SOPPRESSA, mai declassata: può morire solo per copertura o telemetria d'uso.
2. **Evidenza statica** — `nessun_riferimento` · `solo_test` · `riferito`. Il modificatore
   `riflessione` (il file definisce con `send`, `constantize`, `define_method`, …) blocca il
   candidato a **Ipotesi**.
3. **Copertura** — `mai_caricato` · `zero_percento` · `ramo_mai_preso` · `parziale` · `coperto` ·
   `sconosciuta` · `deriva` (file nato dopo il run: assente ≠ mai caricato).
   Usabile SOLO se le tre condizioni passano (references/coverage.md); altrimenti l'asse si spegne
   e resta il censimento, col tetto a Ipotesi.

**Fatto quando:** ogni candidato ha un valore per famiglia, evidenza statica e copertura.

## 3. La tabella dei verdetti (confidenze da `cyi:tickets-manage`, `references/rilievi.md`)

| Famiglia | Statica | Copertura | Verdetto | Confidenza | Ticket |
|---|---|---|---|---|---|
| Nominale | `nessun_riferimento` | `mai_caricato` / `zero_percento` | Rimovibile | Confermato | sì |
| qualsiasi | qualsiasi | `ramo_mai_preso` (non guardia difensiva) | Ramo morto | Confermato | sì |
| Nominale | `solo_test` | qualsiasi | Vive solo per il suo test | Alto | sì (`task`) |
| Convenzionale | soppressa | `mai_caricato` | Da verificare in produzione | Alto | sì, dichiarando che manca il runtime |
| Nominale | `nessun_riferimento` | `sconosciuta` | Candidato non verificato | Ipotesi | no |
| qualsiasi | con `riflessione` | qualsiasi | Osservazione | Ipotesi | no |
| qualsiasi | qualsiasi | file più giovane di 30 giorni | Osservazione | Ipotesi | no |

**Codice nato ieri non è codice morto.** La doppia prova è la dottrina
(`cyi:tickets-manage`, `references/rilievi.md`): con una prova sola resta un'osservazione.

La telemetria d'uso (`cyi usage list` / `cyi usage reporters`) è il terzo occhio per la
famiglia convenzionale — ma SOLO se il reporter del kind è vivo da almeno la finestra richiesta e
non ha troncato (`truncated YES` squalifica il kind). `cyi metrics list` e `cyi analytics show`
servono solo a **smentire** un candidato, mai a confermarlo.

**Fatto quando:** ogni candidato ha una riga della tabella: verdetto, confidenza, ticket sì o no.

## 4. Il referto

Ordinato per classe (Rimovibile → Ramo morto → Vive solo per il test → Da verificare in produzione
→ Osservazioni), dentro ogni classe per righe rimovibili decrescenti. Per candidato: kind e
famiglia · nome · `path:riga` · evidenza statica **col numero** («il token compare 1 volta nel
repo, ed è la definizione») · copertura · flag riflessione · età · confidenza · azione concreta ·
**la prova che manca**.

Tre sezioni fisse, SEMPRE:
1. **Perché la copertura è (o non è) utilizzabile** — le tre condizioni coi numeri. Su molti repo
   questa sezione È il risultato principale.
2. **Cosa è stato soppresso e perché** — conteggi per trappola (`suppressed` dell'inventario).
3. **Cosa non è stato guardato** — stack fuori perimetro (solo Rails), `define_method` e
   `class_eval` invisibili, alberi esclusi.

Se non emerge niente: si dice, col perimetro. Nessun problema inventato.

**Fatto quando:** il referto ha le tre sezioni fisse e ogni candidato dichiara la prova che manca.

## 5. Modalità Ticket — solo su richiesta esplicita

- `cyi whoami` per l'auth; `cyi projects github-map` per risolvere la key (mai indovinare).
- **Elenca i ticket esistenti prima di scrivere**, deduplicando su `path:riga` e nome del simbolo
  dentro l'analisi tecnica — mai sulla somiglianza dei titoli, che qui collidono sempre.
- **Un ticket per grappolo** (stessa directory di primo livello + stesso prefisso di feature), non
  per simbolo. Kind `task`, mai `bug`: non c'è un comportamento che sbaglia.
- DoD: «il codice è rimosso, oppure il ticket spiega perché resta» · «la suite resta verde» ·
  «la copertura non scende».

**Fatto quando:** ogni grappolo ha un ticket nuovo o già esistente, oppure l'utente non ha chiesto i ticket.
