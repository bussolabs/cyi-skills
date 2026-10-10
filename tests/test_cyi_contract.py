#!/usr/bin/env python3
"""Contract between the skills and the installed `cyi` CLI.

The skills spell out `cyi ... --flag` commands by hand; the CLI changes (0.29 renamed `--status-id`
to `--status`) and no test noticed, because the shell suites use a fake `cyi`. This test extracts
every `cyi <command> --flag` from the skills and compares it with the help of the real CLI: a
vanished command or a renamed flag turns this red, not production.

It does not touch the network: `cyi <cmd> --help` is local, and the daily update check is turned
off for these runs. Every help call has its own timeout and they run in parallel, so a slow machine
makes the module slower, never stuck. If `cyi` is not installed the whole module is skipped, with a
message saying so.
"""

import concurrent.futures
import functools
import os
import pathlib
import re
import shutil
import subprocess
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SKILLS = ROOT / "skills"
CYI = shutil.which("cyi")

# CLI topics whose contract is worth keeping. `run`, `login`, `whoami` have no flags that the
# skills use, and `cyi kb ask` is interactive.
TOPICS = (
    "tickets|kb|projects|errors|metrics|servers|logs|monitors|seo|seo-sites|releases|coverage|"
    "ideas|guidance|usage|secrets|environments|analytics|alerts|milestones|platforms"
)
USAGE = re.compile(rf"\bcyi ({TOPICS}) ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?([^`)|;\\\n]*)")
FLAG = re.compile(r"(?<![\w-])(--[a-z][a-z-]*)")
PLACEHOLDER_FLAGS = {"--help"}
# The update check is the only thing `--help` could fetch from the network.
CYI_ENV = {**os.environ, "CLOSEYOURIT_NO_UPDATE_CHECK": "1"}
HELP_TIMEOUT_SECONDS = 180
HELP_WORKERS = 8
TIMED_OUT = object()


def skill_texts():
    for path in sorted(SKILLS.rglob("*")):
        if not path.is_file() or "__pycache__" in path.parts:
            continue
        if path.suffix not in {".md", ".sh", ".txt", ".py", ".js", ".yaml"}:
            continue
        yield path, path.read_text(errors="ignore")


@functools.lru_cache(maxsize=None)
def help_of(command):
    """Help text of `cyi <command>`, None if the command does not exist, TIMED_OUT if it never answered."""
    try:
        out = subprocess.run(
            [CYI, *command.split(), "--help"],
            capture_output=True, text=True, timeout=HELP_TIMEOUT_SECONDS, env=CYI_ENV, stdin=subprocess.DEVNULL,
        )
    except subprocess.TimeoutExpired:
        return TIMED_OUT
    text = out.stdout + out.stderr
    if out.returncode != 0 or "not found" in text:
        return None
    return text


def usages():
    """Every (file, command, flags used) found in the skills. The third token is a subcommand only
    if `cyi topic cmd sub --help` really exists (e.g. `tickets lease claim`), otherwise it is an
    argument (e.g. `tickets show CODE`)."""
    found = []
    for path, text in skill_texts():
        text = re.sub(r'"[^"\n]*"', "", text)  # inside quotes there are titles, not flags
        found += [(path, match) for match in USAGE.findall(text)]
    candidates = {f"{topic} {cmd}" for _, (topic, cmd, _sub, _rest) in found}
    candidates |= {f"{topic} {cmd} {sub}" for _, (topic, cmd, sub, _rest) in found if sub}
    with concurrent.futures.ThreadPoolExecutor(max_workers=HELP_WORKERS) as pool:
        list(pool.map(help_of, sorted(candidates)))

    seen = {}
    for path, (topic, cmd, sub, rest) in found:
        command = f"{topic} {cmd}"
        if sub and help_of(f"{command} {sub}") not in (None, TIMED_OUT):
            command = f"{command} {sub}"
        flags = {f.split("=")[0] for f in FLAG.findall(rest)} - PLACEHOLDER_FLAGS
        key = (command, tuple(sorted(flags)))
        seen.setdefault(key, str(path.relative_to(ROOT)))
    return seen


@unittest.skipUnless(CYI, "the `cyi` CLI is not on PATH: install it to check the skills against the real commands")
class CyiContractTest(unittest.TestCase):
    def test_there_are_commands_to_check(self):
        self.assertTrue(usages(), "no cyi command found: the regex no longer matches the skills")

    def test_every_cyi_command_used_exists(self):
        for (command, _flags), origin in usages().items():
            with self.subTest(command=command, in_file=origin):
                text = help_of(command)
                self.assertIsNot(text, TIMED_OUT, f"`cyi {command} --help` did not answer in {HELP_TIMEOUT_SECONDS}s")
                self.assertIsNotNone(text, f"`cyi {command}` does not exist in the installed CLI")

    def test_every_flag_used_exists(self):
        for (command, flags), origin in usages().items():
            text = help_of(command)
            if text is None or text is TIMED_OUT:
                continue  # already reported by the test above
            for flag in flags:
                with self.subTest(command=command, flag=flag, in_file=origin):
                    self.assertRegex(
                        text,
                        rf"(?<![\w-]){re.escape(flag)}(?![\w-])",
                        f"`cyi {command} {flag}`: flag unknown to the installed CLI (renamed or removed?)",
                    )


if __name__ == "__main__":
    unittest.main()
