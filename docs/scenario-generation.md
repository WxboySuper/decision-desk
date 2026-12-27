# Scenario generation

This guide follows the current code in `src/sim`. It distinguishes the older generators, which are kept to replay existing games, from the newer general-election and primary generators. The detailed v4 data contract and calibration notes live in [data-model-v4.md](data-model-v4.md).

## Seeds and reproducibility

`randomSeedString` in `src/sim/rng.ts` makes a six-character seed from an alphabet that omits ambiguous characters. A seed entered or received by the game is text. `hashSeed` applies 32-bit FNV-1a to that text, and `makeRng` in the same file creates a deterministic generator with `next`, `range`, `int`, `normal`, `fat`, `pick`, `chance`, `shuffle`, and `weighted` methods. `generateScenario` starts its legacy/main stream with `makeRng(hashSeed(opts.seed))`.

Every random choice consumes values from its stream in order. That includes environment and candidate draws, seat selection, polls, batch shares, and schedules. Changing a draw or its order changes later results, even when the edit looks unrelated. The fixture in `tests/fixtures/v3-hashes.json` protects old scenario output.

The generator uses separate streams when one feature must not shift another. Governor results use `${seed}:governors:1`; `generateScenario` says explicitly that this preserves federal races and Senate holdovers when governor coverage is added. General-election v4 creates prior, truth, and structure streams from `:prior:4`, `:truth:4`, and `:truth:4:structure`. Prior draws create desk-visible forecasts and expected vote patterns. Truth draws create realized votes and reporting variation. Structure draws build county-level effects and mode regimes. The optional `labTruthSalt` changes the v4 truth and structure streams without changing prior fields. Down-ballot v4 also makes streams by office and purpose in `rngFor`, so a Senate draw does not shift House or Governor draws. See `generateScenario`, `rngFor`, `makeSwingField`, and `persistModeRegime` in `src/sim/generate.ts` and `src/sim/structure.ts`.

Seed streams make the outcomes repeatable. They do not make the seed text a meaningful scenario label. Similar-looking seed strings have no promised relationship.

## Generator versions and compatibility

`generateScenario` defaults missing `generationVersion` to 3. Saves retain their version in `setupOf` (`src/ui/saves.ts`) and are rebuilt with that version in `Game.fromSave` (`src/sim/engine.ts`). Multiplayer rooms persist a generator version through `generationForRoom` and room validation in `src/shared/protocol.ts` and `src/worker/room.ts`.

| Version | General-election changes | Primary use and compatibility |
| --- | --- | --- |
| 1 | Original generator. Senate selection includes DC, and Senate holdovers use the version-1 counts and independent rate. | Default for old saves/rooms that have no version. Original primary format is primary version 1. |
| 2 | Excludes DC from Senate seat selection, sets Senate holdovers to `100 - up`, and lowers the independent holdover chance from 50% to 3%. The scenario builder has no separate `generationVersion === 2` branch beyond those shared version checks. | Primary version 2 uses `generatePrimaryV2` in `src/sim/primary-v2.ts`. |
| 3 | Adds the expanded archetype set and distributions, governor mode, excludes DC from Senate seat selection, and uses the v3 desk evidence/disagreement logic. | Default for solo general-election generation and older primary rooms. Primary version 3 runs the v2 primary generator path with a v3 configuration. |
| 4 | Uses separate prior/truth/structure draws for general-election contests, prior-world polls and forecasts, revised truth generation, and variable reporting schedules. | New multiplayer general-election rooms default to v4. Primary seasons can use generation version 4, while their saved roster config remains primary version 1, 2, or 3. |
| 5 | Adds shake-up truth changes and full election-cycle handoffs. | Cycle rooms use v5 and keep their own general-election handoff path. |
| 6 | Applies a separate `:counting:6` stream after the frozen v4/v5 generation path. Each state gets independent 0.25x-2.2x pace draws for its first, bulk, and tail batches, and one large county per night is delayed by 150-300 minutes. It changes report times only. | Saved v6 games and rooms keep it. Protocol 21 is required for v6 rooms. |
| 7 | Applies a `:counting:7` stream after the same frozen path. Each state draws a fast, steady or slow night, each county its own pace (so reporting order changes), and an early versus election-day swing of up to 30% of the smaller pile; one large county is delayed. Batch sizes and county totals are unchanged. | New solo general-election and primary nights and multiplayer general rooms use v7. Multiplayer primary and cycle rooms remain on their current paths. Protocol 22 is required for v7 rooms. |

