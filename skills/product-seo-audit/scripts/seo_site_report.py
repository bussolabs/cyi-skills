#!/usr/bin/env python3
"""Raccolta deterministica dei fatti SEO di un sito.

Acquisisce e normalizza. Non diagnostica, non assegna severità, non crea ticket:
quelle restano decisioni della skill e della revisione umana. Lo script dice
"questa pagina non ha h1" e "queste due pagine hanno lo stesso title", mai
"problema critico".

Uso:
    seo_site_report.py https://example.com                 # sitemap + crawl dai link
    seo_site_report.py https://example.com --max-pages 40
    seo_site_report.py https://example.com --rendered      # confronta HTML servito e DOM
    seo_site_report.py https://example.com --json out.json
    seo_site_report.py --urls urls.txt                     # elenco esplicito, un URL per riga

Solo libreria standard. `--rendered` richiede Chrome/Chromium: se manca, lo
script lo dichiara e prosegue senza, invece di fingere che il DOM coincida con
l'HTML servito.
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import subprocess
import shutil
import sys
import tempfile
import time
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path
from urllib import request, error
from urllib.parse import urljoin, urlparse, urldefrag

USER_AGENT = 'cyi-seo-auditor/1.0 (+audit read-only)'
TIMEOUT = 20
DEFAULT_MAX_PAGES = 60

# Estensioni che non sono pagine HTML: seguirle gonfia il crawl senza aggiungere
# nulla all'audit on-page.
SKIP_EXT = {
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.svg', '.ico', '.bmp',
    '.pdf', '.zip', '.gz', '.tar', '.mp4', '.webm', '.mp3', '.woff', '.woff2',
    '.ttf', '.otf', '.eot', '.css', '.js', '.json', '.xml', '.txt', '.rss',
}


# --------------------------------------------------------------------------- rete

def fetch(url: str, method: str = 'GET') -> dict:
    """Scarica una URL senza seguire i redirect: la catena va osservata, non subita."""
    req = request.Request(url, method=method, headers={'User-Agent': USER_AGENT})

    class NoRedirect(request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = request.build_opener(NoRedirect)
    started = time.monotonic()
    try:
        with opener.open(req, timeout=TIMEOUT) as response:
            raw = response.read()
            headers = {k.lower(): v for k, v in response.headers.items()}
            return {
                'url': url,
                'status': response.status,
                'headers': headers,
                'body': decode(raw, headers),
                'bytes': len(raw),
                'elapsed_ms': round((time.monotonic() - started) * 1000),
            }
    except error.HTTPError as exc:
        raw = exc.read()
        headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        return {
            'url': url,
            'status': exc.code,
            'headers': headers,
            'body': decode(raw, headers),
            'bytes': len(raw),
            'elapsed_ms': round((time.monotonic() - started) * 1000),
        }
    except Exception as exc:  # rete, DNS, TLS, timeout
        return {'url': url, 'status': None, 'headers': {}, 'body': '', 'bytes': 0,
                'error': f'{type(exc).__name__}: {exc}', 'elapsed_ms': None}


def decode(raw: bytes, headers: dict) -> str:
    if headers.get('content-encoding') == 'gzip':
        try:
            raw = gzip.decompress(raw)
        except Exception:
            pass
    charset = 'utf-8'
    ctype = headers.get('content-type', '')
    if 'charset=' in ctype:
        charset = ctype.split('charset=')[-1].split(';')[0].strip()
    return raw.decode(charset, errors='replace')


def follow_chain(url: str, limit: int = 10) -> tuple[list[dict], dict]:
    """Segue i redirect a mano per registrare ogni salto. Ritorna (catena, risposta finale)."""
    chain: list[dict] = []
    seen: set[str] = set()
    current = url

    for _ in range(limit):
        response = fetch(current)
        if response['status'] is None:
            return chain, response
        if not (300 <= response['status'] < 400):
            return chain, response

        location = response['headers'].get('location')
        if not location:
            return chain, response

        target = urljoin(current, location)
        chain.append({'from': current, 'to': target, 'status': response['status']})
        if target in seen:
            response['redirect_loop'] = True
            return chain, response
        seen.add(target)
        current = target

    return chain, {'url': current, 'status': None, 'headers': {}, 'body': '',
                   'bytes': 0, 'error': f'più di {limit} redirect', 'elapsed_ms': None}


# ------------------------------------------------------------------------ parsing

class PageParser(HTMLParser):
    """Estrae dall'HTML solo ciò che serve all'audit, senza dipendenze esterne."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title_parts: list[str] = []
        self.description: str | None = None
        self.canonical: str | None = None
        self.meta_robots: str | None = None
        self.hreflang: list[dict] = []
        self.html_lang: str | None = None
        self.html_dir: str | None = None
        self.headings: list[dict] = []
        self.jsonld_raw: list[str] = []
        self.links: list[str] = []
        self.images_without_alt = 0
        self.images_total = 0

        self._in_title = False
        self._in_jsonld = False
        self._jsonld_buffer: list[str] = []
        self._heading_level: int | None = None
        self._heading_buffer: list[str] = []
        self._text_parts: list[str] = []
        self._skip_text_depth = 0     # dentro script/style/noscript il testo non è contenuto

    def handle_starttag(self, tag, attrs):
        attributes = {k.lower(): (v or '') for k, v in attrs}

        if tag == 'html':
            self.html_lang = attributes.get('lang')
            self.html_dir = attributes.get('dir')
        elif tag == 'title':
            self._in_title = True
        elif tag == 'meta':
            name = attributes.get('name', '').lower()
            if name == 'description' and self.description is None:
                self.description = attributes.get('content', '').strip()
            elif name == 'robots':
                self.meta_robots = attributes.get('content', '').strip()
        elif tag == 'link':
            rel = attributes.get('rel', '').lower()
            href = attributes.get('href', '')
            if 'canonical' in rel and self.canonical is None:
                self.canonical = href
            if 'alternate' in rel and attributes.get('hreflang'):
                self.hreflang.append({'hreflang': attributes['hreflang'], 'href': href})
        elif tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self._heading_level = int(tag[1])
            self._heading_buffer = []
        elif tag == 'script':
            if attributes.get('type', '').lower() == 'application/ld+json':
                self._in_jsonld = True
                self._jsonld_buffer = []
            self._skip_text_depth += 1
        elif tag in ('style', 'noscript'):
            self._skip_text_depth += 1
        elif tag == 'a':
            href = attributes.get('href')
            if href:
                self.links.append(href)
        elif tag == 'img':
            self.images_total += 1
            # alt assente e alt="" sono cose diverse: il secondo è una scelta
            # legittima per le immagini decorative.
            if 'alt' not in attributes:
                self.images_without_alt += 1

    def handle_endtag(self, tag):
        if tag == 'title':
            self._in_title = False
        elif tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6') and self._heading_level:
            text = ' '.join(''.join(self._heading_buffer).split())
            self.headings.append({'level': self._heading_level, 'text': text})
            self._heading_level = None
        elif tag == 'script':
            if self._in_jsonld:
                self.jsonld_raw.append(''.join(self._jsonld_buffer))
                self._in_jsonld = False
            self._skip_text_depth = max(0, self._skip_text_depth - 1)
        elif tag in ('style', 'noscript'):
            self._skip_text_depth = max(0, self._skip_text_depth - 1)

    def handle_data(self, data):
        if self._in_title:
            self.title_parts.append(data)
        if self._in_jsonld:
            self._jsonld_buffer.append(data)
        if self._heading_level:
            self._heading_buffer.append(data)
        if self._skip_text_depth == 0:
            self._text_parts.append(data)

    @property
    def title(self) -> str:
        return ' '.join(''.join(self.title_parts).split())

    @property
    def word_count(self) -> int:
        return len(' '.join(self._text_parts).split())


