#!/usr/bin/env python3
"""Interroga gli assistenti AI via API e prepara la matrice dei prompt.

Riempie il file che `geo_prompt_matrix.py` aggrega. Non decide niente: registra
cosa ha risposto ogni assistente e quali fonti ha citato, esecuzione per
esecuzione, con la data.

**Le API non sono il prodotto che usano i clienti.** ChatGPT nell'app e il modello
via API hanno recupero e istruzioni diverse: una misura via API indica una
direzione, non riproduce la risposta che vede un cliente. Va scritto nel referto.

Uso:
    geo_assistant_probe.py --template > prompts.json
    geo_assistant_probe.py prompts.json --dry-run          # quante chiamate, nessuna spesa
    geo_assistant_probe.py prompts.json --runs 5 --out runs.json
    geo_assistant_probe.py prompts.json --provider perplexity --provider anthropic

Chiavi lette dall'ambiente e mai stampate: ANTHROPIC_API_KEY, OPENAI_API_KEY,
PERPLEXITY_API_KEY. Con il vault personale: `cyi personal run -- geo_assistant_probe.py prompts.json`.

Solo libreria standard: la skill non ha installazioni, e i tre fornitori si
chiamano allo stesso modo — tre SDK per tre adattatori da venti righe sarebbero
tre dipendenze per nessun vantaggio.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib import error, request
from urllib.parse import urlparse

TIMEOUT = 120
RETRY_STATUS = {429, 500, 502, 503, 529}
MAX_RETRIES = 3

TEMPLATE = {
    'brand': 'NomeBrand',
    'competitors': ['Concorrente A', 'Concorrente B'],
    'locale': 'it',
    'prompts': [
        'la domanda, nelle parole di un cliente vero',
        'miglior <categoria> per <caso d uso>',
        'alternative a <concorrente>',
    ],
}


# --------------------------------------------------------------------------- rete

def post(url: str, headers: dict, payload: dict) -> dict:
    """POST JSON con ritenta sugli stati transitori. Solleva con il corpo dell'errore.

    Il corpo di un errore può contenere l'eco del prompt ma mai la chiave: la
    chiave sta negli header, che non vengono né stampati né riportati.
    """
    body = json.dumps(payload).encode()
    last = None
    for attempt in range(MAX_RETRIES):
        req = request.Request(url, data=body, headers={**headers, 'Content-Type': 'application/json'})
        try:
            with request.urlopen(req, timeout=TIMEOUT) as response:
                return json.loads(response.read().decode())
        except error.HTTPError as exc:
            detail = exc.read().decode(errors='replace')[:300]
            last = f'HTTP {exc.code}: {detail}'
            if exc.code not in RETRY_STATUS:
                raise RuntimeError(last) from None
        except Exception as exc:
            last = f'{type(exc).__name__}: {exc}'
        time.sleep(2 ** attempt)
    raise RuntimeError(last or 'fallito senza dettaglio')


def domain(value: str) -> str:
    try:
        host = urlparse(value).netloc.lower()
    except Exception:
        return ''
    return host[4:] if host.startswith('www.') else host


# ---------------------------------------------------------------- adattatori

def ask_anthropic(prompt: str, model: str) -> dict:
    """Messages API con il server tool di ricerca web.

    Il risultato della ricerca arriva in blocchi `web_search_tool_result`: in caso
    di errore il loro `content` è un oggetto invece di una lista, e indicizzarlo
    come lista fa fallire la raccolta invece di registrare zero fonti.
    """
    key = os.environ.get('ANTHROPIC_API_KEY')
    if not key:
        raise RuntimeError('ANTHROPIC_API_KEY non impostata')
    data = post(
        'https://api.anthropic.com/v1/messages',
        {'x-api-key': key, 'anthropic-version': '2023-06-01'},
        {
            'model': model,
            'max_tokens': 4000,
            'tools': [{'type': 'web_search_20260209', 'name': 'web_search'}],
            'messages': [{'role': 'user', 'content': prompt}],
        },
    )
    text, urls = [], []
    for block in data.get('content', []):
        if block.get('type') == 'text':
            text.append(block.get('text', ''))
            for citation in block.get('citations') or []:
                if citation.get('url'):
                    urls.append(citation['url'])
        elif block.get('type') == 'web_search_tool_result':
            results = block.get('content')
            if isinstance(results, list):
                urls.extend(item.get('url', '') for item in results if isinstance(item, dict))
            # else: blocco di errore (es. max_uses_exceeded), zero fonti e si prosegue
    return {'text': '\n'.join(text), 'urls': urls, 'model': data.get('model', model)}


def ask_openai(prompt: str, model: str) -> dict:
    """Responses API con il tool `web_search`; le fonti stanno nelle annotazioni."""
    key = os.environ.get('OPENAI_API_KEY')
    if not key:
        raise RuntimeError('OPENAI_API_KEY non impostata')
    data = post(
        'https://api.openai.com/v1/responses',
        {'Authorization': f'Bearer {key}'},
        {'model': model, 'tools': [{'type': 'web_search'}], 'input': prompt},
    )
    text, urls = [], []
    for item in data.get('output', []):
        if item.get('type') != 'message':
            continue
        for part in item.get('content', []):
            if part.get('text'):
                text.append(part['text'])
            for note in part.get('annotations') or []:
                if note.get('type') == 'url_citation' and note.get('url'):
                    urls.append(note['url'])
    return {'text': '\n'.join(text), 'urls': urls, 'model': data.get('model', model)}


def ask_perplexity(prompt: str, model: str) -> dict:
    """Sonar: le fonti arrivano già separate in `search_results`."""
    key = os.environ.get('PERPLEXITY_API_KEY')
    if not key:
        raise RuntimeError('PERPLEXITY_API_KEY non impostata')
    data = post(
        'https://api.perplexity.ai/v1/sonar',
        {'Authorization': f'Bearer {key}'},
        {'model': model, 'messages': [{'role': 'user', 'content': prompt}]},
    )
    choices = data.get('choices') or [{}]
    text = (choices[0].get('message') or {}).get('content', '')
    urls = [item.get('url', '') for item in data.get('search_results') or [] if isinstance(item, dict)]
    urls += [item for item in data.get('citations') or [] if isinstance(item, str)]
    return {'text': text, 'urls': urls, 'model': data.get('model', model)}


PROVIDERS = {
    'anthropic': (ask_anthropic, 'claude-opus-5', 'ANTHROPIC_API_KEY'),
    'openai': (ask_openai, 'gpt-6-astra', 'OPENAI_API_KEY'),
    'perplexity': (ask_perplexity, 'sonar-pro', 'PERPLEXITY_API_KEY'),
}


# ------------------------------------------------------------------- lettura

def mentions(text: str, name: str) -> int:
    """Posizione della prima menzione, -1 se assente. Confronto su parola intera."""
    match = re.search(rf'(?<![\w-]){re.escape(name)}(?![\w-])', text, re.I)
    return match.start() if match else -1


def read_answer(text: str, brand: str, competitors: list[str]) -> dict:
    """Chi viene nominato e in che ordine.

    `brand_rank` è la posizione del brand nell'ordine in cui compaiono i nomi nel
    testo, non una classifica dichiarata dall'assistente: le risposte discorsive
    non ne hanno una. È una misura dell'ordine di citazione, e va letta così.
    """
    found = [(position, name) for name, position in
             ((n, mentions(text, n)) for n in [brand, *competitors]) if position >= 0]
    found.sort()
    order = [name for _, name in found]
    return {
        'brand_mentioned': brand in order,
        'brand_rank': order.index(brand) + 1 if brand in order else None,
        'competitors_mentioned': [name for name in order if name != brand],
    }


def collect(config: dict, providers: list[str], runs: int, models: dict,
            delay: float, verbose: bool) -> list[dict]:
    brand = config['brand']
    competitors = config.get('competitors') or []
    locale = config.get('locale', '')
    today = time.strftime('%Y-%m-%d')
    collected = []

    for prompt in config['prompts']:
        for provider in providers:
            ask, default_model, _ = PROVIDERS[provider]
            model = models.get(provider, default_model)
            for run in range(1, runs + 1):
                entry = {'prompt': prompt, 'assistant': provider, 'locale': locale,
                         'run': run, 'date': today, 'model': model,
                         'note': 'via API, non il prodotto consumer'}
                try:
                    answer = ask(prompt, model)
                except Exception as exc:
                    # L'esecuzione fallita resta nel file marcata: cancellarla
                    # farebbe sembrare il campione più pieno di quanto sia.
                    entry.update({'error': str(exc)[:200], 'brand_mentioned': False,
                                  'brand_rank': None, 'competitors_mentioned': [],
                                  'cited_domains': [], 'sentiment': None})
                    print(f'  ERR {provider} run{run}  {str(exc)[:90]}', file=sys.stderr)
                else:
                    entry.update(read_answer(answer['text'], brand, competitors))
                    entry['cited_domains'] = sorted({d for d in (domain(u) for u in answer['urls']) if d})
                    entry['sentiment'] = None  # non dedotto: lo legge una persona
                    entry['answer'] = answer['text'][:1500]
                    if verbose:
                        marca = 'CITATO' if entry['brand_mentioned'] else '  --  '
                        print(f'  {marca} {provider} run{run}  {prompt[:48]}  '
                              f'[{", ".join(entry["cited_domains"][:4])}]')
                collected.append(entry)
                time.sleep(delay)
    return collected


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('config', nargs='?', help='JSON con brand, concorrenti e prompt')
    parser.add_argument('--template', action='store_true', help='stampa lo scheletro e termina')
    parser.add_argument('--provider', action='append', choices=sorted(PROVIDERS),
                        help='ripetibile; senza, tutti quelli con la chiave impostata')
    parser.add_argument('--runs', type=int, default=3,
                        help='esecuzioni per prompt (minimo 3: sotto non si dichiara una frequenza)')
    parser.add_argument('--model', action='append', default=[], metavar='PROVIDER=MODELLO')
    parser.add_argument('--delay', type=float, default=1.0, help='pausa fra le chiamate, in secondi')
    parser.add_argument('--out', default='runs.json')
    parser.add_argument('--dry-run', action='store_true',
                        help='conta le chiamate e controlla le chiavi, senza spendere')
    parser.add_argument('--quiet', action='store_true')
    args = parser.parse_args()

    if args.template:
        print(json.dumps(TEMPLATE, indent=2, ensure_ascii=False))
        return 0
    if not args.config:
        parser.error('serve il file di configurazione, oppure --template')

    config = json.loads(Path(args.config).read_text())
    for required in ('brand', 'prompts'):
        if not config.get(required):
            print(f'errore: manca `{required}` nel file di configurazione', file=sys.stderr)
            return 1

    models = {}
    for pair in args.model:
        name, _, value = pair.partition('=')
        if name not in PROVIDERS:
            parser.error(f'fornitore sconosciuto in --model: {name}')
        models[name] = value

    chosen = args.provider or [name for name, (_, _, var) in PROVIDERS.items()
                               if os.environ.get(var)]
    if not chosen:
        print('errore: nessuna chiave impostata. Con il vault personale: '
              '`cyi personal run -- geo_assistant_probe.py ...`', file=sys.stderr)
        return 1
    missing = [name for name in chosen if not os.environ.get(PROVIDERS[name][2])]
    if missing:
        print(f'errore: chiave mancante per {", ".join(missing)}', file=sys.stderr)
        return 1

    calls = len(config['prompts']) * len(chosen) * args.runs
    print(f'{len(config["prompts"])} prompt × {len(chosen)} assistenti × {args.runs} esecuzioni '
          f'= {calls} chiamate')
    print(f'assistenti: {", ".join(chosen)}')
    if args.runs < 3:
        print(f'attenzione: con {args.runs} esecuzioni per prompt il tasso non è dichiarabile; '
              'lo strumento di aggregazione si rifiuterà di calcolarlo')
    if args.dry_run:
        print('--dry-run: nessuna chiamata eseguita, nessuna spesa')
        return 0

    runs = collect(config, chosen, args.runs, models, args.delay, not args.quiet)
    payload = {
        'brand': config['brand'],
        'competitors': config.get('competitors') or [],
        'measured_on': time.strftime('%Y-%m-%d'),
        'runs': runs,
    }
    Path(args.out).write_text(json.dumps(payload, indent=1, ensure_ascii=False))
    valide = sum(1 for entry in runs if 'error' not in entry)
    print(f'\nscritto {args.out}: {valide} esecuzioni valide su {len(runs)}')
    print(f'ora aggrega: geo_prompt_matrix.py {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
