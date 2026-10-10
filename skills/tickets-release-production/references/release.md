# Production release reference

How CloseYourIt promotes a ticket to **production**, after staging is green. **The git tag IS the
version.** No merge happens here (cyi:tickets-release-staging already merged the ticket to `main`).

## The signal: a STABLE tag

- **Production = a STABLE tag** `vX.Y.Z` (no `-`), created on the **same commit** that went green in
  staging. That commit is **received** (`--sha`, 40 lowercase hex), never chosen here.
  - Deployed repo (`config/deploy.yml`, `repoKind: deploy`): the stable tag starts the project's own
    production workflow on CI — typically a changelog check, any approval it declares, the deploy and
    a smoke check. The deploy runs from CI only.
  - Artifact repo: the stable tag publishes the **stable channel** (no deploy).

## Three hard gates before production actually ships

1. **CHANGELOG** (any repo whose commit carries one): `CHANGELOG.md` must contain `## [X.Y.Z]`, or a
   CI changelog check fails the run. `release.sh` refuses to tag if it's missing.
2. **Package manifest** (plugin repo): if the commit carries `.claude-plugin/plugin.json`, its
   `version` must be exactly the tag without the leading `v`. The publish workflow compares the two
   and stops when they differ, so a tag on a stale manifest is created, pushed — and publishes
   nothing, while the flow reports "released" and installs keep the previous version.
   `release.sh` refuses to tag before that can happen.
3. **Manual human approval, where the project's workflow declares one** (for example a protected
   GitHub Environment): the stable tag does not ship until a person approves it there. Surface this to
   the operator — cutting the tag is not the same as shipping.

## Sequence (see scripts/release.sh)

1. **Precondition**: you received the version and the sealed commit, in the trusted section of your
   instruction (`# Numero di versione (deciso, non da scegliere)`, assigned by the server).
   If either is missing, stop and return `blocked` — there is no flag to assert staging, no fallback
   to the latest tag for the number, and no fallback to the tip of `main` for the commit: the tip
   moves between the staging check and the publish, and whatever landed meanwhile would ship unseen. The
   real gate is the checks the project's CI runs on the published version: its deploy or publish job
   waits for them.
2. `release.sh` checks the one thing it can check locally: the received commit is already part of
   `origin/main`. It does **not** require a prerelease tag on it — most projects never cut one, and
   requiring it would mean production never starts there again.
3. `release.sh` asks the repo, not the repo kind: if the commit being tagged carries a `CHANGELOG.md`,
   the `## [X.Y.Z]` entry is required and the run stops **before** the tag if it is missing; if it
   carries none, nothing is required and the EVIDENCE says so. Copy `changelog_entry` from that
   EVIDENCE — it is not yours to confirm. Same question, same moment, for `.claude-plugin/plugin.json`
   when the commit carries one: the declared `version` must equal the tag, and the EVIDENCE prints it
   as `manifest:`.
4. Create the **stable** tag on that commit and **push the tag** → the project's CI runs its production workflow.
5. If that workflow asks for a manual approval, tell the operator a **person must approve it** before production ships.
6. Record on the ticket with `cyi tickets comment`.

## Constraints
- **Release-mode**: pushes a tag (outside the worktree/branch-push guardrails). Never force-push,
  never deploy locally — only tags trigger CI.
- `scripts/release.sh` is **dry-run by default**; pass `--execute` to actually tag/push.