def parse_page(html: str) -> dict:
    parser = PageParser()
    try:
        parser.feed(html)
    except Exception:
        pass   # HTML malformato: si tiene quello che si è riusciti a leggere

    jsonld = []
    for raw in parser.jsonld_raw:
        try:
            jsonld.append({'valid': True, 'types': jsonld_types(json.loads(raw))})
        except json.JSONDecodeError as exc:
            jsonld.append({'valid': False, 'error': str(exc)})

    return {
        'title': parser.title,
        'title_length': len(parser.title),
        'description': parser.description,
        'description_length': len(parser.description or ''),
        'canonical': parser.canonical,
        'meta_robots': parser.meta_robots,
        'hreflang': parser.hreflang,
        'html_lang': parser.html_lang,
        'html_dir': parser.html_dir,
        'headings': parser.headings,
        'h1': [h['text'] for h in parser.headings if h['level'] == 1],
        'jsonld': jsonld,
        'links': parser.links,
        'word_count': parser.word_count,
        'images_total': parser.images_total,
        'images_without_alt': parser.images_without_alt,
    }


def jsonld_types(data) -> list[str]:
    """@type di un blocco JSON-LD, anche dentro @graph o array annidati."""
    found: list[str] = []

    def walk(node):
        if isinstance(node, dict):
            value = node.get('@type')
            if isinstance(value, str):
                found.append(value)
            elif isinstance(value, list):
                found.extend(str(v) for v in value)
            for child in node.values():
                walk(child)
        elif isinstance(node, list):
            for child in node:
                walk(child)

    walk(data)
    return sorted(set(found))


