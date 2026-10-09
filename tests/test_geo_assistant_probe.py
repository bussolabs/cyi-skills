#!/usr/bin/env python3
"""The assistant answer parsers, on fixtures taken from the documentation.

The three APIs return sources in three different places, and none of them raises an error
when the web search fails: the block just changes shape. A parser that trips there records zero
sources on an answer that had ten, and the report says retrieval draws from nowhere. No network:
only the documented shapes.
"""

import importlib.util
import os
import pathlib
import sys
import unittest


sys.dont_write_bytecode = True

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "skills/product-geo-audit/scripts/geo_assistant_probe.py"

spec = importlib.util.spec_from_file_location("geo_assistant_probe", SCRIPT)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


# The adapters check the key before calling: a fake one is needed here, because the test
# verifies the parsing of the answer, not authentication.
KEYS = {"ANTHROPIC_API_KEY": "fake", "OPENAI_API_KEY": "fake", "PERPLEXITY_API_KEY": "fake"}


def with_answer(module, name, payload):
    """Replaces the network call with a recorded answer."""
    original = module.post
    previous = {key: os.environ.get(key) for key in KEYS}
    module.post = lambda *args, **kwargs: payload
    os.environ.update(KEYS)
    try:
        return getattr(module, name)("question", "model")
    finally:
        module.post = original
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


# Shapes taken from the official documentation of the three providers.
ANTHROPIC = {
    "model": "claude-opus-5",
    "content": [
        {"type": "text", "text": "Among the tools there are Alpha and Beta.", "citations": [
            {"type": "web_search_result_location", "url": "https://www.example.com/a", "title": "A"},
        ]},
        {"type": "web_search_tool_result", "tool_use_id": "srvtoolu_1", "content": [
            {"type": "web_search_result", "url": "https://reddit.com/r/x", "title": "R", "page_age": "April 30, 2025"},
            {"type": "web_search_result", "url": "https://www.example.com/a", "title": "A"},
        ]},
    ],
}

ANTHROPIC_FAILED_SEARCH = {
    "model": "claude-opus-5",
    "content": [
        {"type": "text", "text": "I found no sources."},
        {"type": "web_search_tool_result", "tool_use_id": "srvtoolu_2",
         "content": {"type": "web_search_tool_result_error", "error_code": "max_uses_exceeded"}},
    ],
}

OPENAI = {
    "model": "gpt-6-astra",
    "output": [
        {"type": "web_search_call", "id": "ws_1", "status": "completed",
         "action": {"type": "search", "query": "x"}},
        {"type": "message", "id": "msg_1", "status": "completed", "role": "assistant", "content": [
            {"type": "output_text", "text": "Alpha and Beta are the common choices.", "annotations": [
                {"type": "url_citation", "start_index": 0, "end_index": 5,
                 "url": "https://www.example.com/b", "title": "B"},
            ]},
        ]},
    ],
}

PERPLEXITY = {
    "model": "sonar-pro",
    "choices": [{"message": {"role": "assistant", "content": "Alpha and Beta."}}],
    "search_results": [
        {"title": "R", "url": "https://www.reddit.com/r/x", "date": "2026-01-01", "source": "web"},
    ],
    "citations": ["https://example.com/c"],
}


class AnthropicTest(unittest.TestCase):
    def test_takes_text_search_sources_and_citations(self):
        answer = with_answer(probe, "ask_anthropic", ANTHROPIC)
        self.assertIn("Alpha and Beta", answer["text"])
        self.assertEqual(3, len(answer["urls"]), "two results plus the citation in the text")
        self.assertIn("https://reddit.com/r/x", answer["urls"])

    def test_a_failed_search_does_not_fail_the_collection(self):
        # On error `content` is an object, not a list: indexing it as a list would crash the
        # whole run instead of recording zero sources.
        answer = with_answer(probe, "ask_anthropic", ANTHROPIC_FAILED_SEARCH)
        self.assertEqual([], answer["urls"])
        self.assertIn("I found no sources", answer["text"])


class OpenAiTest(unittest.TestCase):
    def test_reads_the_message_and_the_annotations(self):
        answer = with_answer(probe, "ask_openai", OPENAI)
        self.assertIn("Alpha and Beta", answer["text"])
        self.assertEqual(["https://www.example.com/b"], answer["urls"])

    def test_ignores_items_that_are_not_messages(self):
        self.assertNotIn("web_search_call", with_answer(probe, "ask_openai", OPENAI)["text"])


class PerplexityTest(unittest.TestCase):
    def test_merges_search_results_and_citations(self):
        answer = with_answer(probe, "ask_perplexity", PERPLEXITY)
        self.assertEqual("Alpha and Beta.", answer["text"])
        self.assertEqual({"https://www.reddit.com/r/x", "https://example.com/c"}, set(answer["urls"]))


class DomainTest(unittest.TestCase):
    def test_strips_www_and_normalises(self):
        self.assertEqual("reddit.com", probe.domain("https://www.reddit.com/r/x"))
        self.assertEqual("example.com", probe.domain("https://example.com/a?b=1"))

    def test_a_string_that_is_not_an_address_does_not_blow_up(self):
        self.assertEqual("", probe.domain("not a url"))


class ReadAnswerTest(unittest.TestCase):
    def test_citation_order_and_competitors(self):
        reading = probe.read_answer("First Beta, then Sample, finally Alpha.",
                                    "Sample", ["Alpha", "Beta"])
        self.assertTrue(reading["brand_mentioned"])
        self.assertEqual(2, reading["brand_rank"], "Beta appears first")
        self.assertEqual(["Beta", "Alpha"], reading["competitors_mentioned"])

    def test_brand_absent(self):
        reading = probe.read_answer("Only Alpha here.", "Sample", ["Alpha"])
        self.assertFalse(reading["brand_mentioned"])
        self.assertIsNone(reading["brand_rank"])

    def test_a_name_inside_another_word_does_not_count(self):
        # "Samplemeter" is not "Sample": without the word boundary the brand would count as
        # mentioned every time a word containing it appears.
        reading = probe.read_answer("There is a Samplemeter.", "Sample", [])
        self.assertFalse(reading["brand_mentioned"])

    def test_case_does_not_matter(self):
        self.assertTrue(probe.read_answer("sample is fine", "Sample", [])["brand_mentioned"])


class ProvidersTest(unittest.TestCase):
    def test_every_provider_declares_function_model_and_variable(self):
        for name, (function, model, variable) in probe.PROVIDERS.items():
            with self.subTest(provider=name):
                self.assertTrue(callable(function))
                self.assertTrue(model)
                self.assertTrue(variable.endswith("_API_KEY"))

    def test_the_key_name_is_not_its_value(self):
        # The skill neither reads nor prints secrets: this only checks that the code looks up
        # an environment variable, not a value written inside it.
        source = SCRIPT.read_text()
        self.assertIn("os.environ.get('ANTHROPIC_API_KEY')", source)
        self.assertNotIn("sk-ant-", source)


if __name__ == "__main__":
    unittest.main()
