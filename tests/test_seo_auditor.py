#!/usr/bin/env python3
"""Parsing in `seo_site_report.py`, on fixtures.

The script reads arbitrary HTML: when it stops recognising a construct it does not fail, it reports
less, and a shorter report looks like a healthier site. Only the pure functions are checked here:
no network, no Chrome, no real site.
"""

import importlib.util
import pathlib
import sys
import unittest


# Loading the script would write a __pycache__ inside the skill folder: clutter in the repository,
# and bytecode that outlives a source edit.
sys.dont_write_bytecode = True

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "skills/product-seo-audit/scripts/seo_site_report.py"

spec = importlib.util.spec_from_file_location("seo_site_report", SCRIPT)
seo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seo)


def page(url, *, title="", description=None, h1=None, canonical=None, robots=None,
         hreflang=None, headings=None, status=200, redirect_chain=None, x_robots=None):
    """A page in the shape `cross_page_facts` expects."""
    levels = headings if headings is not None else [{"level": 1, "text": t} for t in (h1 or [])]
    return {
        "final_url": url,
        "status": status,
        "redirect_chain": redirect_chain or [],
        "x_robots_tag": x_robots,
        "served": {
            "title": title,
            "description": description,
            "canonical": canonical,
            "meta_robots": robots,
            "hreflang": hreflang or [],
            "headings": levels,
            "h1": [h["text"] for h in levels if h["level"] == 1],
        },
    }


class ParsePageTest(unittest.TestCase):
    def test_reads_the_fields_that_matter(self):
        p = seo.parse_page("""
            <html lang="en"><head>
              <title>Page title</title>
              <meta name="description" content="A description">
              <link rel="canonical" href="https://example.com/page">
              <meta name="robots" content="noindex, follow">
            </head><body>
              <h1>Heading</h1><h2>Secondary</h2>
              <p>A sentence with five real words.</p>
              <a href="/other">other</a>
              <img src="a.png" alt="described"><img src="b.png">
            </body></html>
        """)
        self.assertEqual("Page title", p["title"])
        self.assertEqual(10, p["title_length"])
        self.assertEqual("A description", p["description"])
        self.assertEqual("https://example.com/page", p["canonical"])
        self.assertEqual("noindex, follow", p["meta_robots"])
        self.assertEqual("en", p["html_lang"])
        self.assertEqual(["Heading"], p["h1"])
        self.assertEqual([1, 2], [h["level"] for h in p["headings"]])
        self.assertEqual(2, p["images_total"])
        self.assertEqual(1, p["images_without_alt"], "an image without alt must be counted")
        self.assertIn("/other", p["links"])

    def test_a_page_without_h1_says_so(self):
        p = seo.parse_page("<html><head><title>T</title></head><body><h2>only h2</h2></body></html>")
        self.assertEqual([], p["h1"])

    def test_malformed_html_does_not_lose_everything(self):
        p = seo.parse_page("<html><head><title>Good</title><body><h1>Here<div><p>broken")
        self.assertEqual("Good", p["title"], "the title closed: it stays")
        # A heading is recorded when its tag closes: without `</h1>` it is lost. This almost never
        # happens in practice, but the behaviour must be pinned down, otherwise "no h1" could mean
        # "unclosed h1" and the finding would be false.
        self.assertEqual([], p["h1"])

    def test_valid_and_broken_jsonld_are_told_apart(self):
        p = seo.parse_page("""
            <script type="application/ld+json">{"@type": "Organization"}</script>
            <script type="application/ld+json">{not json}</script>
        """)
        self.assertEqual([True, False], [b["valid"] for b in p["jsonld"]])
        self.assertEqual(["Organization"], p["jsonld"][0]["types"])
        self.assertIn("error", p["jsonld"][1], "a broken block must be reported, not ignored")

    def test_hreflang_collected_with_language_and_target(self):
        p = seo.parse_page("""
            <link rel="alternate" hreflang="it" href="https://example.com/">
            <link rel="alternate" hreflang="x-default" href="https://example.com/">
        """)
        self.assertEqual({"it", "x-default"}, {e["hreflang"] for e in p["hreflang"]})


class JsonLdTypesTest(unittest.TestCase):
    def test_digs_into_graph_and_nesting(self):
        types = seo.jsonld_types({"@graph": [
            {"@type": "WebSite"},
            {"@type": ["Article", "NewsArticle"], "author": {"@type": "Person"}},
        ]})
        self.assertEqual(["Article", "NewsArticle", "Person", "WebSite"], types)

    def test_without_types_it_stays_empty(self):
        self.assertEqual([], seo.jsonld_types({"name": "no type"}))


class UrlTest(unittest.TestCase):
    def test_normalize_strips_fragment_and_trailing_slash(self):
        self.assertEqual("https://example.com/page", seo.normalize("https://example.com/page/#section"))
        # The root loses its slash too: fine, because normalisation is applied to both sides of
        # every comparison. What matters is that the form is the same, not which of the two it is.
        self.assertEqual(seo.normalize("https://example.com"), seo.normalize("https://example.com/"))

    def test_is_crawlable_stays_on_the_site_and_skips_assets(self):
        root = "https://example.com/"
        self.assertTrue(seo.is_crawlable("https://example.com/page", root))
        self.assertFalse(seo.is_crawlable("https://other.com/page", root), "other host")
        self.assertFalse(seo.is_crawlable("mailto:you@example.com", root), "not http")
        self.assertFalse(seo.is_crawlable("https://example.com/photo.jpg", root), "asset")