# ------------------------------------------------------------------ scoperta URL

def parse_sitemap(url: str, seen: set[str] | None = None) -> tuple[list[str], list[str]]:
    """Ritorna (url trovate, note). Segue gli indici di sitemap annidati."""
    seen = seen if seen is not None else set()
    if url in seen:
        return [], [f'sitemap già visitata, ciclo interrotto: {url}']
    seen.add(url)

    response = fetch(url)
    if response['status'] != 200:
        return [], [f'sitemap {url}: HTTP {response["status"] or response.get("error")}']

    body = response['body']
    locs = re.findall(r'<loc>\s*(.*?)\s*</loc>', body, re.I | re.S)
    notes: list[str] = []

    if '<sitemapindex' in body.lower():
        urls: list[str] = []
        for child in locs:
            child_urls, child_notes = parse_sitemap(child.strip(), seen)
            urls.extend(child_urls)
            notes.extend(child_notes)
        notes.append(f'indice di sitemap {url}: {len(locs)} sitemap figlie')
        return urls, notes

    return [u.strip() for u in locs], notes


def parse_robots(base: str) -> dict:
    response = fetch(urljoin(base, '/robots.txt'))
    if response['status'] != 200:
        return {'found': False, 'status': response['status'], 'sitemaps': [], 'body': ''}
    body = response['body']
    return {
        'found': True,
        'status': 200,
        'sitemaps': [m.strip() for m in re.findall(r'(?im)^\s*sitemap:\s*(.+)$', body)],
        'disallow': [m.strip() for m in re.findall(r'(?im)^\s*disallow:\s*(.*)$', body)],
        'body': body,
    }