V4 difficulty is independent of assist. Missing difficulty means `normal`, which produces the same scenario bytes as the mainline v4 generator. Calm, wild, and chaos draw a tag independently per contest at rates of about 1/60, 1/10, and 1/4; presidential, Senate, and governor contests have a 1.1x weight relative to House seats. A contest receives at most one tag. The catalog includes `slow-awkward-race` (the largest batches, holding over nine-tenths of votes, arrive last), `central-count-last`, `large-county-mail-dump`, `reversing-mirage` (a large early-vote tilt toward the eventual losing side is offset by later reports), `polls-early-disagree`, and `recount-margin`. Each draw uses `${seed}:modifiers:4` plus per-office and per-contest substreams. These draws happen after ordinary generation, so they do not move any existing random draws. They alter truth-side batch values or reporting times while leaving prior-world polls, forecasts, ratings, and expected reporting fields alone. Primary contests use the same rules; a recount-margin tag applies only if the top two prior expectations are within 8 points, otherwise that draw becomes a late central-count report. Contest metadata stays in the scenario for the after-night reveal; finalized telemetry exposes both per-contest modifiers and a night summary.

The compatibility rule is to leave old generation paths and their draw order frozen. `Game.fromSave` rejects unsupported versions and regenerates from the stored setup when loading a saved scenario. The fixture hashes in `tests/fixtures/v3-hashes.json` check the old generator output. Multiplayer compatibility is separately gated by protocol version in `src/shared/protocol.ts`; current defaults and protocol requirements are defined there, not inferred from the generation number alone. Protocol 14 is required to join a room using non-normal difficulty; older saved rooms without the option load as normal.

## General-election draw order

This is the top-level order in `generateScenario` (`src/sim/generate.ts`). Mode flags skip whole contest sections, so not every night consumes every draw.

1. Hash the seed, initialize the main stream, consume the legacy reserved integer draw, and set the election year. The current code assigns `year = 2028` directly.
2. Draw an archetype from the version-specific weighted list.
3. Draw initial `pollBias` and `houseDelta`, then apply archetype-specific values for `nat`, `pollBias`, `houseDelta`, and the independent candidate. Next draw incumbent party, `earlyShift`, exit bias, approval, issues, headline and national poll. V4 then builds its separate prior/truth/structure streams and their forecast and truth inputs.
4. Draw rivals, then derive the national scaling factor `k`, regional trends, and state margin values. For legacy versions, `k` is 0.55 to 0.75 for Realignment and 1 otherwise. In v3 and later, `k` is -1 for Upside-down night, -0.2 to 0.65 for Realignment, -0.6 to 0.75 for Chaos map, 0.35 to 0.8 for Knife-edge, and 1 otherwise. `k` multiplies the state's 2024 lean. A negative value reverses it; a value between 0 and 1 reduces its influence.
5. Generate presidential contests state by state. Presidential and Senate counties share geography and schedule in the legacy path. V4 builds presidential prior and truth data separately.
6. Generate Maine and Nebraska congressional-district presidential contests when those states' presidential contests are enabled. The district margin offsets are drawn within this section.
7. Select Senate seats and generate Senate contests. The legacy path selects 32 to 36 states. V4 does this from its Senate prior stream.
8. Generate all House districts if House mode is enabled. The v4 down-ballot builder creates House units in its own office stream.
9. Generate Governors if enabled. The legacy path uses the isolated `${seed}:governors:1` stream. V4 handles Governor as a separate down-ballot office.
10. Sort contests, apply saved/custom presidential names, compress v4 batch times, and return the scenario.

