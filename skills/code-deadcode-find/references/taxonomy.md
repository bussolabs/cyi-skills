# Tassonomia per kind — Segnale / Evidenza / Lettura / Falsi positivi

I numeri sono misure vere su `closeyourit-rails` (~4.240 `.rb` + 1.800 `.erb`): 81 siti di `send`,
6 `constantize`, 499 callback per simbolo. La misura che governa tutto: **484 classi
«apparentemente mai citate» sul piano, quasi tutte vive.**

## Famiglia NOMINALE — il censimento è una prova

| Kind | Segnale | Evidenza | Lettura | Falsi positivi |
|---|---|---|---|---|
| Metodo privato | `def` sotto `private` | token count nel repo | 0 riferimenti = candidato forte | `send(:nome)` — il flag riflessione lo blocca a Ipotesi |
| Metodo pubblico di PORO/service | `def` in `app/services`, `app/models` (no AR callback) | token count | come sopra | duck typing su `call`-like (per questo `call` è nell'allowlist hook) |
| Helper | `def` in `app/helpers` | token count **`.erb` COMPRESI** | citato solo da una view = VIVO | scansione dei soli `.rb`: sbaglierebbe l'intera famiglia |
| Metodo di concern | `def` in `app/models/concerns`, `app/controllers/concerns` | token count | come i privati | `included do` + callback per simbolo |
| Partial | file `_nome.html.erb` | `render "cartella/nome"` scritto per nome | 0 render = candidato | render con variabile interpolata (riflessione della view: raro, dichiarato) |
| Chiave i18n | `t(".chiave")` | fuori perimetro dello scanner v1 | — | lazy lookup `t(".")`: il censimento non risolve il prefisso |

## Famiglia CONVENZIONALE — soppressa, mai candidata per via statica

| Kind | Perché il censimento mente |
|---|---|
| Controller / azione RESTful | risolti da `routes.rb` per stringa e convenzione |
| Job | `perform_later` cita la classe, ma le code serializzano stringhe |
| Mailer / Serializer | risolti per nome-convenzione (`XSerializer`, `XMailer`) |
| Migration | storia applicata: NON compare nemmeno fra i soppressi |
| Initializer / task rake | caricati per path |
| Sottoclasse STI / preview ViewComponent | risolte per ereditarietà o directory |
| Callback per simbolo | `before_action :nome` è un token, ma 499 siti rendono il conteggio rumore |

Possono essere dichiarati morti SOLO dalla copertura (`mai_caricato` con le tre condizioni verdi)
o dalla telemetria d'uso (CYSK-29, reporter vivo e non troncato).

## Allowlist dei nomi-hook (mai candidati, contati fra i soppressi)

`to_param` · `as_json` · `call` · `perform` · `change` · `up` · `down` · azioni RESTful
(`index` `show` `new` `create` `edit` `update` `destroy`) · `initialize` · `to_s` · `to_h` ·
`inspect` · `each` · `method_missing` · `respond_to_missing?`

## Guardia difensiva

Un ramo il cui corpo inizia con `raise` / `fail` / `Rails.error` / `logger.` è codice che DEVE
restare non eseguito: escluso dai rami morti, contato in `suppressed.defensive_guard`.