def is_crawlable(url: str, root: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in ('http', 'https'):
        return False
    if parsed.netloc != urlparse(root).netloc:
        return False
    return Path(parsed.path).suffix.lower() not in SKIP_EXT


def normalize(url: str) -> str:
    url, _ = urldefrag(url)
    return url.rstrip('/') or url


# ------------------------------------------------------------------- rendering JS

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
    dal fatto che esca da solo.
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
                    # Il dump è completo quando compare la chiusura del documento.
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


# ------------------------------------------------------------------------- crawl

def crawl(root: str, seeds: list[str], max_pages: int,
          chrome: str | None) -> tuple[dict, list[str], bool]:
    pages: dict[str, dict] = {}
    notes: list[str] = []
    # dict.fromkeys: deduplica mantenendo l'ordine. Senza, la home entra due volte
    # (una dal root, una dalla sitemap) e viene scaricata due volte.
    queue = list(dict.fromkeys(normalize(u) for u in seeds))
    queued = set(queue)

    while queue and len(pages) < max_pages:
        url = queue.pop(0)
        chain, response = follow_chain(url)

        record: dict = {
            'url': url,
            'final_url': response.get('url', url),
            'status': response.get('status'),
            'redirect_chain': chain,
            'bytes': response.get('bytes'),
            'elapsed_ms': response.get('elapsed_ms'),
        }
        if response.get('error'):
            record['error'] = response['error']
        if response.get('redirect_loop'):
            record['redirect_loop'] = True
        if 'x-robots-tag' in response.get('headers', {}):
            record['x_robots_tag'] = response['headers']['x-robots-tag']

        ctype = response.get('headers', {}).get('content-type', '')
        if response.get('status') == 200 and 'html' in ctype.lower():
            served = parse_page(response['body'])
            record['served'] = served

            if chrome:
                dom = render(record['final_url'], chrome)
                if dom is None:
                    notes.append(f'rendering fallito: {url}')
                else:
                    rendered = parse_page(dom)
                    record['rendered'] = rendered
                    record['render_delta'] = render_delta(served, rendered)

            for href in served['links']:
                target = normalize(urljoin(record['final_url'], href))
                if is_crawlable(target, root) and target not in queued:
                    queued.add(target)
                    queue.append(target)

        pages[url] = record

    complete = not queue
    if queue:
        notes.append(
            f'limite di {max_pages} pagine raggiunto: {len(queue)} URL non visitate. '
            'Il confronto sitemap↔link è stato saltato: a crawl parziale direbbe solo '
            'quali pagine non sono state visitate. Rilanciare con --max-pages più alto.'
        )

    return pages, notes, complete


def render_delta(served: dict, rendered: dict) -> dict:
    """Cosa esiste solo dopo l'esecuzione del JS. È la differenza che un crawler può non vedere."""
    served_types = {t for block in served['jsonld'] for t in block.get('types', [])}
    rendered_types = {t for block in rendered['jsonld'] for t in block.get('types', [])}

    delta = {}
    if rendered_types - served_types:
        delta['jsonld_only_rendered'] = sorted(rendered_types - served_types)
    if served['title'] != rendered['title']:
        delta['title'] = {'served': served['title'], 'rendered': rendered['title']}
    if len(rendered['h1']) != len(served['h1']):
        delta['h1_count'] = {'served': len(served['h1']), 'rendered': len(rendered['h1'])}
    words = rendered['word_count'] - served['word_count']
    if abs(words) > max(50, served['word_count'] * 0.2):
        delta['word_count'] = {'served': served['word_count'], 'rendered': rendered['word_count']}
    links = len(rendered['links']) - len(served['links'])
    if links > 0:
        delta['links_only_rendered'] = links
    return delta


# --------------------------------------------------------------- fatti d'insieme

def cross_page_facts(pages: dict, sitemap_urls: list[str], crawl_complete: bool) -> dict:
    """Ciò che si vede solo confrontando le pagine fra loro. Nessun giudizio, solo elenchi.

    `crawl_complete` dice se la coda si è svuotata. Se il crawl si è fermato al
    limite, il confronto sitemap↔link non è una prova di nulla: le URL mancanti
    possono essere semplicemente quelle non ancora visitate.
    """
    html_pages = {u: p for u, p in pages.items() if p.get('served')}

    by_title: dict[str, list[str]] = defaultdict(list)
    by_description: dict[str, list[str]] = defaultdict(list)
    missing_h1: list[str] = []
    multiple_h1: list[dict] = []
    missing_title: list[str] = []
    missing_description: list[str] = []
    noindex: list[dict] = []
    heading_jumps: list[dict] = []

    for url, page in html_pages.items():
        served = page['served']
        if served['title']:
            by_title[served['title']].append(url)
        else:
            missing_title.append(url)

        if served['description']:
            by_description[served['description']].append(url)
        else:
            missing_description.append(url)

        h1s = served['h1']
        if not h1s:
            missing_h1.append(url)
        elif len(h1s) > 1:
            multiple_h1.append({'url': url, 'count': len(h1s), 'texts': h1s[:4]})

        robots = ' '.join(filter(None, [served.get('meta_robots'), page.get('x_robots_tag')])).lower()
        if 'noindex' in robots:
            noindex.append({'url': url, 'directive': robots.strip()})

        levels = [h['level'] for h in served['headings']]
        for previous, current in zip(levels, levels[1:]):
            if current - previous > 1:
                heading_jumps.append({'url': url, 'from': f'h{previous}', 'to': f'h{current}'})
                break

    crawled = {normalize(u) for u in html_pages}
    from_sitemap = {normalize(u) for u in sitemap_urls}
    # Senza sitemap il confronto direbbe solo "la sitemap non c'è", una riga per
    # pagina. L'assenza è già riportata a parte, una volta sola.
    comparable = crawl_complete and bool(from_sitemap)

    # Canonical che puntano a un'altra pagina: legittimo per i duplicati,
    # da guardare quando è inatteso.
    canonical_elsewhere = []
    for url, page in html_pages.items():
        canonical = page['served'].get('canonical')
        if not canonical:
            continue
        target = normalize(urljoin(page['final_url'], canonical))
        if target != normalize(page['final_url']):
            canonical_elsewhere.append({'url': url, 'canonical': target})

    return {
        'pages_crawled': len(pages),
        'html_pages': len(html_pages),
        'sitemap_urls': len(from_sitemap),
        'crawl_complete': crawl_complete,
        'sitemap_found': bool(from_sitemap),
        # Confronto attendibile solo a crawl completo e con una sitemap da
        # confrontare: altrimenti "mancante" significa "non ancora visitata"
        # oppure "non esiste la sitemap".
        'in_sitemap_not_crawled': sorted(from_sitemap - crawled)[:50] if comparable else [],
        'crawled_not_in_sitemap': sorted(crawled - from_sitemap)[:50] if comparable else [],
        'orphan_check_skipped': not comparable,
        'duplicate_titles': {t: u for t, u in by_title.items() if len(u) > 1},
        'duplicate_descriptions': {d[:60]: u for d, u in by_description.items() if len(u) > 1},
        'missing_title': missing_title,
        'missing_description': missing_description,
        'missing_h1': missing_h1,
        'multiple_h1': multiple_h1,
        'noindex': noindex,
        'heading_level_jumps': heading_jumps,
        'canonical_points_elsewhere': canonical_elsewhere,
        'redirect_chains': [
            {'url': u, 'hops': len(p['redirect_chain']), 'chain': p['redirect_chain']}
            for u, p in pages.items() if len(p.get('redirect_chain', [])) > 0
        ],
        'non_200': [
            {'url': u, 'status': p.get('status'), 'error': p.get('error')}
            for u, p in pages.items()
            if p.get('status') != 200 and not p.get('redirect_chain')
        ],
        'hreflang': hreflang_facts(html_pages),
    }


def hreflang_facts(html_pages: dict) -> dict:
    """Reciprocità e x-default. Un hreflang che non torna indietro è ignorato da Google."""
    declared: dict[str, dict[str, str]] = {}
    for url, page in html_pages.items():
        entries = page['served']['hreflang']
        if entries:
            declared[normalize(page['final_url'])] = {
                e['hreflang']: normalize(urljoin(page['final_url'], e['href'])) for e in entries
            }

    non_reciprocal = []
    for source, entries in declared.items():
        for lang, target in entries.items():
            if lang == 'x-default' or target == source:
                continue
            back = declared.get(target)
            if back is None:
                continue          # la pagina puntata non è stata crawlata: non è una prova
            if source not in back.values():
                non_reciprocal.append({'from': source, 'to': target, 'hreflang': lang})

    return {
        'pages_with_hreflang': len(declared),
        'pages_without_x_default': [u for u, e in declared.items() if 'x-default' not in e],
        'non_reciprocal': non_reciprocal[:50],
        'languages_declared': sorted({lang for e in declared.values() for lang in e}),
    }


# ------------------------------------------------------------------------ output

def print_report(report: dict) -> None:
    facts = report['cross_page']
    out = print

    out('=' * 78)
    out(f'SEO — fatti raccolti su {report["root"]}')
    out('=' * 78)
    out(f'  pagine visitate      {facts["pages_crawled"]} ({facts["html_pages"]} HTML)')
    out(f'  URL in sitemap       {facts["sitemap_urls"]}')
    out(f'  robots.txt           {"trovato" if report["robots"]["found"] else "ASSENTE"}')
    if report['rendered_mode']:
        out(f'  DOM renderizzato     sì ({report["rendered_mode"]})')
    else:
        out('  DOM renderizzato     no — controllati solo gli HTML serviti')

    sections = [
        ('pagine senza h1', facts['missing_h1']),
        ('pagine con più di un h1', facts['multiple_h1']),
        ('pagine senza title', facts['missing_title']),
        ('pagine senza meta description', facts['missing_description']),
        ('title duplicati', facts['duplicate_titles']),
        ('description duplicate', facts['duplicate_descriptions']),
        ('pagine con noindex', facts['noindex']),
        ('salti di livello nei heading', facts['heading_level_jumps']),
        ('canonical verso un altro URL', facts['canonical_points_elsewhere']),
        ('catene di redirect', facts['redirect_chains']),
        ('risposte diverse da 200', facts['non_200']),
        ('in sitemap ma non raggiunte dai link (pagine orfane)', facts['in_sitemap_not_crawled']),
        ('raggiunte dai link ma non in sitemap', facts['crawled_not_in_sitemap']),
    ]

    if facts.get('orphan_check_skipped'):
        out('\n--- pagine orfane: controllo NON eseguito')
        if not facts.get('sitemap_found'):
            out('    Nessuna sitemap: non c\'è niente con cui confrontare i link.')
        else:
            out('    Il crawl si è fermato al limite di pagine. A crawl parziale il confronto')
            out('    sitemap↔link produce solo falsi positivi. Rilanciare con --max-pages più alto.')

    for title, value in sections:
        if not value:
            continue
        out(f'\n--- {title} ({len(value)})')
        items = value.items() if isinstance(value, dict) else value
        for item in list(items)[:12]:
            if isinstance(item, tuple):
                key, urls = item
                out(f'    "{key[:58]}"')
                for u in urls[:4]:
                    out(f'        {u}')
            elif isinstance(item, dict):
                out(f'    {json.dumps(item, ensure_ascii=False)[:150]}')
            else:
                out(f'    {item}')
        if len(value) > 12:
            out(f'    … e altri {len(value) - 12}')

    hl = facts['hreflang']
    if hl['pages_with_hreflang']:
        out(f'\n--- hreflang')
        out(f'    pagine che lo dichiarano: {hl["pages_with_hreflang"]}')
        out(f'    lingue: {", ".join(hl["languages_declared"])}')
        if hl['pages_without_x_default']:
            out(f'    senza x-default: {len(hl["pages_without_x_default"])}')
        if hl['non_reciprocal']:
            out(f'    non reciproci: {len(hl["non_reciprocal"])}')
            for item in hl['non_reciprocal'][:5]:
                out(f'        {item["from"]} → {item["to"]} ({item["hreflang"]})')

    deltas = {u: p['render_delta'] for u, p in report['pages'].items() if p.get('render_delta')}
    if deltas:
        out(f'\n--- differenze fra HTML servito e DOM renderizzato ({len(deltas)})')
        out('    Ciò che compare solo dopo il JS può sfuggire a un crawler.')
        for url, delta in list(deltas.items())[:10]:
            out(f'    {url}')
            out(f'        {json.dumps(delta, ensure_ascii=False)[:170]}')

    jsonld_pages = [u for u, p in report['pages'].items()
                    if p.get('served', {}).get('jsonld')]
    invalid = [(u, b) for u, p in report['pages'].items()
               for b in p.get('served', {}).get('jsonld', []) if not b.get('valid')]
    out(f'\n--- JSON-LD')
    out(f'    pagine con structured data (HTML servito): {len(jsonld_pages)}/{facts["html_pages"]}')
    if invalid:
        out(f'    blocchi non validi: {len(invalid)}')
        for url, block in invalid[:5]:
            out(f'        {url}: {block.get("error")}')

    if report['notes']:
        out('\n--- note di esecuzione')
        for note in report['notes']:
            out(f'    {note}')

    out('\n' + '=' * 78)
    out('Questi sono fatti, non diagnosi. Severità, impatto e priorità li decide')
    out('la skill dopo aver verificato ogni voce.')
    out('=' * 78)


# -------------------------------------------------------------------------- main

def main() -> int:
    parser = argparse.ArgumentParser(
        description='Raccolta deterministica dei fatti SEO di un sito.')
    parser.add_argument('root', nargs='?', help='URL di partenza, es. https://example.com')
    parser.add_argument('--urls', help='file con un URL per riga, invece del crawl')
    parser.add_argument('--max-pages', type=int, default=DEFAULT_MAX_PAGES)
    parser.add_argument('--rendered', action='store_true',
                        help='confronta HTML servito e DOM dopo il JS (richiede Chrome)')
    parser.add_argument('--json', dest='json_out', help='scrive il report completo in un file')
    parser.add_argument('--quiet', action='store_true', help='solo JSON, nessuna tabella')
    args = parser.parse_args()

    if not args.root and not args.urls:
        parser.error('serve un URL di partenza oppure --urls')

    notes: list[str] = []
    chrome = None
    if args.rendered:
        chrome = find_chrome()
        if not chrome:
            notes.append('Chrome non trovato: --rendered ignorato, '
                         'confrontati solo gli HTML serviti')

    if args.urls:
        seeds = [line.strip() for line in Path(args.urls).read_text().splitlines()
                 if line.strip() and not line.startswith('#')]
        root = args.root or seeds[0]
        sitemap_urls: list[str] = []
        robots = {'found': False, 'sitemaps': [], 'status': None, 'body': ''}
    else:
        root = args.root.rstrip('/')
        robots = parse_robots(root)
        sitemap_candidates = robots['sitemaps'] or [urljoin(root + '/', 'sitemap.xml')]
        sitemap_urls = []
        for candidate in sitemap_candidates:
            urls, sitemap_notes = parse_sitemap(candidate)
            sitemap_urls.extend(urls)
            notes.extend(sitemap_notes)
        seeds = [root] + sitemap_urls

    pages, crawl_notes, complete = crawl(root, seeds, args.max_pages, chrome)
    notes.extend(crawl_notes)

    report = {
        'root': root,
        'robots': robots,
        'rendered_mode': Path(chrome).name if chrome else None,
        'pages': pages,
        'cross_page': cross_page_facts(pages, sitemap_urls, complete),
        'notes': notes,
    }

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(report, indent=1, ensure_ascii=False))
        if not args.quiet:
            print(f'report JSON: {args.json_out}\n')

    if args.quiet:
        if not args.json_out:
            print(json.dumps(report, ensure_ascii=False))
    else:
        print_report(report)

    return 0


if __name__ == '__main__':
    sys.exit(main())
