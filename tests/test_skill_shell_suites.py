#!/usr/bin/env python3
"""Runs the skills' shell suites together with the repository tests.

They were `test-*.sh` files that nobody ran: green the day they were written and then free to rot,
because the only way to notice was to remember to run them by hand. Here they run on every
`python3 -m unittest discover tests`.

Discovery is automatic: a new suite joins by itself, with no list to keep up to date.
"""

import pathlib
import subprocess
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SKILLS = ROOT / "skills"

# The suites work on temporary git repositories and on fixtures: no network, no real ticket.
# If one day a suite needs either, exclude it here instead of making it silent.
TIMEOUT_SECONDS = 300


def shell_suites():
    return sorted(SKILLS.glob("*/scripts/test-*.sh"))


class SkillShellSuitesTest(unittest.TestCase):
    def test_there_are_suites_to_run(self):
        self.assertTrue(shell_suites(), "no shell suite found: the glob no longer matches the files")

    def test_every_shell_suite_passes(self):
        for suite in shell_suites():
            name = f"{suite.parents[1].name}/{suite.name}"
            with self.subTest(suite=name):
                outcome = subprocess.run(
                    ["bash", str(suite)],
                    capture_output=True,
                    text=True,
                    timeout=TIMEOUT_SECONDS,
                    cwd=suite.parent,
                )
                # The exit code alone does not say where it broke: the real output is needed.
                self.assertEqual(
                    outcome.returncode,
                    0,
                    f"{name} failed (exit {outcome.returncode})\n"
                    f"--- stdout ---\n{outcome.stdout}\n--- stderr ---\n{outcome.stderr}",
                )
