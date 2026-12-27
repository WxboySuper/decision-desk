<img src="public/icon.svg" width="64" height="64" alt="">

# Decision Desk Simulator

Play the **decision desk** on a randomized election night. Votes arrive county by county for President, Senate and
House, and you decide when to call each race, ahead of the AI networks and without being wrong.

Live (Cloudflare Worker): https://decision-desk-simulator.alex-miller-6464.workers.dev

Decision Desk Simulator is an original game. Its candidates are fictional, and its Studio Command broadcast
artwork, boards and Decision Desk mark are original project artwork. See [docs/ASSETS.md](docs/ASSETS.md) and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the provenance and licences of bundled assets.

## What it does
- **Every run is new:** fictional candidates, a new political landscape (waves, knife-edges, polling misses, realignments,
  strong independents), new polls and exit polls, and a new count. Real states and counties. The seed is shown, so a night can be replayed.
- **Realistic counting:** per-state pacing (Florida fast, Pennsylvania/Arizona/California slow), rural-first reporting,
  early/mail vs election-day tilt (red mirages and blue shifts), central-count cities.
- **County map** with Results / Swing vs 2024 / 2024 result layers, using real 2016/2020/2024 county results as the baseline.
- **Desk model** (Rookie / Analyst / Veteran assist levels) that blends polls, exit poll and the count so far.
- **Live-clock or turn-based play** (1/2/5/10 minute turns, a report between every turn) and **save points**.
- **Turn-based multiplayer** for up to 4 players plus two AI networks. Same seed, picks hidden until the turn resolves. New rooms pause between turns for a shared report: everyone sees the same Presidential/Senate call animations and results, House calls appear in the summary, and each player chooses **Ready for next turn**. The next-turn clock starts when everyone connected is ready (with a reconnect grace period for absent players). Existing rooms retain their original turn flow and running timers.

## Presidential primary season
Choose **Presidential primary season** during setup, or select it in a new multiplayer room. Cover either party with two to six named contenders. **Live results** shows the full field and candidate-colored state/county maps; **Delegates**, **Calendar**, and **Calls & score** keep the season organized.

Use **Next returns** to advance the count and skip off-days. Once every human network has called all races currently counting, the next advance completes those counts and stops at the next contest closing. Multiplayer turns reveal calls together and wait at a shared report before counting resumes. State calls play the projection cue and land on county results; a finalized delegate majority announces the nominee with the full theme.

The January–June calendar and statewide allocation rules are explicitly simulated: Democratic contests divide a 4,000-delegate pool proportionally at a 15% threshold; Republican contests use a 2,400-delegate pool, 20% proportional eligibility early, and winner-take-all from March 21. Remainder ties use roster order. Completed counts allocate delegates; partial counts produce separate estimates. A state call never assigns delegates. A season with no majority ends at a contested convention; convention balloting and unpledged delegates are outside this mode.

Primary generator version 1 is deterministic and saved with its roster. Existing general-election generator versions and saved games remain unchanged. Primary rooms require multiplayer protocol 6; general rooms retain protocol-5 compatibility.

## Full election cycle
Choose **Full election cycle** during setup to run a seeded nomination calendar (primaries and caucuses) for one or both parties, the conventions, and then election night with the nominees, all from one seed. See [docs/election-cycle.md](docs/election-cycle.md).

## Develop
Requires Node.js 22 or newer. From the repository root:

```bash
npm ci
npm run dev          # Vite dev server (the multiplayer API needs `npx wrangler dev` after a build)
npm test             # headless tests (determinism, calibration, saves, multiplayer, UI)
npm run build        # type-check (app + worker) and build to dist/
npm run deploy       # refuses to run outside CI: all deployments go through the GitHub Actions workflow
npm run mp:smoke     # multiplayer smoke test (MP_BASE_URL=<url>, default http://127.0.0.1:8787)
```

