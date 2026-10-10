#!/usr/bin/env python3
"""Invariants of the published skills."""

import json
import pathlib
import re
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SKILLS = ROOT / "skills"
HOME = pathlib.Path.home()
# A literal home directory of any user, on macOS or Linux, at the start of a path.
HOME_DIR_PATH = re.compile(r"(?<![\w.~$-])/(?:home|Users)/[A-Za-z][\w.-]*/")

SECRET_PATTERNS = [
    (re.compile(r"\bcyi_(u|a|ah|p)_[A-Za-z0-9]{8,}"), "CloseYourIt token"),
    (re.compile(r"\bghp_[A-Za-z0-9]{20,}"), "GitHub token"),
    (re.compile(r"\bsk-[A-Za-z0-9]{20,}"), "API key"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "AWS key"),
    (re.compile(r"BEGIN [A-Z ]*PRIVATE KEY"), "private key"),
    (re.compile(r'CLAUDE_CODE_OAUTH_TOKEN"?\s*[:=]\s*"[^"]{10,}'), "OAuth token with a value"),
]


def published_skills():
    # `shared/` holds resources the skills use; it is not a skill.
    return sorted(p for p in SKILLS.iterdir() if p.is_dir() and p.name != "shared")


class SharedSkillsTest(unittest.TestCase):
    def test_every_skill_has_its_skill_md(self):
        for skill in published_skills():
            with self.subTest(skill=skill.name):
                self.assertTrue((skill / "SKILL.md").is_file(), "a folder without SKILL.md is not a skill")

    def test_every_skill_is_in_the_catalog(self):
        catalog = {entry["name"] for entry in json.loads((ROOT / "catalog.json").read_text())["skills"]}
        for skill in published_skills():
            with self.subTest(skill=skill.name):
                self.assertIn(skill.name, catalog)


class SecretsTest(unittest.TestCase):
    def test_no_secret_in_the_published_files(self):
        skipped = {".git", "__pycache__", ".DS_Store", "node_modules"}
        for path in ROOT.rglob("*"):
            if not path.is_file() or any(part in skipped for part in path.parts):
                continue
            if path.suffix in {".png", ".jpg", ".gif", ".ico", ".zip"}:
                continue
            try:
                content = path.read_text()
            except (UnicodeDecodeError, OSError):
                continue
            for pattern, label in SECRET_PATTERNS:
                with self.subTest(file=str(path.relative_to(ROOT)), kind=label):
                    self.assertIsNone(pattern.search(content), f"{label} inside a published file")


class SkillStandardsTest(unittest.TestCase):
    """Conventions that keep the skills readable as a single family. Born from an audit: section
    names in four variants, five copies of the same protocol, absolute paths tied to one machine."""

    OLD_HEADERS = ("## Instradamento obbligatorio", "## Required routing", "## Scegliere la modalità",
                   "## Output finale", "## Contratto del report")
    PROTOCOL = SKILLS / "tickets-manage/references/protocollo-audit.md"
    AUDIT_SKILLS = ("code-bugs-hunt", "delivery-ci-analyze", "product-seo-audit",
                    "product-geo-audit", "product-audit", "observability-errors-triage",
                    "product-milestones-plan")

    def test_no_absolute_machine_path(self):
        for skill in published_skills():
            for path in skill.rglob("*"):
                if not path.is_file() or path.suffix not in {".md", ".py", ".sh", ".js", ".json", ".txt", ".yaml"}:
                    continue
                text = path.read_text(errors="ignore")
                with self.subTest(file=str(path.relative_to(ROOT))):
                    self.assertNotIn(str(HOME) + "/", text, "use $CLOSEYOURIT_REPOS_ROOT: no fallback path for whoever gets the skills")
                    self.assertIsNone(HOME_DIR_PATH.search(text), "an absolute path into a home directory belongs to one machine")

    def test_standard_section_names(self):
        for skill in published_skills():
            text = (skill / "SKILL.md").read_text()
            with self.subTest(skill=skill.name):
                for old in self.OLD_HEADERS:
                    self.assertNotIn(old + "\n", text, f"use the standard name instead of '{old}'")

    def test_audit_skills_cite_the_common_protocol(self):
        self.assertTrue(self.PROTOCOL.is_file())
        for name in self.AUDIT_SKILLS:
            with self.subTest(skill=name):
                self.assertIn("protocollo-audit.md", (SKILLS / name / "SKILL.md").read_text())

    def test_every_skill_has_openai_yaml(self):
        for skill in published_skills():
            with self.subTest(skill=skill.name):
                self.assertTrue((skill / "agents/openai.yaml").is_file())

    def test_skill_map_names_every_skill_with_how_it_starts(self):
        """The map is the human's index: a skill missing from it, or shown with the wrong way to
        start it, is a skill nobody reaches."""
        skill_map = (SKILLS / "setup-map/SKILL.md").read_text()
        for skill in published_skills():
            if skill.name == "setup-map":
                continue
            user_only = "disable-model-invocation: true" in (skill / "SKILL.md").read_text()
            expected = f"`/cyi:{skill.name}`" if user_only else f"`cyi:{skill.name}`"
            with self.subTest(skill=skill.name):
                self.assertIn(expected, skill_map, f"the skill map must name {expected}")

    def test_knowledge_base_paths_go_through_the_variable(self):
        """Another user points CLOSEYOURIT_KB_ROOT at their own knowledge base. A path written out,
        even as a fallback, hands this machine's layout to whoever gets the skills."""
        hardcoded = re.compile(r"commons/knowledge-base|(?<![\w$/])knowledge-base/(global|troubleshooting|infra|projects|stacks)/")
        for skill in published_skills():
            for path in skill.rglob("*.md"):
                for line in path.read_text().splitlines():
                    with self.subTest(file=str(path.relative_to(ROOT)), line=line.strip()[:80]):
                        self.assertIsNone(hardcoded.search(line), "write $CLOSEYOURIT_KB_ROOT/...")

    # Ceilings that keep a skill from sliding back after the trims of October 2026: detail belongs
    # in references/, and a model-facing description is paid on every turn.
    SKILL_BODY_MAX_LINES = 130
    DESCRIPTION_MAX_CHARS = 300

    def test_skill_body_stays_short(self):
        for skill in published_skills():
            text = (skill / "SKILL.md").read_text()
            body = text.split("\n---\n", 1)[-1]
            with self.subTest(skill=skill.name):
                self.assertLessEqual(
                    body.count("\n"), self.SKILL_BODY_MAX_LINES, "move detail into references/ behind a pointer"
                )

    def test_model_facing_description_stays_short(self):
        for skill in published_skills():
            text = (skill / "SKILL.md").read_text()
            if "disable-model-invocation: true" in text:
                continue
            description = re.search(r"(?m)^description:\s*(.*)$", text).group(1).strip().strip('"')
            with self.subTest(skill=skill.name):
                self.assertLessEqual(len(description), self.DESCRIPTION_MAX_CHARS)

    def test_every_numbered_phase_ends_with_done_when(self):
        """A phase without a checkable end invites the agent to stop early."""
        for skill in published_skills():
            # a "## " inside a fenced example is not a heading
            text = re.sub(r"(?ms)^```.*?^```", "", (skill / "SKILL.md").read_text())
            sections = re.split(r"(?m)^(?=## )", text)
            for section in sections:
                heading = section.splitlines()[0] if section else ""
                if not re.match(r"## \d+\.", heading):
                    continue
                with self.subTest(skill=skill.name, phase=heading):
                    self.assertIn("**Fatto quando:**", section, f"«{heading}» has no «Fatto quando» line")


if __name__ == "__main__":
    unittest.main()
