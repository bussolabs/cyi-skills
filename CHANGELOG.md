# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.0.0] - 2027-01-01

- **Removed: the three machine steps** — `tickets-implement`, `tickets-release-staging` and `tickets-release-production` are gone: only the retired agent host ran them. Use `tickets-autopilot` to work a ticket and `delivery-releases-cut` to release it.

- **Retired commands** — `tickets-manage` no longer names `cyi agents tokens` or the ticket eligibility choice, which CloseYourIt removed.

## [1.1.2] - 2026-12-22

- **Codex plugin version** — The Codex manifest now declares the same version as the Claude one.

## [1.1.1] - 2026-12-22

- **One owner per ticket** — `tickets-manage` now blocks a ticket for the machines before a session works it by hand, so the same work is not done twice.

## [1.1.0] - 2026-12-17

- **New skill `closeyourit-design-system`** — The rules and `Ui::` components for closeyourit-rails pages now ship with the plugin, with two review points: honest result texts and waiting signals that match how long an action takes (CYRA-1151).

- **Guides from the CLI** — `tickets-autopilot`, `tickets-triage` and `tickets-plan` now point to `cyi skills get <guide>`, so the steps always match the installed CLI. Their old workflows and scripts are gone; the release script now lives in `delivery-releases-cut` (CYCL-81).

- Interrupts stop the driver after releasing its lease. A repeat run reports any existing ticket branch or worktree in the heartbeat and preserves it for review (CYSK-48).

- Release updates only the project version constant in Ruby, TypeScript, Dart and Python. Ambiguous or unsupported declarations stop the release before the changelog changes (CYSK-50).

- Staging picks a free beta number and recognizes published stable tags that contain the approved work. Delivery skips sandbox placeholders and the pnpm store (CYSK-49).

- **New skill `kb-supersede`** — When a decision replaces an old choice, it finds the stale knowledge in the knowledge base, the CloseYourIt KB and agent memories, fixes it or marks it as history, and records the change.

## [1.0.0] - 2026-10-09

- **First public release** — 22 skills for CloseYourIt in one plugin, for Claude Code and Codex.