Some environment fields are deliberately version-dependent. In v4, `outEnv.nat`, `earlyShift`, and `nationalPoll` are overwritten with prior-only values. The earlier archetype-driven `nat`, `pollBias`, and `houseDelta` still exist in setup code, but they are not all used by v4 forecast and truth construction in the same way as legacy. Read the v4 prior/truth sections before treating an `Env` field as a realized driver.

## Archetypes and state margins

Generation versions 1 and 2 choose among seven archetypes with weights 28/12/12/12/12/12/12 percent: Knife-edge, Blue wave, Red wave, Polling miss, Third-party shake-up, Realignment, and Split decision. Version 3 and later choose among ten: Grounded election 28%, Knife-edge 12%, Blue wave 10%, Red wave 10%, Polling miss 8%, Third-party shake-up 8%, Realignment 8%, Split decision 6%, Chaos map 6%, and Upside-down night 4%.

In the table, `nat` is the legacy national D-minus-R shift in points; positive favors Democrats. `pollBias` shifts legacy poll results, positive in the Democratic direction. `earlyShift` is the initial early/mail D tilt in points. `k` scales each state's 2024 lean. `regionSd` and `stateSd` are standard deviations in points for regional and state-level additions. Independent share is the national share assigned to a strong independent in the relevant version.

| Archetype | Weight v1-v2 / v3-v4 | Parameters set by the archetype | Expected qualitative outcome in the legacy path |
| --- | --- | --- | --- |
| Grounded election | n/a / 28% | v3+: `nat ~ N(0,4)`; `k=1`, `regionSd=3`, `stateSd=3.5`. | State map mostly follows 2024 leans, with modest national, regional, and local variation. |
| Knife-edge | 28% / 12% | v1-v2: `nat ~ N(0,1.2)`. v3+: `nat ~ N(0,1.8)`; `k` 0.35-0.8, `regionSd=2`, `stateSd=3.5`. | Close national environment; v3+ compresses the partisan lean map. |
| Blue wave | 12% / 10% | `nat` 5-10 in v1-v2, 6-16 in v3+; default `k=1`. | Positive national Democratic movement, larger in v3+. |
| Red wave | 12% / 10% | `nat` -10 to -5 in v1-v2, -16 to -6 in v3+; default `k=1`. | Negative national Democratic movement, larger in v3+. |
| Polling miss | 12% / 8% | `nat ~ N(0,3)` and signed `pollBias` 3.5-6 in v1-v2; `nat ~ N(0,4)` and signed `pollBias` 4-9 in v3+. | Polls systematically miss in one direction in legacy `addContest`. V4's polling and truth layers have separate construction; consult [data-model-v4.md](data-model-v4.md). |
| Third-party shake-up | 12% / 8% | `nat ~ N(0,3)` and independent share 8-20% in v1-v2; `nat ~ N(0,4)` and share 10-24% in v3+. | A strong independent can compete, especially in their home state where county share is multiplied. |
| Realignment | 12% / 8% | `nat ~ N(0,3.5)` v1-v2; `N(0,5)` v3+; `k` .55-.75 (v1-v2), -.2-.65 (v3+); `regionSd` 4.5 or 7; `stateSd` 3.5. | State lean influence can weaken or reverse; regional shifts are larger. |
| Split decision | 12% / 6% | `nat ~ N(0,3)` and signed `houseDelta` 4-7 v1-v2; `nat ~ N(0,4)` and signed `houseDelta` 5-10 v3+. | Presidential environment and House environment can point in different directions. |
| Chaos map | n/a / 6% | `nat` uniform -28..28, `pollBias ~ N(0,8)`, `houseDelta` -14..14; `k` -0.6..0.75, `regionSd=13`, `stateSd=12`. | Widely varied state map and chamber outcomes. |
| Upside-down night | n/a / 4% | `nat ~ N(0,5)`, `pollBias` 8-14, `earlyShift` -28 to -18; `k=-1`, `regionSd=5`, `stateSd=5`. | Legacy map reverses historical state leans; early/mail ballots tilt Republican while the overall election environment can differ. |

