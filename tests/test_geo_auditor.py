#!/usr/bin/env python3
"""Parsing in `geo_access_report.py` and aggregation in `geo_prompt_matrix.py`, on fixtures.

Two functions in here decide on their own whether a finding exists: the robots.txt matcher, which
when wrong declares an allowed bot "blocked" (or worse, the opposite), and the sample threshold of
the matrix, which without its test would go back to stating percentages from a single run.
No network, no Chrome, no real site.
"""

import importlib.util
import pathlib
import sys
import unittest


# Loading the scripts would write a __pycache__ inside the skill folder: clutter in the
# repository, and bytecode that outlives a source edit.
sys.dont_write_bytecode = True

ROOT = pathlib.Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/product-geo-audit/scripts"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


geo = load("geo_access_report", SKILL / "geo_access_report.py")
matrix = load("geo_prompt_matrix", SKILL / "geo_prompt_matrix.py")


ROBOTS = """
# comment
User-agent: *
Disallow: /admin
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: OAI-SearchBot
Disallow: /private

User-agent: Googlebot
Disallow:
"""


class RobotsTest(unittest.TestCase):
    def setUp(self):
        self.groups = geo.parse_robots(ROBOTS)

    def test_a_specific_group_replaces_the_star(self):
        # Googlebot has its own group with an empty `Disallow:`: it does not inherit the /admin of `*`.
        # Inheriting it would produce the worst possible finding, "Googlebot is blocked".
        self.assertTrue(geo.robots_decision(self.groups, "Googlebot", "/admin")["allowed"])
        self.assertFalse(geo.robots_decision(self.groups, "PerplexityBot", "/admin")["allowed"])

    def test_full_block_of_a_training_bot(self):
        decision = geo.robots_decision(self.groups, "GPTBot", "/anything")
        self.assertFalse(decision["allowed"])
        self.assertEqual("Disallow: /", decision["matched_rule"])

    def test_partial_block_lets_the_rest_through(self):
        self.assertTrue(geo.robots_decision(self.groups, "OAI-SearchBot", "/")["allowed"])
        self.assertFalse(geo.robots_decision(self.groups, "OAI-SearchBot", "/private/x")["allowed"])

    def test_without_robots_txt_everyone_gets_through(self):
        self.assertTrue(geo.robots_decision({}, "GPTBot", "/")["allowed"])

    def test_wildcard_and_anchor(self):
        groups = geo.parse_robots("User-agent: *\nDisallow: /*.pdf$\nDisallow: /a/*/b\n")
        self.assertFalse(geo.robots_decision(groups, "X", "/doc.pdf")["allowed"])
        self.assertTrue(geo.robots_decision(groups, "X", "/doc.pdfa")["allowed"], "$ anchors the end")
        self.assertFalse(geo.robots_decision(groups, "X", "/a/1/b")["allowed"])
        self.assertTrue(geo.robots_decision(groups, "X", "/a/b")["allowed"])

    def test_the_longest_rule_wins_and_on_a_tie_allow_wins(self):
        groups = geo.parse_robots("User-agent: *\nDisallow: /blog\nAllow: /blog/public\n")
        self.assertFalse(geo.robots_decision(groups, "X", "/blog/private")["allowed"])
        self.assertTrue(geo.robots_decision(groups, "X", "/blog/public")["allowed"])

    def test_every_declared_crawler_has_a_known_function(self):
        functions = {entry[2] for entry in geo.CRAWLERS}
        self.assertEqual({"retrieval", "training", "directive"}, functions)
        # The distinction is the point of the skill: if the retrieval bots vanished from the table,
        # the audit would stop measuring what produces the citations.
        retrieval = {entry[0] for entry in geo.CRAWLERS if entry[2] == "retrieval"}
        for expected in ("OAI-SearchBot", "Googlebot", "bingbot", "PerplexityBot"):
            self.assertIn(expected, retrieval)


class CitabilityTest(unittest.TestCase):
    def test_reads_the_signals_that_matter(self):
        c = geo.citability("""
            <html><head>
              <meta name="description" content="A description">
              <meta property="og:site_name" content="Sample">
              <script type="application/ld+json">
                {"@type": "Organization", "name": "Sample",
                 "sameAs": ["https://github.com/sample"]}
              </script>
            </head><body>
              <h1>What is Sample</h1>
              <p>Sample is a CLI that publishes offers. It costs 9 euro a month.</p>
              <h2>How do I install it?</h2>
              <p>With a single command.</p>
              <script>var hidden = "not text";</script>
            </body></html>
        """)
        self.assertEqual(["What is Sample"], c["h1"])
        self.assertEqual(2, c["headings"])
        self.assertEqual(2, len(c["question_headings"]), "the interrogative h1 and the h2 with the ?")
        self.assertEqual("Sample", c["organization_name"])
        self.assertEqual(["https://github.com/sample"], c["same_as"])
        self.assertEqual(["Organization"], c["jsonld_types"])
        self.assertEqual(1, c["currency_mentions"])
        self.assertNotIn("hidden", " ".join(c["question_headings"]))
        self.assertEqual(13, c["lead_words"], "only the words before the first h2")

    def test_script_text_does_not_count_as_content(self):
        c = geo.citability("<body><script>word word word word</script><p>one</p></body>")
        self.assertEqual(1, c["words"])

    def test_broken_jsonld_is_reported_not_ignored(self):
        c = geo.citability('<script type="application/ld+json">{not json}</script>')
        self.assertEqual(1, len(c["jsonld_invalid"]))
        self.assertEqual([], c["jsonld_types"])

    def test_an_empty_page_does_not_blow_up(self):
        c = geo.citability("")
        self.assertEqual(0, c["words"])
        self.assertEqual([], c["h1"])

    def test_types_nested_in_graph(self):
        c = geo.citability(
            '<script type="application/ld+json">'
            '{"@graph": [{"@type": "WebSite"}, {"@type": ["Article", "NewsArticle"]}]}'
            "</script>")
        self.assertEqual(["Article", "NewsArticle", "WebSite"], c["jsonld_types"])


