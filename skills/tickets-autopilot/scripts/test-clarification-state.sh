#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HELPER="$SCRIPT_DIR/clarification-state.js"

assert_state(){
  local expected="$1" payload="$2" actual
  shift 2
  actual="$(printf '%s' "$payload" | node "$HELPER" "$@")"
  if [[ "$actual" != "$expected"$'\t'* ]]; then
    printf 'FAIL: atteso %s, ottenuto %s\n' "$expected" "$actual" >&2
    exit 1
  fi
}

# I campi TSV sono state, cycles, has_reply, question_id, attempts.
assert_field(){ # <numero campo> <atteso> <payload> [flag...]
  local field="$1" expected="$2" payload="$3" actual
  shift 3
  actual="$(printf '%s' "$payload" | node "$HELPER" "$@" | cut -f"$field")"
  if [ "$actual" != "$expected" ]; then
    printf 'FAIL: campo %s atteso %s, ottenuto %s\n' "$field" "$expected" "$actual" >&2
    exit 1
  fi
}

assert_state ready '{"data":[]}'

assert_state waiting '{"data":[
  {"id":"q1","author":"Maria Rossi","body":"DOMANDE:\nCosa preferisci?\n<!-- cyi:tickets-autopilot:waiting:v1 cycle=1 -->"}
]}'

# Il nome autore non conta: una risposta priva di marker e successiva alla domanda e umana.
assert_state ready '{"data":[
  {"id":"q1","author":"Maria Rossi","body":"DOMANDE:\nCosa preferisci?\n<!-- cyi:tickets-autopilot:waiting:v1 cycle=1 -->"},
  {"id":"a1","author":"Maria Rossi","body":"Lasciamolo visibile con la scritta Annullato."}
]}'

# Un commento generato dall'autopilot non deve sbloccare il ticket.
assert_state waiting '{"data":[
  {"id":"q1","body":"DOMANDE:\nCosa preferisci?\n<!-- cyi:tickets-autopilot:waiting:v1 cycle=1 -->"},
  {"id":"bot1","body":"Controllo automatico.\n<!-- cyi:tickets-autopilot:resumed:v1 cycle=1 -->"},
  {"id":"q2","body":"DOMANDE:\nServe ancora una scelta.\n<!-- cyi:tickets-autopilot:waiting:v1 cycle=2 -->"}
]}'

assert_state escalated '{"data":[
  {"id":"q1","body":"<!-- cyi:tickets-autopilot:waiting:v1 cycle=1 -->"},
  {"id":"a1","body":"Prima risposta"},
  {"id":"q2","body":"<!-- cyi:tickets-autopilot:waiting:v1 cycle=2 -->"},
  {"id":"a2","body":"Seconda risposta"},
  {"id":"e1","body":"Serve aiuto del team.\n<!-- cyi:tickets-autopilot:escalated:v1 cycle=2 -->"},
  {"id":"a3","body":"Altro commento successivo"}
]}'

# --- tentativi sterili: stessa meccanica delle domande, marcatore diverso ------------------------
# Un solo tentativo non mette da parte niente: il ticket resta lavorabile e ci si riprova.
assert_state ready '{"data":[
  {"id":"s1","body":"Ci ho provato ma non sono riuscito a portarlo a termine.\n<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"}
]}'

assert_state sterile '{"data":[
  {"id":"s1","body":"Ci ho provato.\n<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
  {"id":"s2","body":"Ci ho riprovato senza riuscirci. Lo lascio a una persona del team.\n<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"}
]}'

# La risposta di una persona lo rimette in coda e gli ridà i suoi tentativi: e' l'unico modo di
# sbloccarlo, e non richiede nessun comando.
SBLOCCATO='{"data":[
  {"id":"s1","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
  {"id":"s2","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"},
  {"id":"h1","body":"Ho chiarito la descrizione, riprova pure."}
]}'
assert_state ready "$SBLOCCATO"
assert_field 5 0 "$SBLOCCATO"

# Il commento di una sessione bloccata NON e' una risposta umana: senza marcatore si sbloccherebbe
# da solo e il ticket girerebbe a vuoto per sempre.
assert_state sterile '{"data":[
  {"id":"s1","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
  {"id":"s2","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"},
  {"id":"b1","body":"Non riesco a rendere verdi i test dell area.\n<!-- cyi:tickets-autopilot:blocked:v1 -->"}
]}'

# I tentativi si contano DOPO l'ultima risposta umana, non dall'inizio dei tempi.
DOPO_RISPOSTA='{"data":[
  {"id":"s1","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
  {"id":"s2","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"},
  {"id":"h1","body":"Sistemato, riprova."},
  {"id":"s3","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"}
]}'
assert_state ready "$DOPO_RISPOSTA"
assert_field 5 1 "$DOPO_RISPOSTA"

# La soglia e' un parametro: il driver passa la sua, il censimento usa il default.
assert_state ready '{"data":[
  {"id":"s1","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
  {"id":"s2","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"}
]}' --sterile-max 3

# Una domanda al cliente arrivata dopo vince sul messo-da-parte: e' la richiesta piu' recente.
assert_state waiting '{"data":[
  {"id":"s1","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=1 -->"},
  {"id":"s2","body":"<!-- cyi:tickets-autopilot:sterile:v1 attempt=2 -->"},
  {"id":"h1","body":"Riprova."},
  {"id":"q1","body":"DOMANDE:\nQuale preferisci?\n<!-- cyi:tickets-autopilot:waiting:v1 cycle=1 -->"}
]}'

printf 'OK: clarification-state\n'