Outside those archetype overrides, initial `pollBias ~ N(0,2)`, `houseDelta ~ N(0,1.5)`, `earlyShift ~ N(6,5)` except Upside-down night, which draws its negative range, `exitBias ~ N(0.8,1.5)`, and approval is an integer from 36 to 60. In the legacy map, regional trends use the selected `regionSd`; each state then adds `r.fat(0,stateSd,0.06,2.3)`. The fat draw has a 6% chance to use 2.3 times the standard deviation, giving most states ordinary noise and a small number larger departures. V4 uses its separate truth structure and county-level fat-tailed error; details are in [data-model-v4.md](data-model-v4.md).

The scenario audit in issue #33 also measured how much final outcomes differed across short runs. Its 200-seed pool and 3,000 resampled runs used the default generator at the time of that audit, before the current v4 streams and timing variation. These are historical audit results, not a v4 guarantee:

| Measure | 2-night run | 5-night run | 10-night run |
| --- | ---: | ---: | ---: |
| Distinct scenario types | 1.9 | 3.8 | 5.8 |
| Democratic electoral-vote spread, max minus min | 79 | 164 | 222 |
| Runs where one party wins every presidential race | 52% | 10% | 1% |
| Distinct President/Senate/House control combinations | 1.8 of 2 | 3.2 of 5 | 4.3 of 10 |
| House Democratic-seat spread | 57 | 120 | 165 |
| Runs where Ohio goes the same way every night | 77% | 48% | 24% |
| Near-duplicate pairs | 6.9% | 6.5% | 6.8% |

The audit found outcomes varied more than counting timelines: across its full pool Democratic electoral votes ranged from 20 to 469, while most states' time to 50% counted had a coefficient of variation near 0.1. The audit does not give outcome frequencies by archetype. The archetype table above is therefore a reading of current parameters, not an archetype-stratified Monte Carlo claim. V4's current calibration scans and their sampling methods are in [data-model-v4.md](data-model-v4.md). Do not treat the legacy `addContest` behavior as the intended v4 data model.

## From state margins to county votes and times

`STATES` in `src/sim/data.ts` supplies the state lean, turnout, region, poll-close hour, House seats, and `CountingProfile`. A profile contains `first`, `bulk`, and `tail` minutes after close; expected early/mail and late fractions; a probability that mail arrives first; and an optional central-count flag. The profile is hand-tuned per state. For example, Florida has short `first` and `bulk` values, while California, Arizona, Nevada and Washington have long tails and high early/mail shares.

Legacy `buildUnits` in `src/sim/generate.ts` weights counties using historical vote totals when available, otherwise population scaled to state turnout. It uses county history and population size to form a baseline margin and urban value, then recenters county margins around the state margin. `makeUnit` turns the county margin into prior and realized candidate shares, applies type-specific tilts and noise, allocates expected turnout across reporting parts, and creates vote batches. Batch types are 0 early/mail, 1 election day, and 2 late/provisional. Unit final votes are the sum of its batches.

`countyReportingParts` in `src/sim/reporting.ts` decides the legacy batch schedule. It draws whether mail is first, derives election-day timing from the `bulk` milestone and urban score, splits election-day ballots into one or more batches, and puts type-2 batches between the bulk period and `tail`. For central-count profiles, the first three counties have one consolidated election-day batch. `makeUnit` converts minutes since close to game minutes from 6 PM ET and sorts batches by time. `presCountProfile` scales overlapping early and late shares back to a combined 95% when necessary, leaving at least 5% election-day share.

This mix can create a red mirage when early reported batches favor Republicans and a later election-day or mail batch favors Democrats, or a blue shift for the reverse. In legacy generation, early tilt starts at `env.earlyShift`; election-day and late tilts are drawn separately, with election-day tilt compensating to keep the total weighted tilt near zero. This is a mechanism, not a guarantee that every state reverses. V4 draws prior expected mode tilts separately from truth mode tilts, and its schedules vary by seed. Storylines can flip early-vote tilt, change late blocks, create photo finishes, or add slow-count tails. See `buildPresUnitsV4`, `buildDownBallotUnitsV4`, and `compressV4BatchTimes` in `src/sim/generate.ts`, plus the v4 account in [data-model-v4.md](data-model-v4.md).

