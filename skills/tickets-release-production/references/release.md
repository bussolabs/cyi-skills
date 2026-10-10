# Production release reference

How CloseYourIt promotes a ticket to **production**, after staging is green. **The git tag IS the
version.** No merge happens here (cyi:tickets-release-staging already merged the ticket to `main`).

## The signal: a STABLE tag

- **Production = a STABLE tag** `vX.Y.Z` (no `-`), created on the **same commit** that went green in
  staging. That commit is **received** (`--sha`, 40 lowercase hex), never chosen here.
  - Kamal repo (closeyourit-rails): the stable tag runs, in one CI workflow,
    `staging redeploy → check-changelog → e2e-system → deploy-production → smoke-prod`.
  - Artifact repo (closeyourit-automator): the stable tag publishes the **stable channel** (no deploy).

## Three hard gates before production actually ships

1. **CHANGELOG** (Kamal repo): `CHANGELOG.md` must contain `## [X.Y.Z]` or the CI `check-changelog`
   job fails the run. `release.sh` refuses to tag if it's missing.
2. **Package manifest** (plugin repo): if the commit carries `.claude-plugin/plugin.json`, its
   `version` must be exactly the tag without the leading `v`. The publish workflow compares the two
   and stops when they differ, so a tag on a stale manifest is created, pushed — and publishes
   nothing, while the flow reports "released" and installs keep the previous version (CYSK-31).
   `release.sh` refuses to tag before that can happen.
3. **Manual human approval**: the stable tag does **not** auto-ship. CI pauses at the `test` GitHub
   Environment for a human to approve; only then do the system specs run and production deploys.
   Surface this to the operator — cutting the tag is not the same as shipping.

## Sequence (see scripts/release.sh)

1. **Precondition**: you received the version and the sealed commit, in the trusted section of your
   instruction (`# Numero di versione (deciso, non da scegliere)`, assigned by the server — CYRA-621).
   If either is missing, stop and return `blocked` — there is no flag to assert staging, no fallback
   to the latest tag for the number, and no fallback to the tip of `main` for the commit: the tip
   moves between the staging check and the publish, and whatever landed meanwhile would ship unseen. The real gate is the checks that run on the published version: the Kamal stable tag
   re-runs `deploy-staging` + `smoke-staging` on that commit and `deploy-production` waits for both;
   the artifact repo's `publish` waits for `release-smoke`.
2. `release.sh` checks the one thing it can check locally: the received commit is already part of
   `origin/main`. It does **not** require a prerelease tag on it — six of the eight projects never cut
   one, and requiring it would mean production never starts there again.
3. `release.sh` asks the repo, not the repo kind: if the commit being tagged carries a `CHANGELOG.md`,
   the `## [X.Y.Z]` entry is required and the run stops **before** the tag if it is missing; if it
   carries none, nothing is required and the EVIDENCE says so. Copy `changelog_entry` from that
   EVIDENCE — it is not yours to confirm. Same question, same moment, for `.claude-plugin/plugin.json`
   when the commit carries one: the declared `version` must equal the tag, and the EVIDENCE prints it
   as `manifest:`.
4. Create the **stable** tag on that commit and **push the tag** → CI runs the prod chain.
5. Tell the operator a **human must approve the `test` environment** before production ships.
6. Record on the ticket with `cyi tickets comment`.

## Constraints
- **Release-mode**: pushes a tag (outside the worktree/branch-push guardrails). Never force-push,
  never deploy locally — only tags trigger CI.
- `scripts/release.sh` is **dry-run by default**; pass `--execute` to actually tag/push.
