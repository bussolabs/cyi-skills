#!/usr/bin/env python3
"""Every chapter of closeyourit-design-system carries the same seven sections, so a page built from
any of them has its rules, its example, its known mistakes and its checklist."""

import pathlib
import re
import unittest


SKILL = pathlib.Path(__file__).resolve().parents[1] / "skills/closeyourit-design-system"
SECTIONS = [
    "Read first",
    "Shape",
    "Rule → component",
    "Never",
    "Example",
    "Reference page and what not to copy",
    "Checklist",
]


def chapters():
    return sorted(p for p in SKILL.glob("*.md") if p.name != "SKILL.md")


def headings(path):
    return re.findall(r"^## (.+)$", path.read_text(), flags=re.MULTILINE)


def section(path, title):
    text = path.read_text()
    match = re.search(rf"^## {re.escape(title)}\n(.*?)(?=^## |\Z)", text, flags=re.MULTILINE | re.DOTALL)
    return match.group(1) if match else ""


class DesignSystemChaptersTest(unittest.TestCase):
    def test_review_checks_results_and_the_full_waiting_scale(self):
        checklist = section(SKILL / "states.md", "Checklist")
        self.assertIn("Check not run", checklist)
        self.assertIn("verified", checklist)
        self.assertIn("under 100 ms", checklist)
        self.assertIn("100 ms to 1 s", checklist)
        self.assertIn("over 1 s through 3 s", checklist)
        self.assertIn("over 3 s", checklist)
        self.assertIn("actual phase", checklist)
        self.assertIn("Cancel and Close", checklist)
        self.assertIn("no accent color or visible shortcut", checklist)

    def test_every_chapter_has_the_seven_sections_in_order(self):
        for path in chapters():
            with self.subTest(chapter=path.name):
                found = [title for title in headings(path) if title in SECTIONS]
                self.assertEqual(SECTIONS, found, "copy the sections from chapter-template.md")

    def test_every_example_is_erb(self):
        for path in chapters():
            with self.subTest(chapter=path.name):
                self.assertIn("```erb", section(path, "Example"))

    def test_every_checklist_item_cites_a_code(self):
        for path in chapters():
            if path.name == "chapter-template.md":
                continue
            for line in section(path, "Checklist").splitlines():
                if line.startswith("- [ ]"):
                    with self.subTest(chapter=path.name, item=line):
                        self.assertRegex(line, r"\([A-Z]\d+")

    def test_every_chapter_is_routed_from_the_skill(self):
        routing = (SKILL / "SKILL.md").read_text()
        for path in chapters():
            if path.name == "chapter-template.md":
                continue
            with self.subTest(chapter=path.name):
                self.assertIn(f"`{path.name}`", routing)


if __name__ == "__main__":
    unittest.main()
