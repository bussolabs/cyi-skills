#!/usr/bin/env python3
"""Raccolta deterministica dei fatti di visibilità AI di un sito.

Acquisisce e normalizza. Non diagnostica, non assegna severità, non crea ticket:
quelle restano decisioni della skill e della revisione umana. Lo script dice
"GPTBot riceve 403" e "questa pagina serve 40 parole e ne rende 890", mai
"problema critico".

Tre blocchi di fatti:
  robots   decisione di robots.txt per ogni crawler AI noto, per funzione
  probes   risposta reale del sito interrogato con lo User-Agent di quel crawler
  pages    segnali di citabilità nell'HTML servito, e il delta col DOM renderizzato

Uso:
    geo_access_report.py https://example.com
    geo_access_report.py https://example.com --max-pages 12 --json out.json
    geo_access_report.py https://example.com --rendered       # richiede Chrome
    geo_access_report.py --urls urls.txt                      # elenco esplicito

Solo libreria standard. Tutte le richieste sono GET di sola lettura.
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib import request, error
from urllib.parse import urljoin, urlparse, urldefrag

TIMEOUT = 20
DEFAULT_MAX_PAGES = 10
PROBE_DELAY = 0.4

# Lo User-Agent di controllo. Serve a distinguere "il sito è giù" da "il sito
# blocca quel bot": senza il controllo un 403 non dimostra niente.
BASELINE_UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
               '(KHTML, like Gecko) Chrome/131.0.6778.85 Safari/537.36')

# Ogni voce: token di robots.txt, User-Agent completo per la sonda, funzione.
# 'retrieval' produce citazioni; 'training' no. La distinzione è il punto.
# 'directive' non scarica pagine: è un token di controllo, non si sonda.
CRAWLERS = [
    ('OAI-SearchBot', 'Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)', 'retrieval', 'OpenAI — indice di ricerca di ChatGPT'),
    ('ChatGPT-User', 'Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)', 'retrieval', 'OpenAI — fetch avviata dall utente'),
    ('Claude-SearchBot', 'Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com/searchbot)', 'retrieval', 'Anthropic — indice di ricerca'),
    ('Claude-User', 'Mozilla/5.0 (compatible; Claude-User/1.0; +https://www.anthropic.com/claude-user)', 'retrieval', 'Anthropic — fetch avviata dall utente'),
    ('PerplexityBot', 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', 'retrieval', 'Perplexity — indice'),
    ('Perplexity-User', 'Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)', 'retrieval', 'Perplexity — fetch avviata dall utente'),
    ('Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'retrieval', 'Google — ricerca, AI Overviews e AI Mode'),
    ('bingbot', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'retrieval', 'Microsoft — Bing e Copilot'),
    ('Applebot', 'Mozilla/5.0 (compatible; Applebot/0.1; +http://www.apple.com/go/applebot)', 'retrieval', 'Apple — Siri e Spotlight'),
    ('DuckAssistBot', 'Mozilla/5.0 (compatible; DuckAssistBot/1.0; +https://duckduckgo.com/duckassistbot)', 'retrieval', 'DuckDuckGo — risposte assistite'),
    ('MistralAI-User', 'Mozilla/5.0 (compatible; MistralAI-User/1.0; +https://mistral.ai)', 'retrieval', 'Mistral — fetch avviata dall utente'),
    ('GPTBot', 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'training', 'OpenAI — addestramento'),
    ('ClaudeBot', 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'training', 'Anthropic — addestramento'),
    ('CCBot', 'CCBot/2.0 (https://commoncrawl.org/faq/)', 'training', 'Common Crawl — usato da chiunque'),
    ('meta-externalagent', 'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)', 'training', 'Meta — addestramento'),
    ('Amazonbot', 'Mozilla/5.0 (compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot)', 'training', 'Amazon'),
    ('Bytespider', 'Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)', 'training', 'ByteDance'),
    ('Google-Extended', None, 'directive', 'Google — token di controllo su Gemini; NON influenza le AI Overviews'),
    ('Applebot-Extended', None, 'directive', 'Apple — token di controllo sull addestramento'),
    ('cohere-training-data-crawler', None, 'training', 'Cohere — addestramento'),
]

# Firme di una challenge interattiva servita al posto della pagina.
CHALLENGE_MARKS = ('just a moment', '_cf_chl', 'cf-browser-verification',
                   'checking your browser', 'attention required',
                   'enable javascript and cookies to continue', 'ddos-guard')

QUESTION_START = re.compile(
    r'^(come|cosa|che cos|quando|perch|chi\b|quale|quali|dove|quanto|quanta|quanti|quante|'
    r'why|how|what|when|who|which|where|is |are |does |do |can |should )',
    re.I)

CURRENCY = re.compile(r'[€$£]\s?\d|\d[\d.,]*\s?(?:€|\$|£|eur|usd|%)', re.I)
NUMBER = re.compile(r'\b\d[\d.,]*\b')
DATE_LIKE = re.compile(
    r'\b(20\d{2}|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|'
    r'ottobre|novembre|dicembre|january|february|march|april|may|june|july|august|'
    r'september|october|november|december)\b', re.I)

SKIP_EXT = {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.svg', '.ico', '.pdf',
            '.zip', '.gz', '.mp4', '.webm', '.mp3', '.css', '.js', '.json', '.xml',
            '.txt', '.rss', '.woff', '.woff2'}


# --------------------------------------------------------------------------- rete

def fetch(url: str, ua: str = BASELINE_UA, follow: bool = True) -> dict:
    """GET di sola lettura. Non solleva: il fallimento è un fatto da riportare."""
    headers = {'User-Agent': ua, 'Accept': 'text/html,application/xhtml+xml,*/*'}
    req = request.Request(url, headers=headers)

    opener = request.build_opener() if follow else request.build_opener(_NoRedirect)
    started = time.monotonic()
    try:
        with opener.open(req, timeout=TIMEOUT) as response:
            raw = response.read()
            return _wrap(url, response.status, dict(response.headers), raw, started,
                         final_url=response.geturl())
    except error.HTTPError as exc:
        raw = b''
        try:
            raw = exc.read()
        except Exception:
            pass
        return _wrap(url, exc.code, dict(exc.headers or {}), raw, started)
    except Exception as exc:
        return {'url': url, 'status': None, 'error': type(exc).__name__,
                'headers': {}, 'body': '', 'bytes': 0,
                'elapsed_ms': int((time.monotonic() - started) * 1000)}


class _NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _wrap(url, status, headers, raw, started, final_url=None) -> dict:
    if headers.get('Content-Encoding', '').lower() == 'gzip':
        try:
            raw = gzip.decompress(raw)
        except Exception:
            pass
    charset = 'utf-8'
    ctype = headers.get('Content-Type', '')
    if 'charset=' in ctype:
        charset = ctype.split('charset=')[-1].split(';')[0].strip() or 'utf-8'
    try:
        body = raw.decode(charset, errors='replace')
    except LookupError:
        body = raw.decode('utf-8', errors='replace')
    return {'url': url, 'final_url': final_url or url, 'status': status,
            'headers': {k.lower(): v for k, v in headers.items()},
            'body': body, 'bytes': len(raw),
            'elapsed_ms': int((time.monotonic() - started) * 1000)}


# ------------------------------------------------------------------------ robots

def parse_robots(text: str) -> dict:
    """Gruppi di robots.txt, uniti per token di User-agent.

    Righe User-agent consecutive condividono le regole che seguono. Gruppi
    separati con lo stesso token si sommano, come prevede lo standard.
    """
    groups: dict[str, list[tuple[str, str]]] = {}
    current: list[str] = []
    expecting_agent = True
    for raw_line in text.splitlines():
        line = raw_line.split('#', 1)[0].strip()
        if not line or ':' not in line:
            continue
        field, _, value = line.partition(':')
        field = field.strip().lower()
        value = value.strip()
        if field == 'user-agent':
            if not expecting_agent:
                current = []
                expecting_agent = True
            current.append(value.lower())
            groups.setdefault(value.lower(), [])
        elif field in ('allow', 'disallow') and current:
            expecting_agent = False
            for agent in current:
                groups[agent].append((field, value))
    return groups


def _rule_regex(pattern: str) -> re.Pattern:
    anchored = pattern.endswith('$')
    body = pattern[:-1] if anchored else pattern
    parts = [re.escape(chunk) for chunk in body.split('*')]
    return re.compile('^' + '.*'.join(parts) + ('$' if anchored else ''))


def robots_decision(groups: dict, agent: str, path: str = '/') -> dict:
    """Decisione per un agente su un percorso, con la regola che l'ha prodotta.

    Il gruppo più specifico vince e **sostituisce** `*`, non si somma a esso.
    Dentro il gruppo vince la regola con il match più lungo; a parità, Allow.
    """
    lowered = agent.lower()
    candidates = [token for token in groups
                  if token != '*' and lowered.startswith(token)]
    token = max(candidates, key=len) if candidates else ('*' if '*' in groups else None)
    if token is None:
        return {'allowed': True, 'matched_group': None, 'matched_rule': None}

    best = None
    for kind, pattern in groups[token]:
        if pattern == '':
            # `Disallow:` vuoto significa "consenti tutto", e non compete in lunghezza.
            if kind == 'disallow' and best is None:
                best = (0, 'allow', '')
            continue
        if _rule_regex(pattern).match(path):
            weight = len(pattern)
            if best is None or weight > best[0] or (weight == best[0] and kind == 'allow'):
                best = (weight, kind, pattern)
    if best is None:
        return {'allowed': True, 'matched_group': token, 'matched_rule': None}
    return {'allowed': best[1] == 'allow', 'matched_group': token,
            'matched_rule': f'{best[1].title()}: {best[2]}' if best[2] else 'Disallow: (vuoto)'}


# ------------------------------------------------------------------------ parsing

class PageParser(HTMLParser):
    """Blocchi di testo, heading, JSON-LD e meta. Ignora script, style e template."""

    MUTE = {'script', 'style', 'noscript', 'template', 'svg'}
    BLOCKS = {'h1', 'h2', 'h3', 'h4', 'p', 'li', 'td', 'dd', 'blockquote'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[tuple[str, str]] = []
        self.jsonld: list[dict] = []
        self.meta: dict[str, str] = {}
        self.links = 0
        self.stack: list[str] = []
        self._buffer: list[str] = []
        self._block: str | None = None
        self._in_ld = False
        self._ld_buffer: list[str] = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.stack.append(tag)
        if tag == 'script' and (attrs.get('type') or '').lower() == 'application/ld+json':
            self._in_ld = True
            self._ld_buffer = []
        elif tag == 'meta':
            key = (attrs.get('property') or attrs.get('name') or '').lower()
            if key:
                self.meta[key] = attrs.get('content', '')
        elif tag == 'a' and attrs.get('href'):
            self.links += 1
        elif tag in self.BLOCKS:
            self._flush()
            self._block = tag

    def handle_endtag(self, tag):
        if tag == 'script' and self._in_ld:
            self._in_ld = False
            raw = ''.join(self._ld_buffer).strip()
            try:
                self.jsonld.append({'valid': True, 'data': json.loads(raw)})
            except Exception as exc:
                self.jsonld.append({'valid': False, 'error': str(exc)[:120]})
        if tag in self.BLOCKS:
            self._flush()
        while self.stack and self.stack.pop() != tag:
            continue

    def handle_data(self, data):
        if self._in_ld:
            self._ld_buffer.append(data)
            return
        if any(muted in self.stack for muted in self.MUTE):
            return
        self._buffer.append(data)

    def _flush(self):
        text = re.sub(r'\s+', ' ', ''.join(self._buffer)).strip()
        self._buffer = []
        if text:
            self.blocks.append((self._block or 'text', text))
        self._block = None

    def close(self):
        super().close()
        self._flush()


def jsonld_types(entries: list[dict]) -> list[str]:
    """Tipi dichiarati, anche annidati in @graph o in liste."""
    found: list[str] = []

    def walk(node):
        if isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, dict):
            value = node.get('@type')
            if isinstance(value, str):
                found.append(value)
            elif isinstance(value, list):
                found.extend(str(item) for item in value)
            for key in ('@graph', 'mainEntity', 'itemListElement', 'hasPart'):
                if key in node:
                    walk(node[key])

    for entry in entries:
        if entry.get('valid'):
            walk(entry.get('data'))
    return sorted(set(found))


def jsonld_find(entries: list[dict], wanted: str) -> dict | None:
    result = None

    def walk(node):
        nonlocal result
        if result is not None:
            return
        if isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, dict):
            value = node.get('@type')
            types = [value] if isinstance(value, str) else (value or [])
            if any(str(t).lower() == wanted.lower() for t in types):
                result = node
                return
            for item in node.values():
                if isinstance(item, (dict, list)):
                    walk(item)

    for entry in entries:
        if entry.get('valid'):
            walk(entry.get('data'))
    return result


def citability(html: str) -> dict:
    """Segnali di citabilità nell'HTML dato. Conta, non giudica."""
    parser = PageParser()
    try:
        parser.feed(html)
        parser.close()
    except Exception:
        pass

    headings = [(tag, text) for tag, text in parser.blocks if tag in ('h1', 'h2', 'h3', 'h4')]
    paragraphs = [text for tag, text in parser.blocks if tag in ('p', 'li')]
    text = ' '.join(text for _, text in parser.blocks)
    words = len(text.split())

    # Parole prima del primo h2: quanto preambolo c'è prima che il documento
    # cominci a rispondere.
    lead = 0
    for tag, block in parser.blocks:
        if tag == 'h2':
            break
        if tag in ('p', 'li'):
            lead += len(block.split())

    org = jsonld_find(parser.jsonld, 'Organization')
    same_as = []
    if org:
        raw = org.get('sameAs')
        same_as = [raw] if isinstance(raw, str) else list(raw or [])

    question_headings = [text for _, text in headings
                         if text.endswith('?') or QUESTION_START.match(text)]

    return {
        'words': words,
        'h1': [text for tag, text in headings if tag == 'h1'],
        'headings': len(headings),
        'question_headings': question_headings,
        'lead_words': lead,
        'paragraphs': len(paragraphs),
        'first_paragraph_words': len(paragraphs[0].split()) if paragraphs else 0,
        'links': parser.links,
        'jsonld_types': jsonld_types(parser.jsonld),
        'jsonld_invalid': [entry.get('error') for entry in parser.jsonld
                           if not entry.get('valid')],
        'organization_name': (org or {}).get('name'),
        'same_as': same_as,
        'og_site_name': parser.meta.get('og:site_name'),
        'meta_description': parser.meta.get('description'),
        'numbers_served': len(NUMBER.findall(text)),
        'currency_mentions': len(CURRENCY.findall(text)),
        'date_mentions': len(DATE_LIKE.findall(text)),
    }