## Polls, exit polls, and desk assistance

Legacy `addContest` in `src/sim/generate.ts` first totals the batches to compute the true final margin. It chooses poll count partly from that margin, then centers each poll on the true margin plus `env.pollBias` and sampling noise. Its poll average weights sample size and days out, and `preExpect` combines the poll average with county priors. With no polls, the legacy `preExpect` adds part of `env.nat` to the county prior. The legacy exit poll also uses the true margin plus `exitBias` and noise. These values are accurate descriptions of versions 1-3 code, but are an intentional mismatch with the no-spoilers design requested in issue #33.

General-election v4 builds polls from a prior-only poll world in `src/sim/polling-v4.ts`. `addContestV4` and `addDownBallotContestV4` use prior shares, forecast margins, and expected type shifts for desk fields; truth draws produce realized votes separately. `modelFor` in `src/sim/engine.ts` dispatches v4 races to `modelV4`. That model consumes prior information and counted batches, not `finalVotes`, `winner`, or unreleased batches. The model's confidence and calibration are version-specific; the full equations and scans are documented in [data-model-v4.md](data-model-v4.md).

Assistance controls what the player sees, not what is generated. The setup labels call these Guided (rookie), Analyst, and Expert (veteran). Guided shows model confidence and ready hints. Analyst keeps projections, outstanding-vote analysis, and what the trailing candidate needs, but hides the confidence percentage. Expert hides the model and its suggestions, leaving reported results, polls, and other raw race data. The UI gates are in `src/ui/common.tsx`, `src/ui/LiveSidebar.tsx`, `src/ui/RaceBoard.tsx`, and `src/ui/RaceDetail.tsx`. Rival call confidence rules are engine logic, not the assistance setting.

## Primary seasons

`generatePrimaryScenario` in `src/sim/primary.ts` selects the primary generator path. Primary version 1 is the original single-stream season. Primary version 2 calls `generatePrimaryV2` from `src/sim/primary-v2.ts`, which separates known campaign support and polling error from later county truth draws. Primary version 3 uses the same v2 generator implementation under a new saved primary version for compatibility and multiplayer protocol requirements. Version 4 uses a v3-built setup shell and passes it to `generatePrimaryV4` in `src/sim/primary-v4.ts`; the roster remains in the primary configuration, while the generated season uses the fixed calendar and delegate rules in `primary.ts`. `primaryModelV4` projects all candidates from priors and counted batch prefixes. The primary `version` field in saved options remains 1, 2, or 3; generation version 4 selects the v4 generator/model path.

Do not conflate the primary calendar and delegate rules with how generated vote information is presented. The calendar, state calls, delegate estimates, and clinch display are described in [primary-presentation.md](primary-presentation.md). The v4 prior/truth split and primary calibration are in [data-model-v4.md](data-model-v4.md).

## Code and intent disagreements

- General-election versions 1-3 use final results to generate polls, poll counts, exit polls, and parts of pre-election expectations in `addContest`. That conflicts with the later no-spoilers rule in issue #33. Existing paths remain for replay compatibility; v4 uses the separate prior/truth architecture.
- `generateScenario` contains an `r.int(0,8)` draw before assigning `year = 2028`. The draw does not choose the year. The comment says 2024 and 2020 are the previous presidential elections; the assignment agrees with that comment, but the unused draw can mislead readers into thinking the year varies.
- Version 4 leaves `outEnv.pollBias` and `outEnv.houseDelta` from the initial archetype setup, while the v4 prior/truth builders use separate prior and truth values. Those fields should not be read as proof that a v4 poll or House forecast was shifted by the displayed environment value.
- In primary versions 1 and 2, the older primary code builds final results and prior-related values in the same generator path. Version 4 has the explicit prior/truth split. See [data-model-v4.md](data-model-v4.md) and [primary-presentation.md](primary-presentation.md).