class CrossPageFactsTest(unittest.TestCase):
    def test_finds_duplicate_titles_and_pages_without_h1(self):
        f = seo.cross_page_facts({
            "https://e.com/a": page("https://e.com/a", title="Same", h1=["A"]),
            "https://e.com/b": page("https://e.com/b", title="Same"),
        }, [], crawl_complete=True)
        self.assertEqual({"Same": ["https://e.com/a", "https://e.com/b"]}, f["duplicate_titles"])
        self.assertEqual(["https://e.com/b"], f["missing_h1"])
        self.assertEqual(["https://e.com/a", "https://e.com/b"], sorted(f["missing_description"]))

    def test_a_partial_crawl_produces_no_orphans(self):
        pages = {"https://e.com/a": page("https://e.com/a", title="A", h1=["A"])}
        sitemap = ["https://e.com/a", "https://e.com/b", "https://e.com/c"]

        partial = seo.cross_page_facts(pages, sitemap, crawl_complete=False)
        self.assertEqual([], partial["in_sitemap_not_crawled"],
                         "stopping at the limit describes the limit, not the site")
        self.assertTrue(partial["orphan_check_skipped"], "the skip must be declared")

        complete = seo.cross_page_facts(pages, sitemap, crawl_complete=True)
        self.assertEqual(["https://e.com/b", "https://e.com/c"], complete["in_sitemap_not_crawled"])
        self.assertFalse(complete["orphan_check_skipped"])

    def test_without_a_sitemap_the_comparison_is_not_made(self):
        f = seo.cross_page_facts(
            {"https://e.com/a": page("https://e.com/a", title="A", h1=["A"])}, [], crawl_complete=True
        )
        self.assertTrue(f["orphan_check_skipped"])
        self.assertFalse(f["sitemap_found"])
        self.assertEqual([], f["crawled_not_in_sitemap"])

    def test_noindex_seen_in_both_the_meta_and_the_header(self):
        f = seo.cross_page_facts({
            "https://e.com/a": page("https://e.com/a", title="A", h1=["A"], robots="noindex"),
            "https://e.com/b": page("https://e.com/b", title="B", h1=["B"], x_robots="noindex"),
            "https://e.com/c": page("https://e.com/c", title="C", h1=["C"]),
        }, [], crawl_complete=True)
        self.assertEqual({"https://e.com/a", "https://e.com/b"}, {n["url"] for n in f["noindex"]})

    def test_a_canonical_pointing_to_another_page_is_reported(self):
        f = seo.cross_page_facts({
            "https://e.com/a": page("https://e.com/a", title="A", h1=["A"], canonical="https://e.com/b"),
            "https://e.com/b": page("https://e.com/b", title="B", h1=["B"], canonical="https://e.com/b/"),
        }, [], crawl_complete=True)
        self.assertEqual(["https://e.com/a"], [c["url"] for c in f["canonical_points_elsewhere"]],
                         "a self canonical, even with the slash, is not a finding")

    def test_heading_level_jump(self):
        f = seo.cross_page_facts({
            "https://e.com/a": page("https://e.com/a", title="A", headings=[
                {"level": 1, "text": "one"}, {"level": 3, "text": "three"},
            ]),
        }, [], crawl_complete=True)
        self.assertEqual([{"url": "https://e.com/a", "from": "h1", "to": "h3"}], f["heading_level_jumps"])


class HreflangTest(unittest.TestCase):
    def test_full_reciprocity_reports_nothing(self):
        pages = {
            "https://e.com/it": page("https://e.com/it", title="IT", h1=["IT"], hreflang=[
                {"hreflang": "it", "href": "https://e.com/it"}, {"hreflang": "en", "href": "https://e.com/en"},
            ]),
            "https://e.com/en": page("https://e.com/en", title="EN", h1=["EN"], hreflang=[
                {"hreflang": "it", "href": "https://e.com/it"}, {"hreflang": "en", "href": "https://e.com/en"},
            ]),
        }
        h = seo.cross_page_facts(pages, [], crawl_complete=True)["hreflang"]
        self.assertEqual([], h["non_reciprocal"])
        self.assertEqual(["en", "it"], h["languages_declared"])

    def test_an_hreflang_that_does_not_link_back_is_a_finding(self):
        pages = {
            "https://e.com/it": page("https://e.com/it", title="IT", h1=["IT"], hreflang=[
                {"hreflang": "en", "href": "https://e.com/en"},
            ]),
            "https://e.com/en": page("https://e.com/en", title="EN", h1=["EN"], hreflang=[
                {"hreflang": "en", "href": "https://e.com/en"},
            ]),
        }
        h = seo.cross_page_facts(pages, [], crawl_complete=True)["hreflang"]
        self.assertEqual(1, len(h["non_reciprocal"]))
        self.assertEqual("https://e.com/en", h["non_reciprocal"][0]["to"])

    def test_a_target_never_crawled_is_not_proof(self):
        pages = {
            "https://e.com/it": page("https://e.com/it", title="IT", h1=["IT"], hreflang=[
                {"hreflang": "de", "href": "https://e.com/de"},
            ]),
        }
        h = seo.cross_page_facts(pages, [], crawl_complete=True)["hreflang"]
        self.assertEqual([], h["non_reciprocal"], "the target page was not seen: no conclusion")
        self.assertEqual(["https://e.com/it"], h["pages_without_x_default"])
