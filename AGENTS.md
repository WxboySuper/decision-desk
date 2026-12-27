# Working in this repo

## Deployments go through CI. Always.

Production (the Cloudflare Worker) is deployed **only** by the GitHub Actions workflow
[`.github/workflows/ci.yml`](.github/workflows/ci.yml). Do not deploy from a machine.

- **Never run `wrangler deploy`** (or `npx wrangler deploy`, or `npm run deploy` outside CI) to ship to production,
  not even "just once" and not even to verify something. `npm run deploy` refuses to run outside GitHub Actions.
- To ship a change: open a pull request and get it merged to `main`. CI type-checks, builds and tests (including
  multiplayer against a local server). **Merging does not release.** A timer releases `main` every 6 hours (`53 3,9,15,21`
  UTC) if it has moved since the last Dev release: the website and desktop app together.
- Releases are all or nothing. Never add a step that ships one platform without the others; anything that can fail
  belongs before the release job, and the release job undoes what it shipped if a step fails.
- To release now (an urgent fix, or `main` again): `gh workflow run ci.yml --ref main`.
- Pull requests are verified but never released.
- Never put Cloudflare credentials anywhere but the repository secret/variable (`CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`).

## Before you open a PR
Add your `CHANGELOG.md` entry (see below), then run:
```bash
npm run build   # type-check app + worker, then the Vite build
npm test        # simulation, tutorial, vote-flow and turn-status tests
```
`npm test` is the fast gate: if it passes, the build and the app work. The slow statistical checks (generator, model, difficulty calibration, telemetry) are `npm run test:engine`; run it when you change `src/sim/`. CI runs it automatically for those changes, and `npm run test:all` runs both.
`npm run test:rejoin` and `npm run mp:smoke` talk to a live multiplayer server; they are not part of `npm test`.

## Build numbers belong to CI
- Every CI build gets a build number: the GitHub Actions run number (`github.run_number`) plus the short commit SHA.
  CI passes them to the Vite build as `BUILD_NUMBER` and `BUILD_SHA`; they are published in `/version.json`
  (`{ id, number, sha }`) and shown, faint, in the Decision Desk heading ("build 123 · abc1234").
- Local builds show "dev build". **Do not hand-edit, bump, hardcode or commit a build number**, and do not add a
  version file for it. If you need to refer to a build in a PR, quote the one CI printed.
- `id` in `/version.json` is the separate per-build token that the stale-tab banner and the deploy check compare;
  leave it alone.

## Identify yourself (agents)
Everything an agent posts publicly on GitHub (PRs and descriptions, review replies, comments, issues, edits) must end
with this line, using your exact model ID and the harness you run in (`Claude Code`, `Codex CLI`, `OpenCode`, ...):

`Authored by: <model ID> via <harness>`

Commits you create end with a `Co-Authored-By:` trailer naming the model. Do not leave the line out or use a generic
name. When you delegate to another agent that can post to GitHub, tell it to follow this rule with its own model and
harness.

## Pull request scope and review comments
- Every PR description starts with a written **Scope** (see `.github/pull_request_template.md`): what it covers and what it does not. Write it before the work starts. Out-of-scope work gets a separate PR or a GitHub issue, never a place in the current PR.
- Check every review comment (OCR and others) against the Scope:
  - **In scope and valid:** fix it, reply, resolve.
  - **In scope and not valid:** reply with why, resolve.
  - **Out of scope and valid:** open a GitHub issue through the GraphQL API (`gh api graphql`) with every field filled in (labels, type, project, milestone, the way the repo organizes issues). Reply on the thread "Out of scope for this PR, tracked in #N", then resolve it.
  - **Out of scope and not valid:** reply with why, resolve.
- A review comment never widens the PR.
- Merge with a merge commit, never squash or rebase. Commit messages follow Conventional Commits.

## Changelog is required
- [`CHANGELOG.md`](CHANGELOG.md) is the player- and developer-facing history. **Every pull request that changes behavior,
  the simulation, the UI or the build adds an entry under `## Unreleased`**, in the same PR, under Added, Changed, Fixed
  or Sim. Refactors, tests-only and docs-only PRs may skip it; say "no changelog needed" in the PR description if so.
  CI (`Changelog entry` job) fails a PR that touches `src/`, `vite.config.ts`, `package.json`, `wrangler.*` or deploy scripts without
  a `CHANGELOG.md` change; the `no-changelog` label skips it for the rare case that truly needs no entry.
- Write what someone would notice, one line each, ending with the PR number (`(#123)`). Anything that changes what a
  replayed night looks like also gets a **Sim** line.
- When a change is something players would care about, also add a plain line to `src/ui/whats-new.ts`, the hand-picked list shown in the game.
- Do not put build numbers in the changelog (CI owns them). When changes ship, a maintainer moves the Unreleased entries
  under a dated heading; agents do not invent dates or version numbers.
- Do not rewrite or delete other people's entries. Keep it terse and factual.

## Other things to know
- The simulation is deterministic from a seed and is shared by every multiplayer client. A change to the sim changes
  what a replayed night looks like, so mention it in the PR.
- The server (`src/worker`) only coordinates turns; the game runs in each browser.
- Other people push to this repo. Pull and rebase before pushing, and never force-push `main`.

## Optional account sync secrets
Account sync is disabled until the Worker has `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `SESSION_SECRET` bindings. Set them with `wrangler secret put NAME` for the Worker environment; never add values to source, `.dev.vars`, or commits. Keep `SYNC_ENABLED=false` to turn the account endpoints off. Setup and callback details are in `docs/accounts.md`.
