# Staging release reference

How CloseYourIt ships to **staging**. The mechanism is not uniform across repos — detect the repo
kind and act accordingly. **The git tag IS the version** (no version file); `/version` returns the tag.

## The deterministic signal: prerelease vs stable tag

- **A PRERELEASE tag** `vX.Y.Z-beta.N` is cut ONLY where a staging channel exists. `release.sh`
  decides for you (`staging_channel`) — you do not:
  - `deploy` — the repo has `config/deploy.yml`: the tag starts the project's staging deploy on CI
    (typically followed by a smoke check of `/up` + `/version`).
  - `beta` — the repo **declares** a real beta channel, with the line `Staging channel: beta` in the
    `## CloseYourIt` section of its `AGENTS.md` or `CLAUDE.md`: the tag opens that channel (no deploy).
    Never guessed: assuming "artifact repo = beta channel" is rarely true.
  - `none` — everywhere else: the branch is merged to main and **no tag is cut**. Not a limitation: a
    tag there published the package to everyone as a normal version, or published the number written
    inside the project instead of the tag's, or moved the «latest» bookmark every machine follows, or
    did nothing at all without failing. `--tag` is optional when the channel is `none`: nobody has to
    invent a number that will not be used.

## Staging is not declared, it is read

`release.sh` does not write «released to staging». It goes and looks at the automated check that ran
on the merged commit, and reports what it saw. Four outcomes, and the report must carry the one that
happened:

- green **and it actually ran something** → it goes on, and the evidence carries `staging-proof: <id>`.
- red, **or green with every job skipped** → it stops: `blocked`, and a person decides. A check that
  executed nothing is green by construction; taking it as proof is the quietest way to declare tested
  what nobody tested.
- **no check exists on this repository** → it goes on, and the evidence says so in plain words. «There
  is no check here» is not «it went well», and the report must not let anyone read it as such.
- **could not look** (the service did not answer, or the check is still running) → the phase stays
  where it is: `blocked` with `reason` **and `retryable: true`**, so nobody is called for a network
  glitch. Under «what is needed from you», write that nothing is.
- Production is a **stable** tag `vX.Y.Z` (no `-`) — that is the **cyi:tickets-release-production** skill, not this one.

## The version is received, not chosen

**The number arrives with the assignment**, in the trusted section of your instruction, under
`# Numero di versione (deciso, non da scegliere)`. It is already the full prerelease tag —
`vX.Y.Z-beta.N`, counter included. Use exactly that string as `--tag`.

Do **not** read the latest tag, and do not work out which digit should move: that job moved to the server
which assigns the number inside the same transaction that hands you the work. Two
workings of the same repo used to read the same «latest tag» and pick the same name, and the second
one found out only when the push was rejected — after the merge to `main` had already happened.

If the section is not there — search the instruction for the exact heading first, and quote in
`reason` the heading you looked for — stop as `blocked` with `causa: "needs_decision"`: a person has
to look. Do not fall back to choosing one: a release phase is never dispatched without a number, so a
missing one means something upstream is wrong, and inventing a name is precisely the failure this
removes.

One exception, and it is the script's, not yours: on the already-released path `release.sh` reuses
the tag of the **same** version that already sits on the entry point or on a commit after it in
`main`, and cuts a new counter only when a release file had to be folded in now (a tag never moves).
The tag in the evidence is the one to report, not the one you asked for.

On most repos there is no version file to bump. If the repo carries a `CHANGELOG.md`, write the entry
now — under `## [X.Y.Z] - YYYY-MM-DD` (the stable part of the received number, without `-beta.N`),
moving there what sits under `## [Unreleased]`; if nothing is there, write the entry for this ticket in
the style the file already uses. Edit the file **in the worktree** with the file tools, never with a
command: `release.sh` carries it into the release commit. A non-empty `## [Unreleased]` alone is not
enough: production requires the exact heading on the sealed commit, and by then the entry can no
longer be added — skipping it stops production two phases later. If the repo carries no
`CHANGELOG.md`, nothing is asked and `release.sh` says so. The entries are user-facing and non-technical.

A repo that ships a plugin does have one: `.claude-plugin/plugin.json`. Set its `version` to the same
`X.Y.Z` in the worktree, with the file tools. `release.sh` carries in **only that number**: the
manifest on `main` is rewritten with the worktree's `version`, and every other line of the worktree
manifest stays out of the release. It stops — before any push or tag — if the manifest still declares
another number. That check is not decoration: the publish workflow compares manifest and tag, so a tag
cut on a stale manifest is created, pushed, and then publishes nothing, while every install stays on
the previous version and nobody notices.

## Sequence (see scripts/release.sh)

1. **Precondition**: read `prGate` (`pr_gate`), which answers with one of four facts.
   - `green` — at least one check ran and succeeded, none failed or is running, PR mergeable. Go on.
   - `red` — stop as `blocked`. The fix is to make CI pass, not to approve the PR.
   - `unverified` — this repo has no CI on pull requests. Release, but write it in the report: no
     check verified this code. It is not green.
   - `unknown` — you could not look (GitHub silent, or expected checks missing). Stop as `blocked`
     with `causa: "unreachable"`. Nobody has to decide anything: it is a retry, not a rejection.
     The field is `causa` and the value is `unreachable`: they are the ones the server reads
     (Agents::Attempts::Deliver#unreachable?) and the ones the typed contract allows. Any other
     spelling is silently ignored, and an absent `causa` means «a person is needed» — the opposite.

   The human approval is upstream, in CloseYourIt: this phase is dispatched only when
   `autopilot_approved_at` is set, so re-asking for a GitHub `reviewDecision` here duplicated a gate
   already passed — and could never be satisfied, since the PRs are authored by the operator's own
   account and GitHub forbids self-approval. An explicit `APPROVED` no longer short-circuits the
   gate: approving means "I want this work", not "the checks passed".
2. **Reconcile** `origin/main` (fast-forward only — other tickets push main concurrently).
3. **Merge** `ticket/<CODE>` into `main` cleanly (`--no-ff`, never force). On conflict: abort and report.
4. **Push** `main` (normal push, never `--force`).
5. **Tag** the merge commit with the prerelease tag (only where a staging channel exists) and **push the tag** → the project's CI deploys staging or opens the beta channel.
6. **Record** on the ticket with `cyi tickets comment` (the `Projects::Release` row is created by the CI
   deploy job from its per-environment token — `cyi` has no command that creates a release).
7. Emit the result. Do **not** wait for the staging deploy and its checks: the server watches them and opens cyi:tickets-release-production by itself.

## Constraints
- **Release-mode**: this step pushes `main` and tags, so it runs OUTSIDE the worktree/branch-push
  guardrails. It must still **never force-push** and **never deploy locally** — only tags trigger CI.
- `scripts/release.sh` is **dry-run by default**; pass `--execute` to actually merge/tag/push.
