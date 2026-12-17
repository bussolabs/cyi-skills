---
name: tickets-triage
disable-model-invocation: true
description: >-
  Triage a CloseYourIt ticket before anyone works it: read it, classify it, ask only the missing decisions. The steps ship with the cyi CLI: this skill only points to `cyi skills get triage`.
---

# CloseYourIt Triage

The instructions for this work ship with the `cyi` CLI, so they always match the installed
version. Print them and follow them:

    cyi skills get triage

`cyi skills list` shows every guide. If `skills` is an unknown command, the CLI is older than
0.47.0: update it with `npm install -g @bussolabs/closeyourit-cli`.