For a static solo preview only, build with `VITE_SOLO_PREVIEW=true npm run build`; the default build keeps
multiplayer enabled. The Windows desktop shell has its own build notes in [desktop/README.md](desktop/README.md).

## CI/CD

**All deployments go through CI.** Nobody deploys from a laptop: `npm run deploy` refuses to run outside GitHub Actions. To ship a change, merge a pull request to `main`; it goes out with the next timed release. To release at once, run `gh workflow run ci.yml --ref main`. See [AGENTS.md](AGENTS.md).

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every push and pull request on
GitHub-hosted runners: type-check (app and Worker), production build, and the test suite
(`npm test`), split into parallel shards from `tests/suites.json`. All jobs use GitHub-hosted runners. `CI summary` is
the single required check that passes only when every job passed or was legitimately skipped. Every 6 hours, if `main` has moved, a timed
run releases the website and the Windows app together: the installer is built first, then one job deploys to Cloudflare,
checks the live site and publishes the installer. If any step fails, nothing stays released.

Releases and the self-updating desktop app are documented in [docs/releases.md](docs/releases.md).
Dev pre-releases are published after every successful `main` CI run; stable releases are manual
`workflow_dispatch` runs or `v*` tags. Both release jobs only run in the public repository.

One-time setup (repository settings, Secrets and variables, Actions):

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `CLOUDFLARE_API_TOKEN` | A Cloudflare API token created from the **Edit Cloudflare Workers** template |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account id (`npx wrangler whoami` prints it) |

Desktop updater signing secrets (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) and the
updater public key setup are in [docs/releases.md](docs/releases.md).

Run the same checks locally with `npm run build && npm test`. `npm run test:rejoin` is a network test against a live room and is not part of CI. The slow statistical checks live in `npm run test:engine` and run in CI when `src/sim/` changes.

## Contributing