class ChallengeTest(unittest.TestCase):
    def test_cloudflare_header(self):
        self.assertTrue(geo.looks_like_challenge({"headers": {"cf-mitigated": "challenge"},
                                                  "body": ""}))

    def test_challenge_body(self):
        self.assertTrue(geo.looks_like_challenge(
            {"headers": {}, "body": "<title>Just a moment...</title>"}))

    def test_a_real_page_is_not_a_challenge(self):
        self.assertFalse(geo.looks_like_challenge(
            {"headers": {}, "body": "<h1>Welcome</h1>"}))


def run(prompt, assistant, mentioned, **extra):
    base = {"prompt": prompt, "assistant": assistant, "locale": "it",
            "brand_mentioned": mentioned, "brand_rank": 1 if mentioned else None,
            "competitors_mentioned": [], "cited_domains": []}
    base.update(extra)
    return base


class PromptMatrixTest(unittest.TestCase):
    def test_under_three_runs_no_frequency_is_stated(self):
        result = matrix.aggregate({"brand": "Sample", "runs": [
            run("p", "chatgpt", True),
            run("p", "chatgpt", False),
        ]})
        self.assertIsNone(result["prompts"][0]["mention_rate"],
                          "two runs measure noise, not a frequency")
        self.assertTrue(result["prompts"][0]["undersampled"])
        self.assertIsNone(result["overall_mention_rate"])

    def test_from_three_runs_up_the_rate_exists(self):
        result = matrix.aggregate({"brand": "Sample", "runs": [
            run("p", "chatgpt", True),
            run("p", "chatgpt", False),
            run("p", "chatgpt", False),
        ]})
        self.assertAlmostEqual(0.333, result["prompts"][0]["mention_rate"], places=3)
        self.assertEqual([], result["undersampled_prompts"])

    def test_invisible_only_if_it_appears_on_no_assistant(self):
        result = matrix.aggregate({"brand": "Sample", "runs": [
            run("p", "chatgpt", False),
            run("p", "perplexity", True),
            run("q", "chatgpt", False),
        ]})
        self.assertEqual(["q"], result["invisible_prompts"],
                         "mentioned elsewhere is not invisible: the action to take is different")
        self.assertEqual({("p", "chatgpt"), ("q", "chatgpt")},
                         {(c["prompt"], c["assistant"]) for c in result["zero_mention_pairs"]})

    def test_share_of_voice_counts_brand_and_competitors_together(self):
        result = matrix.aggregate({"brand": "Sample", "competitors": ["Other"], "runs": [
            run("p", "chatgpt", True, competitors_mentioned=["Other"]),
            run("p", "chatgpt", False, competitors_mentioned=["Other"]),
            run("p", "chatgpt", False, competitors_mentioned=["Other"]),
        ]})
        self.assertAlmostEqual(0.25, result["share_of_voice"]["Sample"])
        self.assertAlmostEqual(0.75, result["share_of_voice"]["Other"])

    def test_domains_are_normalised_before_being_counted(self):
        result = matrix.aggregate({"brand": "Sample", "runs": [
            run("p", "chatgpt", False, cited_domains=["https://www.reddit.com/r/x"]),
            run("p", "chatgpt", False, cited_domains=["Reddit.com"]),
            run("p", "chatgpt", False, cited_domains=["www.reddit.com"]),
        ]})
        self.assertEqual([("reddit.com", 3)], result["cited_domains"],
                         "three spellings of the same domain are one domain")

    def test_same_prompts_on_different_assistants_stay_separate(self):
        result = matrix.aggregate({"brand": "Sample", "runs": [
            run("p", "chatgpt", True), run("p", "perplexity", False),
        ]})
        self.assertEqual(2, len(result["prompts"]))

    def test_validation_flags_incomplete_data(self):
        problems = matrix.validate({"runs": [{"prompt": "p", "brand_mentioned": True}]})
        self.assertTrue(any("brand" in p for p in problems))
        self.assertTrue(any("assistant" in p for p in problems))
        self.assertTrue(any("brand_rank" in p for p in problems),
                        "mentioned without a position: half of the measure is missing")

    def test_complete_data_produces_no_problems(self):
        self.assertEqual([], matrix.validate({
            "brand": "Sample",
            "runs": [run("p", "chatgpt", True, sentiment="neutral")],
        }))


if __name__ == "__main__":
    unittest.main()