# --------------------------------------------------------------------- rendering

def find_chrome() -> str | None:
    candidates = [
        'google-chrome', 'chromium', 'chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ]
    for candidate in candidates:
        resolved = shutil.which(candidate) if '/' not in candidate else (
            candidate if Path(candidate).exists() else None)
        if resolved:
            return resolved
    return None


RENDER_TIMEOUT = 30


def render(url: str, chrome: str) -> str | None:
    """DOM dopo l'esecuzione del JS, via --dump-dom. None se il rendering fallisce.

    Chrome headless su macOS scrive il dump e poi **non termina**: aspettarne
    l'uscita significa aspettare il timeout a ogni pagina. Qui si scrive su file,
    si aspetta che il DOM sia completo e si chiude il processo, senza dipendere
    dal fatto che esca da solo. Stessa meccanica di `seo_site_report.py`.
    """
    with tempfile.TemporaryDirectory() as workdir:
        dump = Path(workdir) / 'dom.html'
        process = None
        try:
            with open(dump, 'w') as out:
                process = subprocess.Popen(
                    [chrome, '--headless=new', '--disable-gpu', '--no-sandbox',
                     '--no-first-run', '--no-default-browser-check',
                     '--disable-background-networking', '--disable-extensions',
                     f'--user-data-dir={workdir}/profile',
                     '--virtual-time-budget=8000', '--dump-dom', url],
                    stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL,
                )
                deadline = time.monotonic() + RENDER_TIMEOUT
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        break
                    if dump.exists() and dump.stat().st_size > 0:
                        tail = dump.read_text(errors='replace')[-200:].lower()
                        if '</html>' in tail:
                            break
                    time.sleep(0.25)
            html = dump.read_text(errors='replace')
            return html if '</html>' in html.lower() else None
        except Exception:
            return None
        finally:
            if process and process.poll() is None:
                process.kill()
                try:
                    process.wait(timeout=5)
                except Exception:
                    pass


# ------------------------------------------------------------------------ sonde

def looks_like_challenge(response: dict) -> bool:
    if response.get('headers', {}).get('cf-mitigated'):
        return True
    body = (response.get('body') or '')[:4000].lower()
    return any(mark in body for mark in CHALLENGE_MARKS)


def probe(urls: list[str], groups: dict) -> list[dict]:
    """Interroga il sito con lo User-Agent di ogni crawler sondabile.

    È l'unico controllo che vede un WAF: robots.txt può consentire tutto mentre
    una regola gestita risponde 403 a monte.
    """
    baseline: dict[str, dict] = {}
    for url in urls:
        baseline[url] = fetch(url)
        time.sleep(PROBE_DELAY)

    results = []
    for token, ua, function, who in CRAWLERS:
        if ua is None:
            continue
        per_url = []
        for url in urls:
            response = fetch(url, ua=ua)
            control = baseline[url]
            ratio = None
            if control.get('bytes') and response.get('bytes') is not None:
                ratio = round(response['bytes'] / control['bytes'], 3)
            path = urlparse(url).path or '/'
            per_url.append({
                'url': url,
                'status': response.get('status'),
                'control_status': control.get('status'),
                'bytes': response.get('bytes'),
                'control_bytes': control.get('bytes'),
                'length_ratio': ratio,
                'challenge': looks_like_challenge(response),
                'error': response.get('error'),
                'robots_allowed': robots_decision(groups, token, path)['allowed'],
            })
            time.sleep(PROBE_DELAY)
        blocked = [item for item in per_url
                   if item['challenge']
                   or (item['status'] in (401, 403, 405, 418, 429, 503)
                       and item['control_status'] == 200)]
        results.append({
            'agent': token, 'function': function, 'who': who,
            'urls_probed': len(per_url), 'urls_blocked': len(blocked),
            'detail': per_url,
        })
    return results


# ------------------------------------------------------------------------ sitemap

def sitemap_urls(root: str, limit: int) -> list[str]:
    found: list[str] = []
    for candidate in ('sitemap.xml', 'sitemap_index.xml'):
        response = fetch(urljoin(root, '/' + candidate))
        if response.get('status') != 200:
            continue
        locs = re.findall(r'<loc>\s*([^<\s]+)\s*</loc>', response['body'])
        for loc in locs:
            if loc.endswith('.xml'):
                nested = fetch(loc)
                if nested.get('status') == 200:
                    locs_inner = re.findall(r'<loc>\s*([^<\s]+)\s*</loc>', nested['body'])
                    found.extend(locs_inner)
            else:
                found.append(loc)
        if found:
            break
    clean = []
    for url in found:
        url = urldefrag(url)[0]
        if Path(urlparse(url).path).suffix.lower() in SKIP_EXT:
            continue
        if url not in clean:
            clean.append(url)
    return clean[:limit]


# ------------------------------------------------------------------------- report

def build(root: str, urls: list[str], max_pages: int, do_render: bool) -> dict:
    report: dict = {'root': root, 'generated_at': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
                    'notes': []}

    robots_response = fetch(urljoin(root, '/robots.txt'))
    groups = parse_robots(robots_response['body']) if robots_response.get('status') == 200 else {}
    report['robots'] = {
        'status': robots_response.get('status'),
        'content_type': robots_response.get('headers', {}).get('content-type'),
        'sitemap_declared': bool(re.search(r'(?im)^\s*sitemap:', robots_response.get('body', ''))),
        'groups_declared': sorted(groups),
        'retrieval': {}, 'training': {}, 'directive': {},
    }
    if robots_response.get('status') != 200:
        report['notes'].append(
            f"robots.txt non disponibile (status {robots_response.get('status')}): "
            'nessuna direttiva, tutti i crawler sono implicitamente ammessi')
    for token, _, function, who in CRAWLERS:
        decision = robots_decision(groups, token, '/')
        report['robots'][function][token] = {'who': who, **decision}

    if not urls:
        urls = sitemap_urls(root, max_pages)
        if not urls:
            urls = [root]
            report['notes'].append(
                'nessuna sitemap raggiungibile: sondata la sola URL di partenza')

    probe_sample = urls[:6]
    report['probe_sample'] = probe_sample
    report['probes'] = probe(probe_sample, groups)

    llms = fetch(urljoin(root, '/llms.txt'))
    report['llms_txt'] = {'status': llms.get('status'), 'bytes': llms.get('bytes')}
    if llms.get('status') == 200:
        body = llms['body']
        report['llms_txt'].update({
            'has_h1': bool(re.search(r'(?m)^#\s+\S', body)),
            'links': len(re.findall(r'\]\((https?://[^)]+)\)', body)),
            'wellformed': bool(re.search(r'(?m)^#\s+\S', body))
                          and len(re.findall(r'\]\((https?://[^)]+)\)', body)) > 0,
        })

    chrome = find_chrome() if do_render else None
    if do_render and not chrome:
        report['notes'].append('Chrome non trovato: delta servito/renderizzato non misurato')

    report['pages'] = {}
    for url in urls:
        response = fetch(url)
        if response.get('status') != 200:
            report['pages'][url] = {'status': response.get('status'),
                                    'error': response.get('error')}
            continue
        entry = {'status': 200, 'citability': citability(response['body'])}
        if chrome:
            dom = render(url, chrome)
            if dom:
                rendered = citability(dom)
                served_words = entry['citability']['words'] or 0
                entry['rendered'] = {
                    'words': rendered['words'],
                    'jsonld_types': rendered['jsonld_types'],
                    'served_word_ratio': round(served_words / rendered['words'], 3)
                                         if rendered['words'] else None,
                    'jsonld_only_after_js': sorted(
                        set(rendered['jsonld_types']) - set(entry['citability']['jsonld_types'])),
                }
            else:
                entry['rendered'] = {'error': 'render fallito'}
        report['pages'][url] = entry

    names = {page['citability'].get('organization_name')
             for page in report['pages'].values()
             if page.get('citability') and page['citability'].get('organization_name')}
    names |= {page['citability'].get('og_site_name')
              for page in report['pages'].values()
              if page.get('citability') and page['citability'].get('og_site_name')}
    report['entity'] = {
        'names_declared': sorted(n for n in names if n),
        'consistent': len({n.strip().lower() for n in names if n}) <= 1,
        'same_as': sorted({link for page in report['pages'].values()
                           if page.get('citability')
                           for link in page['citability'].get('same_as', [])}),
    }
    return report


def show(report: dict) -> None:
    print(f"\nGEO access report — {report['root']}   ({report['generated_at']})")

    print('\n== robots.txt ==')
    print(f"  status {report['robots']['status']}   "
          f"gruppi: {', '.join(report['robots']['groups_declared']) or 'nessuno'}")
    for function, label in (('retrieval', 'RECUPERO (produce citazioni)'),
                            ('training', 'ADDESTRAMENTO'),
                            ('directive', 'DIRETTIVE (non scaricano pagine)')):
        print(f"  -- {label}")
        for token, data in report['robots'][function].items():
            mark = 'consentito' if data['allowed'] else 'BLOCCATO'
            rule = f"  [{data['matched_rule']}]" if data.get('matched_rule') else ''
            print(f"     {token:<30} {mark}{rule}")

    print('\n== sonde live (User-Agent reale) ==')
    print(f"  campione: {len(report.get('probe_sample', []))} URL")
    for item in report['probes']:
        state = 'ok' if item['urls_blocked'] == 0 else f"BLOCCATO su {item['urls_blocked']}/{item['urls_probed']}"
        print(f"  {item['agent']:<30} {item['function']:<10} {state}")
        for detail in item['detail']:
            if detail['challenge'] or (detail['status'] != detail['control_status']):
                print(f"      {detail['url']}  status {detail['status']} "
                      f"(controllo {detail['control_status']})"
                      f"{'  challenge' if detail['challenge'] else ''}")

    llms = report['llms_txt']
    print('\n== llms.txt ==')
    if llms['status'] != 200:
        print(f"  assente (status {llms['status']}) — informativo, non un difetto")
    else:
        print(f"  presente, {llms['bytes']} byte, link: {llms.get('links')}, "
              f"ben formato: {llms.get('wellformed')}")

    print('\n== pagine ==')
    for url, page in report['pages'].items():
        if page.get('status') != 200:
            print(f"  {url}  status {page.get('status')} {page.get('error') or ''}")
            continue
        c = page['citability']
        line = (f"  {url}\n"
                f"      parole {c['words']:<6} h1 {len(c['h1'])}  heading {c['headings']}  "
                f"domande {len(c['question_headings'])}  preambolo {c['lead_words']} parole\n"
                f"      numeri {c['numbers_served']}  importi {c['currency_mentions']}  "
                f"schema: {', '.join(c['jsonld_types']) or 'nessuno'}")
        if page.get('rendered') and 'served_word_ratio' in page['rendered']:
            r = page['rendered']
            line += (f"\n      renderizzato {r['words']} parole  "
                     f"servito/renderizzato {r['served_word_ratio']}")
            if r['jsonld_only_after_js']:
                line += f"  schema solo dopo JS: {', '.join(r['jsonld_only_after_js'])}"
        print(line)

    entity = report['entity']
    print('\n== entità ==')
    print(f"  nomi dichiarati: {', '.join(entity['names_declared']) or 'nessuno'}"
          f"   coerenti: {entity['consistent']}")
    print(f"  sameAs: {', '.join(entity['same_as']) or 'nessuno'}")

    if report['notes']:
        print('\n== note ==')
        for note in report['notes']:
            print(f"  - {note}")
    print()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('root', nargs='?', help='URL di partenza, es. https://example.com')
    parser.add_argument('--urls', help='file con un URL per riga, invece della sitemap')
    parser.add_argument('--max-pages', type=int, default=DEFAULT_MAX_PAGES)
    parser.add_argument('--rendered', action='store_true',
                        help='confronta HTML servito e DOM renderizzato (richiede Chrome)')
    parser.add_argument('--json', dest='json_out', help='scrive il report completo in un file')
    parser.add_argument('--quiet', action='store_true', help='solo JSON, nessuna tabella')
    args = parser.parse_args()

    urls: list[str] = []
    if args.urls:
        urls = [line.strip() for line in Path(args.urls).read_text().splitlines()
                if line.strip() and not line.startswith('#')]
    if not args.root and not urls:
        parser.error('serve un URL di partenza oppure --urls')
    root = args.root or f"{urlparse(urls[0]).scheme}://{urlparse(urls[0]).netloc}"
    if not root.startswith('http'):
        root = 'https://' + root

    report = build(root, urls[:args.max_pages], args.max_pages, args.rendered)

    if args.json_out:
        # Il corpo delle risposte non finisce nel JSON: serve a decidere, non ad archiviare.
        Path(args.json_out).write_text(json.dumps(report, indent=2, ensure_ascii=False))
        if not args.quiet:
            print(f"\nJSON scritto in {args.json_out}")
    if not args.quiet:
        show(report)
    return 0


if __name__ == '__main__':
    sys.exit(main())
