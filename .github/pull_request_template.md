## 🎯 Scope
<!-- Required. Write this before the work starts. -->
**Covers:**
-

**Does not cover:**
-

Out-of-scope work goes in a separate PR or a GitHub issue, never in this PR. Every review comment (OCR included) is checked against this section.

## 🔎 Result
<!-- One or two plain sentences, key result first. -->

## 🛠️ What changed and why
<!-- Short sections, lists or tables where they help. Name files and functions, e.g. `src/ui/BroadcasterDesk.tsx`. -->

**What it affects:** <!-- players, crew rooms, the control room, observer view, sim output, build, deploy -->

### 🧭 Areas touched
<!-- Tick what applies. The first three are separate UIs: a change in one is never carried into another, so say which one this is. -->
- [ ] Playing desk UI
- [ ] Observer UI
- [ ] Broadcaster control room (`src/ui/BroadcasterDesk.tsx` and friends)
- [ ] Crew rooms or multiplayer (`src/worker`, `src/shared`, room ops, room clock)
- [ ] Sim (`src/sim/`)
- [ ] Docs, CI or tooling only

**Sim:** <!-- If `src/sim/` changed: which generation versions change, and how replayed nights differ (older versions stay byte-identical). Otherwise write "no sim change". -->

**Rooms and saves:** <!-- If room ops, the room clock, saves or shared types changed: do existing saved games and live rooms still load and replay at their stamped sim minute? Otherwise write "not touched". -->

**UI:** <!-- For visible changes, add before and after screenshots. Text must contrast with its background in both themes. -->

## ✅ How it was tested
<!-- What you ran and the results. New test files are listed in `tests/suites.json`. -->
- [ ] `npm run build` (type-checks app and worker, then Vite build)
- [ ] `npm test`
- [ ] `npm run test:engine` (required if `src/sim/` changed)
- [ ] Tried it in the running app (UI changes), or said why not

## 📝 Changelog
- [ ] Entry added under `## Unreleased` in `CHANGELOG.md`, ending with this PR's number, plus a **Sim** line if replayed nights change
- [ ] No changelog needed (refactor, tests-only or docs-only), reason:
- [ ] `no-changelog` label added, only if CI's Changelog job would otherwise fail for a PR that truly needs no entry

Do not put build numbers or dates in the changelog. CI owns build numbers.

## 🚀 Deploy
Merging to `main` deploys through CI (`.github/workflows/ci.yml`). Never run `wrangler deploy` or `npm run deploy` by hand. This PR is verified, not deployed.

## 🔗 Follow-ups
<!-- Issues opened for out-of-scope review comments, as "Out of scope for this PR, tracked in #N". Write "none" if there are none. Link the issues this PR closes or relates to. -->

---
Authored by: <model ID> via <Claude Code | Codex CLI | OpenCode>