Issues and pull requests are welcome at [WxboySuper/decision-desk](https://github.com/WxboySuper/decision-desk). Before opening a pull request, read [AGENTS.md](AGENTS.md) and use the repository's pull request template: describe the scope first, add a `CHANGELOG.md` entry when the change touches behavior, the simulation, the UI or the build, and run `npm run build` and `npm test`. Changes to `src/sim/` should also run `npm run test:engine`, and any change to the simulation changes what a replayed night looks like, so mention it in the pull request.

Only add assets that you authored or that have a redistribution licence compatible with the project licence. Record any new third-party asset in [docs/ASSETS.md](docs/ASSETS.md) with its source, licence and bundled licence text.

## License

Decision Desk Simulator is free software: you can redistribute it and/or modify it under the terms of the **GNU
Affero General Public License v3.0** as published by the Free Software Foundation. See [LICENSE](LICENSE) for the full
licence text. The program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even
the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

Third-party assets and dependencies have their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
and [docs/ASSETS.md](docs/ASSETS.md).

## Contributors

Decision Desk Simulator is built by Alex Miller and @WeathermanAAA, with contributions from the community.

Copyright (c) 2026 Alex Miller, @WeathermanAAA and contributors.

## Data
`scripts/build-counties.mjs` builds `src/sim/counties.json` and `src/ui/geo.json` from public datasets:
[topojson/us-atlas](https://github.com/topojson/us-atlas) (county and state boundaries),
[plotly/datasets](https://github.com/plotly/datasets) (county populations) and
[tonmcg/US_County_Level_Election_Results_08-24](https://github.com/tonmcg/US_County_Level_Election_Results_08-24)
(2016/2020/2024 county presidential results). Candidates in the game are fictional.

City reference: [2024 Census Gazetteer files](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html).

Design notes for the simulation are in [DESIGN.md](DESIGN.md). Simulation code is in `src/sim`, UI in `src/ui`, and the
multiplayer Worker and Durable Object in `src/worker`.

How seeded scenarios are generated, versioned, and reported is documented in [Scenario generation](docs/scenario-generation.md).

## Audio credits

- Race and event cues use recordings by code_box, mansardian, Thejack288, Jay_You, Tuben and LulSayer. Their CC0 or CC BY 4.0 terms and source links are listed in [`public/audio/CREDITS.md`](public/audio/CREDITS.md). Freesound files are HQ preview encodes.
- Background music includes Beyond the Clouds by Matthew Pablo (CC BY 3.0), Miami Viceroy and Tech Live by Kevin MacLeod (CC BY 4.0), and CC0 or CC BY 4.0 Freesound tracks. See [`public/audio/music/CREDITS.md`](public/audio/music/CREDITS.md) for every author, source and licence. Freesound files are HQ preview encodes.
- Orchestral cue samples (trumpet, French horn, strings, flute, tuba, timpani) from the **FluidR3 GM** SoundFont by Frank Wen, via [MIDI.js Soundfonts](https://github.com/gleitz/midi-js-soundfonts), licensed under [Creative Commons: By Attribution 3.0](https://creativecommons.org/licenses/by/3.0/us/) (`public/audio/orchestra`).
- Everything else the observer broadcast plays (snare, bass drum, cymbals) is synthesized in the app.

The observer broadcast's credits button shows these credits in the app, and the files in `public/audio/` include the
attribution notices. Keep the credits visible while those audio files ship.

## Broadcast and Studio Command

The game's broadcast boards, projections, bulletins, chyrons and desk chrome use the original Studio Command design
system in [`docs/studio-command.md`](docs/studio-command.md). All board layouts, signal-grid fields, glass panels
and the Decision Desk mark in `public/broadcast/decision-desk-mark.svg` are authored for this project; no real
network's artwork or trade dress is used. The broadcast palette is kept separate from the site's light and dark
control themes.

- Single-click a state to select its race. Double-click it to open the real county map; Escape or **Whole US** zooms out.
- Every geographic, tile and district map shares the broadcast palette and border treatment, including swing and historical layers. City markers use Census Gazetteer place coordinates; state abbreviations use interior polygon anchors, with separate northeast callouts.
- County colors and details use the simulation's reported county batches, with the historical and swing layers under **Race desk → President map / Senate map**.
- **Live board** keeps the presentation visible. **Race desk** groups priorities, searchable races, historical maps and district views. **Calls & score** contains your record and standings.
- **Play tutorial** on the setup screen, or **How to play** during a solo game, opens a guided practice race. Learn to advance returns, select Ohio, open counties, read the evidence, confirm a call, and check its final score. Practice uses a separate game; an existing night is paused and preserved when you return. Replay it anytime from **Game → How to play**.
- Confirming a call automatically opens the full-screen **Projected winner** graphic for that race. Your called candidate appears first and state races open on counties. **Return to game** (or Escape) restores your desk; solo Live mode pauses during the graphic and resumes afterward. The final solo call shows its graphic before **See final results** completes the count. Multiplayer announces committed calls after resolution, not staged calls or reconnect history.
- Select a race, then **Analyze & call**. Current returns and call actions come first; county returns, trends, polling and rival calls expand only when needed. **Updates** opens the election wire.
- **Controls** groups time jumps and auto-pause preferences. **Game** groups saves, reports and new scenarios. The clock and primary play/next-turn action stay visible.
- The House and Senate overview use interactive semicircle seat graphics. The district grid remains available under **Race desk → House districts**.
- Fictional candidates retain their generated names. Hover over a portrait to upload a photo; uploads stay in that browser.
- **Dark mode / Light mode** changes the site controls and panels. Broadcast graphics and maps keep their broadcast palette, and the preference is remembered locally.
- Multiplayer, saves, turn reports, assistance levels, and all election modes remain available. New rooms and legacy rooms retain compatible scenario versions.

Design and asset notes: see [docs/ASSETS.md](docs/ASSETS.md). Map data sources are listed above and in the
`.SOURCE.md` files next to the generated data files.

The desktop app builds the same web bundle, so web and desktop show the same build number from the same commit.
See [desktop/README.md](desktop/README.md) for the native shell, output window and updater.
