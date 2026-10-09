#!/usr/bin/env python3
"""Aggrega le esecuzioni di una matrice di prompt su assistenti AI.

Non interroga nessun assistente: legge le esecuzioni registrate a mano o da un
browser guidato, e calcola le tre misure che contano — tasso di menzione, share
of voice contro i concorrenti, domini citati. Rifiuta di dichiarare una
frequenza sotto le 3 esecuzioni, perche' con una sola si sta misurando il
rumore: le risposte variano fra un'esecuzione e l'altra.

Uso:
    geo_prompt_matrix.py --template > runs.json    # scheletro da riempire
    geo_prompt_matrix.py runs.json                 # tabelle
    geo_prompt_matrix.py runs.json --json out.json # aggregati in JSON

Formato di una esecuzione (chiavi obbligatorie in grassetto nel template):
    prompt, assistant, locale, brand_mentioned, brand_rank, competitors_mentioned,
    cited_domains, sentiment, date

Solo libreria standard.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse

MIN_RUNS = 3
REQUIRED = {'prompt', 'assistant', 'brand_mentioned'}
SENTIMENTS = {'positive', 'neutral', 'negative', None, ''}

TEMPLATE = {
    'brand': 'NomeBrand',
    'competitors': ['Concorrente A', 'Concorrente B'],
    'measured_on': 'YYYY-MM-DD',
    'runs': [
        {
            'prompt': 'la domanda, nelle parole di un cliente vero',
            'assistant': 'chatgpt',
            'locale': 'it',
            'run': 1,
            'brand_mentioned': False,
            'brand_rank': None,
            'competitors_mentioned': ['Concorrente A'],
            'cited_domains': ['reddit.com', 'example.com'],
            'sentiment': 'neutral',
            'date': 'YYYY-MM-DD',
            'note': 'sessione non autenticata',
        }
    ],
}


def domain(value: str) -> str:
    """Accetta sia un dominio sia una URL intera: normalizza a dominio nudo."""
    value = value.strip().lower()
    if '://' in value:
        value = urlparse(value).netloc
    return value[4:] if value.startswith('www.') else value


def validate(payload: dict) -> list[str]:
    problems = []
    if not payload.get('brand'):
        problems.append('manca `brand`: senza, share of voice e tasso di menzione non hanno soggetto')
    runs = payload.get('runs') or []
    if not runs:
        problems.append('nessuna esecuzione in `runs`')
    for index, run in enumerate(runs):
        missing = REQUIRED - set(run)
        if missing:
            problems.append(f'esecuzione {index}: mancano {", ".join(sorted(missing))}')
        if run.get('sentiment') not in SENTIMENTS:
            problems.append(f'esecuzione {index}: sentiment "{run.get("sentiment")}" non riconosciuto')
        if run.get('brand_mentioned') and run.get('brand_rank') in (None, ''):
            problems.append(f'esecuzione {index}: citata ma senza `brand_rank`')
    return problems


def aggregate(payload: dict) -> dict:
    brand = payload.get('brand', '')
    competitors = payload.get('competitors') or []
    runs = payload.get('runs') or []

    by_key: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
    for run in runs:
        by_key[(run.get('prompt', ''), run.get('assistant', ''),
                run.get('locale', ''))].append(run)

    prompts = []
    for (prompt, assistant, locale), group in sorted(by_key.items()):
        hits = [run for run in group if run.get('brand_mentioned')]
        ranks = [run['brand_rank'] for run in hits
                 if isinstance(run.get('brand_rank'), (int, float))]
        prompts.append({
            'prompt': prompt,
            'assistant': assistant,
            'locale': locale,
            'runs': len(group),
            'mentions': len(hits),
            # Sotto MIN_RUNS il tasso non viene dichiarato: sarebbe un numero senza campione.
            'mention_rate': round(len(hits) / len(group), 3) if len(group) >= MIN_RUNS else None,
            'undersampled': len(group) < MIN_RUNS,
            'avg_rank': round(sum(ranks) / len(ranks), 2) if ranks else None,
            'competitors_seen': sorted({name for run in group
                                        for name in (run.get('competitors_mentioned') or [])}),
        })

    brand_hits = sum(1 for run in runs if run.get('brand_mentioned'))
    voice = Counter()
    voice[brand] = brand_hits
    for run in runs:
        for name in (run.get('competitors_mentioned') or []):
            voice[name] += 1
    total_voice = sum(voice.values())

    domains = Counter()
    for run in runs:
        for entry in (run.get('cited_domains') or []):
            domains[domain(entry)] += 1

    sentiment = Counter(run.get('sentiment') or 'non registrato'
                        for run in runs if run.get('brand_mentioned'))

    by_assistant = defaultdict(lambda: {'runs': 0, 'mentions': 0})
    for run in runs:
        bucket = by_assistant[run.get('assistant', '')]
        bucket['runs'] += 1
        bucket['mentions'] += 1 if run.get('brand_mentioned') else 0
    for bucket in by_assistant.values():
        bucket['mention_rate'] = (round(bucket['mentions'] / bucket['runs'], 3)
                                  if bucket['runs'] >= MIN_RUNS else None)

    return {
        'brand': brand,
        'measured_on': payload.get('measured_on'),
        'total_runs': len(runs),
        'distinct_prompts': len({run.get('prompt') for run in runs}),
        'overall_mention_rate': (round(brand_hits / len(runs), 3)
                                 if len(runs) >= MIN_RUNS else None),
        'share_of_voice': {name: round(count / total_voice, 3)
                           for name, count in voice.most_common()} if total_voice else {},
        'by_assistant': dict(by_assistant),
        'prompts': prompts,
        # Una coppia prompt+assistente, non il solo prompt: lo stesso prompt puo'
        # essere invisibile su un assistente e citato su un altro, e l'azione
        # da intraprendere e' diversa nei due casi.
        'zero_mention_pairs': [
            {'prompt': item['prompt'], 'assistant': item['assistant'],
             'locale': item['locale'], 'runs': item['runs']}
            for item in prompts if item['mentions'] == 0],
        'invisible_prompts': sorted({item['prompt'] for item in prompts}
                                    - {item['prompt'] for item in prompts
                                       if item['mentions'] > 0}),
        'cited_domains': domains.most_common(30),
        'sentiment_when_mentioned': dict(sentiment),
        'undersampled_prompts': sorted({item['prompt'] for item in prompts
                                        if item['undersampled']}),
        'competitors_declared': competitors,
    }


def show(result: dict, problems: list[str]) -> None:
    print(f"\nMatrice prompt — {result['brand']}   ({result.get('measured_on') or 'data non dichiarata'})")
    print(f"  {result['total_runs']} esecuzioni su {result['distinct_prompts']} prompt distinti")
    rate = result['overall_mention_rate']
    print(f"  tasso di menzione complessivo: "
          f"{f'{rate:.1%}' if rate is not None else f'non dichiarabile (<{MIN_RUNS} esecuzioni)'}")

    if result['share_of_voice']:
        print('\n== share of voice ==')
        for name, share in result['share_of_voice'].items():
            marker = ' <- brand' if name == result['brand'] else ''
            bar = '#' * int(round(share * 40))
            print(f"  {name:<28} {share:>6.1%} {bar}{marker}")

    print('\n== per assistente ==')
    for assistant, bucket in sorted(result['by_assistant'].items()):
        value = bucket['mention_rate']
        shown = f"{value:.1%}" if value is not None else f'n<{MIN_RUNS}'
        print(f"  {assistant:<20} {bucket['mentions']}/{bucket['runs']}   {shown}")

    print('\n== prompt ==')
    for item in result['prompts']:
        value = item['mention_rate']
        shown = f"{value:.0%}" if value is not None else f'n<{MIN_RUNS}'
        rank = f"  rank medio {item['avg_rank']}" if item['avg_rank'] else ''
        print(f"  [{item['assistant']}/{item['locale'] or '-'}] "
              f"{item['mentions']}/{item['runs']} {shown}{rank}")
        print(f"      {item['prompt'][:96]}")
        if item['competitors_seen']:
            print(f"      concorrenti: {', '.join(item['competitors_seen'])}")

    if result['invisible_prompts']:
        print('\n== prompt dove il brand non compare mai, su nessun assistente ==')
        for prompt in result['invisible_prompts']:
            print(f"  - {prompt[:100]}")

    if result['zero_mention_pairs']:
        print('\n== zero menzioni, per assistente ==')
        for pair in result['zero_mention_pairs']:
            print(f"  [{pair['assistant']}/{pair['locale'] or '-'}] "
                  f"{pair['runs']} esecuzioni  {pair['prompt'][:80]}")

    if result['cited_domains']:
        print('\n== domini citati (da qui pesca il recupero) ==')
        for name, count in result['cited_domains']:
            print(f"  {count:>4}x  {name}")

    if result['sentiment_when_mentioned']:
        print('\n== tono quando il brand compare ==')
        for label, count in result['sentiment_when_mentioned'].items():
            print(f"  {label}: {count}")

    if result['undersampled_prompts']:
        print(f"\n== campione insufficiente (<{MIN_RUNS} esecuzioni) ==")
        print('  Questi prompt non hanno un tasso dichiarabile. Rieseguirli prima di citarli.')
        for prompt in result['undersampled_prompts']:
            print(f"  - {prompt[:100]}")

    if problems:
        print('\n== problemi nei dati ==')
        for problem in problems:
            print(f"  - {problem}")
    print()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('runs', nargs='?', help='file JSON con le esecuzioni registrate')
    parser.add_argument('--template', action='store_true',
                        help='stampa uno scheletro da riempire e termina')
    parser.add_argument('--json', dest='json_out', help='scrive gli aggregati in un file')
    parser.add_argument('--quiet', action='store_true', help='solo JSON, nessuna tabella')
    args = parser.parse_args()

    if args.template:
        print(json.dumps(TEMPLATE, indent=2, ensure_ascii=False))
        return 0
    if not args.runs:
        parser.error('serve il file delle esecuzioni, oppure --template')

    payload = json.loads(Path(args.runs).read_text())
    problems = validate(payload)
    if not payload.get('runs'):
        for problem in problems:
            print(f"errore: {problem}", file=sys.stderr)
        return 1

    result = aggregate(payload)
    result['data_problems'] = problems

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(result, indent=2, ensure_ascii=False))
        if not args.quiet:
            print(f"\nJSON scritto in {args.json_out}")
    if not args.quiet:
        show(result, problems)
    return 0


if __name__ == '__main__':
    sys.exit(main())
