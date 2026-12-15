# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

- Interrupts stop the driver after releasing its lease. A repeat run reports any existing ticket branch or worktree in the heartbeat and preserves it for review (CYSK-48).

- Release updates only the project version constant in Ruby, TypeScript, Dart and Python. Ambiguous or unsupported declarations stop the release before the changelog changes (CYSK-50).

- Staging picks a free beta number and recognizes published stable tags that contain the approved work. Delivery skips sandbox placeholders and the pnpm store (CYSK-49).

- **New skill `kb-supersede`** — When a decision replaces an old choice, it finds the stale knowledge in the knowledge base, the CloseYourIt KB and agent memories, fixes it or marks it as history, and records the change.

## [1.0.0] - 2026-10-09

- **First public release** — 22 skills for CloseYourIt in one plugin, for Claude Code and Codex.
