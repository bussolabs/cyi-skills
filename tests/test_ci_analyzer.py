#!/usr/bin/env python3
"""Parsing in `ci_run_report.py`, on fixtures.

The script reads CI logs and workflows written by third parties: when it stops recognising a
format it does not blow up, it returns less, and the report comes out shorter with nobody noticing.
Only the pure functions are checked here: no network, no `gh`, no real run.
"""

import importlib.util
import pathlib
import sys
import tempfile
import unittest


# Loading the script would write a __pycache__ inside the skill folder: clutter in the repository,
# and above all bytecode that outlives a source edit. After swapping a regex for another of the
# same length, the test kept reading the old version and passed.
sys.dont_write_bytecode = True

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "skills/delivery-ci-analyze/scripts/ci_run_report.py"

spec = importlib.util.spec_from_file_location("ci_run_report", SCRIPT)
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)


class ScanLogTest(unittest.TestCase):
    """Line format: `job<TAB>step<TAB>timestamp message`, with a BOM on the first line."""

    def scan(self, lines):
        with tempfile.NamedTemporaryFile("w", suffix=".log", delete=False, encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
            path = f.name
        try:
            return ci.scan_log(path)
        finally:
            pathlib.Path(path).unlink()

    def test_recognises_known_patterns_and_counts_them(self):
        found = self.scan([
            "﻿test\tUNKNOWN STEP\t2026-08-14T10:00:00.0Z ##[error]Process completed with exit code 1",
            "test\tUNKNOWN STEP\t2026-08-14T10:00:01.0Z DEPRECATION WARNING: use something else",
            "test\tUNKNOWN STEP\t2026-08-14T10:00:02.0Z [DEPRECATION] this one too",
            "build\tUNKNOWN STEP\t2026-08-14T10:00:03.0Z Cache not found for input keys: gems-abc",
        ])
        self.assertEqual(1, found["error_marker"]["count"])
        self.assertEqual(2, found["rails_deprecation"]["count"], "both Rails deprecation forms count")
        self.assertEqual(1, found["cache_miss"]["count"])
        self.assertNotIn("cache_hit", found, "a miss must not turn into a hit")

    def test_first_line_bom_does_not_hide_the_first_error(self):
        found = self.scan(["﻿test\tUNKNOWN STEP\t2026-08-14T10:00:00.0Z ##[error]boom"])
        self.assertIn("error_marker", found)

    def test_keeps_the_job_and_at_most_two_examples(self):
        found = self.scan([
            f"test\tUNKNOWN STEP\t2026-08-14T10:00:0{i}.0Z ##[error]number {i}" for i in range(5)
        ])
        self.assertEqual(5, found["error_marker"]["count"])
        self.assertEqual(2, len(found["error_marker"]["examples"]), "the log stays on file: only the index here")
        self.assertEqual("test", found["error_marker"]["examples"][0]["job"])
        self.assertNotIn("2026-08-14T", found["error_marker"]["examples"][0]["text"], "the timestamp is stripped")

    def test_a_line_without_tabs_is_still_read(self):
        found = self.scan(["##[error]raw line without columns"])
        self.assertEqual(1, found["error_marker"]["count"])
        self.assertIsNone(found["error_marker"]["examples"][0]["job"])

    def test_a_clean_log_invents_nothing(self):
        self.assertEqual({}, self.scan(["test\tUNKNOWN STEP\t2026-08-14T10:00:00.0Z all good"]))


class JobKeyTest(unittest.TestCase):
    def test_strips_workflow_prefix_and_matrix_suffix(self):
        self.assertEqual("test", ci.job_key("ci / test (shard 1/4)"))
        self.assertEqual("test", ci.job_key("test"))
        self.assertEqual("build", ci.job_key("reusable / build"))


class SummarizeJobsTest(unittest.TestCase):
    def job(self, **kw):
        base = {
            "name": "ci / test",
            "conclusion": "success",
            "status": "completed",
            "created_at": "2026-08-14T10:00:00Z",
            "started_at": "2026-08-14T10:01:00Z",
            "completed_at": "2026-08-14T10:03:00Z",
            "steps": [],
        }
        base.update(kw)
        return base

    def test_measures_wait_and_execution(self):
        [j] = ci.summarize_jobs([self.job()], "2026-08-14T10:00:00Z", "2026-08-14T10:05:00Z")
        self.assertEqual(60, j["queue_s"], "one minute queued before a runner picked it up")
        self.assertEqual(120, j["exec_s"])
        self.assertEqual(120, j["slack_s"], "how long before the end of the run it finished")
        self.assertEqual("test", j["key"])

    def test_lists_only_the_failed_steps(self):
        steps = [
            {"name": "checkout", "conclusion": "success", "started_at": "2026-08-14T10:01:00Z",
             "completed_at": "2026-08-14T10:01:10Z"},
            {"name": "rspec", "conclusion": "failure", "started_at": "2026-08-14T10:01:10Z",
             "completed_at": "2026-08-14T10:03:00Z"},
        ]
        [j] = ci.summarize_jobs([self.job(steps=steps)], "2026-08-14T10:00:00Z", "2026-08-14T10:05:00Z")
        self.assertEqual(["rspec"], j["failed_steps"])
        self.assertEqual(110, j["steps"][1]["duration_s"])

    def test_a_job_still_running_invents_no_durations(self):
        [j] = ci.summarize_jobs(
            [self.job(completed_at=None, status="in_progress", conclusion=None)],
            "2026-08-14T10:00:00Z", None,
        )
        self.assertIsNone(j["exec_s"])
        self.assertIsNone(j["slack_s"])


class CriticalPathTest(unittest.TestCase):
    def jobs(self, *pairs):
        return [
            {"name": name, "key": ci.job_key(name), "exec_s": duration, "slack_s": 10}
            for name, duration in pairs
        ]

    def test_with_a_graph_it_follows_the_longest_chain(self):
        result = ci.critical_path(
            self.jobs(("lint", 30), ("test", 120), ("deploy", 20)),
            {"lint": [], "test": ["lint"], "deploy": ["test"]},
        )
        self.assertEqual("needs-graph", result["method"])
        self.assertEqual(["lint", "test", "deploy"], result["chain"])
        self.assertEqual(170, result["total_s"])

    def test_between_two_shards_the_slowest_counts_not_the_last(self):
        result = ci.critical_path(
            self.jobs(("test (shard 1/2)", 200), ("test (shard 2/2)", 10)),
            {"test": []},
        )
        self.assertEqual(200, result["total_s"], "they run in parallel: the slowest counts")

    def test_a_graph_that_does_not_cover_the_real_jobs_is_discarded(self):
        # With a reusable workflow, the caller file declares only `ci` while the real jobs live in
        # the template: a path computed on that graph would be made up.
        result = ci.critical_path(
            self.jobs(("test", 100), ("build", 90), ("deploy", 80)),
            {"ci": []},
        )
        self.assertEqual("slack-approximation", result["method"])
        self.assertIn("note", result, "the approximation must be declared, not presented as certain")

    def test_without_a_graph_it_falls_back_to_whoever_finishes_last(self):
        result = ci.critical_path(self.jobs(("test", 100)), None)
        self.assertEqual("slack-approximation", result["method"])


class NeedsGraphTest(unittest.TestCase):
    def setUp(self):
        if ci.yaml is None:
            self.skipTest("PyYAML is not installed: the script gives up on the graph, and says so")

    def test_reads_needs_as_string_and_as_list(self):
        graph = ci.build_needs_graph(
            "jobs:\n  lint: {}\n  test:\n    needs: lint\n  deploy:\n    needs: [lint, test]\n"
        )
        self.assertEqual([], graph["lint"])
        self.assertEqual(["lint"], graph["test"], "a string `needs` counts as a list of one")
        self.assertEqual(["lint", "test"], graph["deploy"])

    def test_merges_several_workflows_and_ignores_broken_yaml(self):
        graph = ci.build_needs_graph(
            "jobs:\n  lint: {}\n",
            "jobs:\n  test:\n    needs: lint\n",
            "this: [does not close",
            None,
        )
        self.assertEqual({"lint", "test"}, set(graph))

    def test_without_jobs_it_does_not_return_an_empty_graph(self):
        self.assertIsNone(ci.build_needs_graph("name: just a name\n"))


class TimeTest(unittest.TestCase):
    def test_duration_is_none_when_an_end_is_missing(self):
        self.assertIsNone(ci.seconds_between(None, "2026-08-14T10:00:00Z"))
        self.assertIsNone(ci.seconds_between("2026-08-14T10:00:00Z", None))

    def test_accepts_the_z_suffix_and_offsets(self):
        self.assertEqual(60, ci.seconds_between("2026-08-14T10:00:00Z", "2026-08-14T10:01:00Z"))
        self.assertEqual(
            60,
            ci.seconds_between("2026-08-14T12:00:00+02:00", "2026-08-14T12:01:00+02:00"),
        )
