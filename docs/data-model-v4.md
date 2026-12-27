# Data model v4 (work in progress)

Status: **draft / WIP**. Tracks issues #33 (data system rewrite), #42 (counting variability), #43 (desk models), #32 (storylines).
This document is the agreed design. Nothing here ships to players until the local lab build has been played and reviewed.

## Problem
The first v4 prototype tied polls and exit polls to the realized result and let a few public fields inherit truth-side values.
That made poll errors unrealistically small and weakened the separation between what a desk knows and what voters do.
The current generator builds all desk inputs from the prior stream and draws the result independently around that prior.

## Principles
1. **Firewall.** Anything the player or the desk model can see is derived only from (a) pre-election information and (b) votes
   already counted. It must not read `finalVotes`, `winner`, the true margin, the true national environment (`env.nat`), future
   (uncounted) batches, or storyline flags.
2. **Two independent random streams from one seed.** Stream A is the *prior world* (what a desk could know). Stream B is the
   *truth*, drawn around the prior, plus storylines. Stream A never sees stream B.
3. **Variability must be visible in 5-10 nights**, not only in aggregate. Each seed differs at every stage, not just the headline.
4. **Confidence is a decision score**, not a win probability. 0% means "cannot make a call yet"; below 50% never means the other
   candidate is favored. All v4 race kinds use the same low-count ceiling, with a smooth transition from 10% to 15% counted.
5. **Edge cases are first class:** razor-thin races that hinge on identifiable last blocks (affidavit, late mail, cure, overseas),
   and races that take days.

## Pipeline
```
seed -> stream A: prior world -> forecast, polls, ratings, exit-poll model, expected batch pattern
     -> stream B: truth = prior + national/regional/state/county shocks + storylines + stochastic ballot noise
                 -> reporting schedule (per-night pace, order, early/election-day gap, late ballots)
firewall: UI and model receive counted votes + prior information only
```
History blends real 2016/2020/2024 results with seeded drift; the blend weight varies per seed and region.

## Polls, exit polls, and race ratings

Every v4 poll and rating is generated from the prior world. A keyed `seed:prior:4` substream draws a polling regime
(usually steady, sometimes unusually sharp, noisy, or nationally wrong), a shared national polling error, regional and
state errors, and per-pollster house effects. Every poll in one state or seat shares the relevant components. Polls also
vary by field date, likely/registered/adult population, sample size, sponsor, method noise, undecided share, and herding
toward the public polling average. Dates closer to election day carry more weight and the modeled campaign trend moves
older polls away from the current forecast.

The public poll average weights disclosed pollster quality, sample size, population and recency. It adjusts only for
publicly known pollster lean and sponsor; the desk does not know the realized per-seed house effects or polling errors.
Pollster weight is capped so a pollster with many releases cannot dominate. Undecideds are allocated using prior shares.
All presidential states are polled, most Senate and Governor races are polled, and House polls are concentrated in
competitive seats. Some House seats have no polls; competitive seats generally have one to three.

Exit polls are samples from the prior forecast with early-vote mode bias, area and demographic noise, and sampling error.
They appear for presidential, Senate and Governor races, plus a small share of House races in large states. Ratings use
the forecast, the public poll average, forecast uncertainty, seeded rater bias and hysteresis. Neither exit polls nor
ratings read the final margin.

Down-ballot race forecasts include candidate-strength and ticket-splitting signals drawn from the prior stream. The
truth stream adds independent residuals to those signals. A shared state swing is also drawn independently, but uses the
same partial state-realization rule as presidential results; Senate, Governor and House no longer receive a full hidden
state swing on top of their seat residuals. This keeps office-level correlation while making seat polling informative.

The 30-seed poll-error check compares each public poll average with the final two-party margin. Errors are measured in
percentage points; the shared national component makes average error vary by night. This sample produced:

| Kind | Poll coverage | Mean error | RMS error |
|---|---:|---:|---:|
| PRES | 100.0% | -0.04 | 4.88 |
| PRES_CD | 28.0% | -2.28 | 6.54 |
| SEN | 75.4% | -0.31 | 6.59 |
| GOV | 69.4% | -0.37 | 8.43 |
| HOU | 12.6% | -0.57 | 7.89 |

Rating shares and the rate at which `ratingParty` disagreed with the final winner in the same 30-seed run were:

| Kind | Safe | Likely | Lean | Toss-up | Wrong party |
|---|---:|---:|---:|---:|---:|
| PRES | 55.4% | 20.4% | 15.2% | 9.0% | 5.10% |
| PRES_CD | 53.3% | 24.0% | 15.3% | 7.3% | 6.67% |
| SEN | 60.7% | 22.4% | 13.2% | 3.7% | 5.00% |
| GOV | 74.5% | 13.6% | 8.8% | 3.0% | 3.64% |
| HOU | 61.5% | 22.4% | 14.1% | 2.0% | 4.51% |

Night-average polling error SD was PRES 2.69 (range -8.34 to 6.59), SEN 2.82 (-8.61 to 5.69), GOV 3.92 (-11.73 to
6.05), and HOU 2.59 (-5.79 to 6.17). Thus the shared error produces both good and poor polling nights for each office.
The 200-seed check reported 5.09 points RMS error for presidential polls and 5.69 for exit polls. These errors come
from independent prior and truth streams, not from setting polls to the outcome.

## Confidence model (call confidence)
- Forecast `F +/- sigma_p` (about 9.5 pts on a state margin; wider with no polls). Never centered on the truth.
- **Expectation as trend.** Compare each counted batch to the expected batch pattern for that race; average the surprise across many
  batches, weighting consistent shifts above erratic ones. Early-vote surprises are discounted until election-day vote arrives.
- **Two readings until election-day vote arrives:** (A) the shift is real, (B) it is only vote-type tilt. Weighted by how much
  election-day vote is missing. At least 5% of expected election-day votes must be reported before a prior-safe forecast can
  remove that safeguard; competitive races can require up to 25%. Race volatility sets how much confirmation a race needs.
- **Vote-mass information.** Each counted batch's surprise is weighted by its actual D/R vote mass. Effective observations use
  `max(0.05, capped counted vote mass / average expected unit votes)`. A batch contributes in proportion to its size, capped at
  three average units so one report cannot dominate. The statewide surprise still projects across expected outstanding votes
  using the simple vote-weighted update; a county-basis residual regression was tested and removed because it did not improve
  wrong-call rates or call timing in the 14-seed paired scan.
- **Low-count and report-size safeguards.** Below 10% counted, the cap is `0.30 + (0.90 - 0.30) * share / 0.10`. From 10% to
  15%, a smoothstep blends that cap into the raw score. Report increases are limited to 0.149 when a report crosses 10%, when
  a report adds less than 3.5% of expected votes (4% after 20% counted for non-district contests), or while a competitive race
  has prior margin under 15 points. First-report increases have a 0.134 cap (0.149 for PRES_CD). Completed counts remain
  conclusive. These limits preserve early calls for safe races while curbing mix-driven jumps.
- **Uncertainty is proportional to the vote still out**, plus the unknown size and lean of late ballots, plus a recount-band floor
  (about 0.25 pt).
- Score: `C = (2*Phi(|m|/sd) - 1) * f(evidence)`; `f` starts near 0.30 with no votes and unlocks as information accumulates.
  A deliberate humility factor (about 1.25x on `sd`) keeps stated confidence conservative.
- Late-ballot window and razor-thin races: model identifiable outstanding blocks (size and lean uncertain), report which block holds
  the most remaining uncertainty, and let confidence collapse in one step when the decisive block reports.

## Storylines (shake-ups)
The truth stream draws 0-3 storylines per night, with the count scaled by the night's national shock. `Scenario.lab.storylines` keeps the compact labels and the optional
`storylineDetails` entries name their states, magnitudes, descriptions, and affected units. The six kinds are early-vote flip,
regional surge, polling miss, turnout shock, photo finish, and late-ballot window. State and regional shifts also affect Senate,
Governor, and House truth where those contests exist. Turnout shocks change urban county chunks, early-vote flips change early
batches, and photo finishes and late windows alter the selected race's report schedule or late batch. The reveal is written
after desk inputs are fixed. The model never reads storyline labels or flags.

Presidential truth margins vary around the prior forecast using independent national, regional, state, structural and
storyline shocks. Their residual scale is smaller than the first v4 prototype: this keeps statewide poll-average RMS error
near five points while retaining nights with noticeable shared errors and occasional large misses. A seeded outlier draw
and storylines still allow unusual outcomes. Senate, Governor and House truth retain their wider office and seat effects.
Forecast SD values remain 9.5 points with polls and 12 points without them.

V4 reporting schedules use truth-stream draws for first, bulk, and tail pace, county order, slow-count tails, and the state-level
mail-first choice. Per-type vote shares, `unit.expected`, and `expShare` remain on the prior stream. Reported batch timing is
truth-stream dependent, as required for per-night schedule variation; the desk sees only the counted batch prefix. Later:
realignment, cure/provisional deadlines, ranked-choice tabulation, court-ordered recount.

For v4, batch minutes are monotonically remapped after schedule generation with a logarithmic curve after the first 4.5 hours
following each contest close. Storyline and slow-count tails receive a smooth extension; one selected slow-count state may extend
past 72 hours, while all batches remain capped at 168 hours. This gives ordinary mail-heavy and western states a varied 20-48 hour
tail, and reserves later finishes for named photo-finish, late-ballot-window, or slow-count causes. The remap changes timing only:
it preserves each unit's batch order and leaves votes and desk-visible inputs unchanged. The post-game reveal identifies slow-count
states and the exact last-reporting units for photo-finish and late-ballot-window storylines.

## Design judgments

Real county history and public demographics supply the simulation's structure: which places tend to move together, how regional
swings cluster, and how ballot modes can split across reporting batches. They do not supply the election's outcomes. Each night
draws county-history blending, coalition loadings, regional bumps, state urban gradients, and the truth mode regime from the
truth stream. The blend of real county history varies by seed. `structureStrength` varies by seed and can make those effects
modest or extreme. Scenarios may be deliberately unrealistic. Never calibrate the generator to replay 2016, 2020, or 2024.

The desk's expected early/mail, election-day, and late pattern comes from a separate prior-stream mode regime that represents
the previous cycle. The truth mode usually persists with seeded drift, while a small share of nights draw a different regime.
The desk sees only its derived `shiftHat` values. It never reads the truth regime or the realized batch tilts.

For presidential and down-ballot reporting, overlapping legacy early and late fractions are proportionally scaled to leave at
least a 5% election-day share. This keeps every reporting type represented without changing batch types.

## Primary model

Generation version 4 applies to solo primary seasons. Stream A (`seed:prior:4`) builds candidate support priors, county and
vote-type shares, expected turnout, polls, ratings, and planned report counts. These values do not use primary results. Stream B
(`seed:truth:4`) draws candidate momentum, local upsets, regional and home-state strength, withdrawals, realized county votes,
vote-type shifts, late-count surprises, and per-seed reporting timing. `labTruthSalt` changes only stream B for firewall checks.
Candidate names and the simulated calendar and delegate rules remain fixed by the saved primary setup.

The desk does not receive exit polls generated from realized primary results. It receives the prior forecast fields, expected vote
counts, expected early/election-day/late shares, and prior vote shares by candidate and vote type. The scheduled number of county
reports is part of the prior; stream B changes their timing while keeping that count fixed. The displayed season horizon is fixed
so truth-stream schedule changes do not alter setup-visible data. A withdrawn candidate remains on the ballot display, while
later truth batches stop assigning votes to that candidate. The prior still treats the candidate as active, so withdrawal affects
results without rewriting prior fields.

`primaryModelV4` projects all candidates from those priors and each county's counted batch prefix. It does not read final votes,
the hidden winner, or unreleased batch data. Its multi-candidate decision score compares the projected leader with every challenger
and includes delegate thresholds and viability. Proportional contests estimate delegates for viable candidates; winner-take-all
contests project the full delegation to the modeled state leader.

The primary prior uses a 0.055 statewide swing standard deviation, with remaining-vote spread adjusted for early-only returns and
narrow projected leads. These variance terms preserve early-vote/election-day caution and keep close projected leads uncertain
without adding another confidence cutoff. The existing decision-score ramp is unchanged: it starts at 0.30 with no votes and
approaches 0.90 as counted vote rises to 10%; it cannot reach 0.90 below 10%. A completed unique result is conclusive, while exact
ties remain uncallable. In the truth stream, the first and bulk timing milestones have 8-hour and 36-hour floors, so live desks
observe more counted prefixes during the reporting window; mail-first early ballots can arrive sooner. Report counts stay in the
prior stream, while the report timing remains truth-stream-only.

### Primary calibration

The scan runs 16 fixed seeds for each party (32 live-mode seasons), four candidates per season, and every contest in the 51-state
calendar. Each season advances through 500 equally spaced readings from time zero to `scenario.endT`; every reading inspects every
contest's `callConfidence` and `pctIn`. Final margin is the final vote-share difference between the leader and runner-up. Buckets
are `<3`, `3-8`, `8-15`, `15-30`, and `30+` percentage points. A contest that never reaches 0.90 is assigned 100% for the median;
“callable by 50%” uses the first reading at or above 0.90. A wrong-leader contest is one whose modeled leader differs from the
final winner at any reading at or above 0.90. The test checks every reading for non-finite values and any 0.90 reading below
10% counted.

| Final lead | Before: median first call | Before: callable by 50% | Before: wrong leaders | After: median first call | After: callable by 50% | After: wrong leaders |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| <3 pts | 99.0% | 0.0% | 0/202 | 99.0% | 0.0% | 0/201 |
| 3-8 pts | 96.5% | 0.0% | 0/314 | 94.7% | 2.9% | 0/314 |
| 8-15 pts | 94.9% | 0.0% | 0/382 | 58.4% | 34.2% | 0/386 |
| 15-30 pts | 93.8% | 0.0% | 0/422 | 39.8% | 76.6% | 0/419 |
| 30+ pts | 92.8% | 0.3% | 0/312 | 30.5% | 90.4% | 0/312 |

The before scan used the original 0.30 primary swing prior and the original report timing. The after scan records 816,000 readings:
zero calls at or above 0.90 below 10% counted, 0/1,632 wrong leaders among contests reaching 0.90, and no NaN values. No contest
under a 3-point final margin was called before 90% counted. The new bucket assertions live in `tests/primary-v4.test.ts`.

## Down-ballot model

Generation version 4 builds Senate, Governor, and House contests from independent per-office random streams. Each office has a
prior stream for candidates, county and district priors, expected turnout, expected reporting shares, polls, exit polls, ratings,
and forecast fields. Its truth stream controls final votes and per-office schedule draws; a separate structure substream controls
county effects and ballot noise. `labTruthSalt` changes truth and structure draws without changing a race's desk-visible fields.
Generation versions 1-3 keep their original generator and random draw sequence.

Senate uses a seed-deterministic set of 32-36 states. Governor follows `GOVERNOR_STATES_2028`. House builds all 435 district
contests from county chunks in each state's `COUNTY_DATA`. County units expose FIPS history and six `county-basis`
covariates. The shared `SwingField`, state urban gradient, regional effects, and drifting truth mode regime connect each
down-ballot race to the presidential truth in its state. The prior mode regime remains the desk's last-cycle expectation; the
truth regime usually persists with drift and can draw a surprise regime.

Each down-ballot truth margin combines a shared state swing with seat or district effects. Candidate strength and ticket
splitting are forecast from prior-only signals, then receive independent truth residuals: Senate candidate/ticket residual
SDs are 3.0/1.8 points; Governor residuals are 4.0/4.5; House residuals are 2.8/2.5 plus a 2.2-point district residual.
Incumbency also receives a small truth residual. House district structure is centered within each state before candidate
and incumbency effects. Viable independents and minor-party candidates keep their own forecast and truth vote shares.

Every down-ballot contest has `forecast: { margin, sd, volatility }`. Forecast SDs were reduced to track the smaller hidden
state and seat residuals: competitive Senate and House forecasts use 9.5 points, Governor uses 11, and safer contests step
down by two or 1.5 points. The v4 model reads only those forecast fields, prior unit data, and counted batch prefixes. It uses the same early-vote,
election-day, disagreement, and low-count rules as the presidential model. A conservative 0.85 cap applies only while a
viable third-party candidate is on a down-ballot contest; two-way races are not capped.

The table compares the 14-seed all-mode scan before and after the down-ballot correction. Both scans use the same seeds,
15-minute reading schedule, and desk-visible expected-vote denominator. A wrong race is one with any wrong-leader reading
among the races that ever reached `>= 0.90`.

| Kind | Median first `>= 0.90`, before → after | Wrong races, before → after |
|---|---:|---:|
| PRES | ~58% → 46.4% | 2 / 709 (0.28%) → 2 / 709 (0.28%) |
| SEN | 66.0% → 53.8% | 2 / 465 (0.43%) → 3 / 468 (0.64%) |
| GOV | 67.3% → 50.1% | 0 / 154 (0.00%) → 0 / 154 (0.00%) |
| HOU | 69.8% → 60.6% | 1 / 6,073 (0.02%) → 4 / 6,060 (0.07%) |

After the change, no kind had `>= 0.90` readings below 10% counted. The next table shows the share of races at or
above that confidence at each checkpoint.

| Kind | At 10 / 25 / 50 / 75% counted | Median counted share at first `>= 0.90` | Wrong races / races ever `>= 0.90` |
|---|---:|---:|---:|
| PRES | 21.6 / 42.9 / 64.1 / 80.8% | 46.4% | 2 / 709 (0.28%) |
| SEN | 16.5 / 32.9 / 58.3 / 72.4% | 53.8% | 3 / 468 (0.64%) |
| GOV | 18.8 / 37.7 / 69.5 / 83.1% | 50.1% | 0 / 154 (0.00%) |
| HOU | 9.1 / 26.5 / 61.4 / 82.0% | 60.6% | 4 / 6,060 (0.07%) |

All four kinds remain under the 2% wrong-race target. The scan recorded 32,058 / 16,546 / 5,834 / 236,176 high-confidence
readings for PRES / SEN / GOV / HOU, with 37 / 51 / 0 / 194 wrong-leader readings. First-batch confidence p90 was
0.335 / 0.325 / 0.314 / 0.557 respectively. The House value reflects safe two-way districts using the shared presidential
low-count rule; 905 tested two-way House forecasts of at least 30 points were compared, and 765 reached `>= 0.90` by 50%
counted with confidence identical when the viable-third-party cap path was disabled.

### Vote-mass and call-timing calibration

The paired scan uses fixed seeds `v4-downballot-calibration-0..13`, generation version 4, and all five kinds (PRES, PRES_CD,
SEN, GOV, HOU) in each generated scenario. Each race is inspected every 15 minutes from time zero through 40 hours. The scan
replays each scheduled batch at its report time and calculates counted share from prior-known `unit.expected` values. Median
call timing is the median counted share at a race's first `>= 0.90` reading. A wrong race is counted once if any such reading
has the wrong leader. Jump rate counts increases greater than 0.15 divided by every race's 15-minute reading step, including
steps with no new report. Every reading is checked for finite values and premature calls; final-result and future-batch
mutations verify that the model reads only its desk-visible inputs and counted prefix. “Main” below is `40bef00` (the current
main base, including PR #67); both sides use this exact scan and denominator.

| Kind | Main median first call | After median first call | Main → after wrong races among races reaching 0.90 |
|---|---:|---:|---:|
| PRES | 46.1% | 47.1% | 2 / 703 (0.28%) → 2 / 703 (0.28%) |
| PRES_CD | 51.2% | 47.7% | 0 / 70 (0.00%) → 0 / 70 (0.00%) |
| SEN | 53.8% | 51.9% | 3 / 468 (0.64%) → 2 / 468 (0.43%) |
| GOV | 50.1% | 42.6% | 0 / 154 (0.00%) → 0 / 154 (0.00%) |
| HOU | 60.6% | 62.6% | 4 / 6,060 (0.07%) → 5 / 6,060 (0.08%) |

The after medians meet the current targets: PRES and PRES_CD <=48%, SEN <=56%, GOV <=52%, and HOU <=63%. HOU is 2.0 points
later than main; safe two-way House forecasts with prior margins of at least 30 points are callable by 50% counted in 566 / 905
checks, versus 470 / 905 on main. First-batch confidence p90 is no higher than main for any kind:
PRES 0.434 vs 0.516, PRES_CD 0.449 vs 0.475, SEN 0.434 vs 0.435, GOV 0.434 vs 0.461, HOU 0.434 vs 0.668.

| Measure | Main (`40bef00`) | After |
|---|---:|---:|
| All-kind jumps >0.15 per 1,000 15-minute steps | 10.95 | 4.19 |
| Largest confidence increase on a step crossing 10% counted | 0.831 | 0.149 |
| Readings `>= 0.90` below 10% counted | 0 | 0 |
| Wrong races among races reaching `>= 0.90`, combined | 9 / 7,455 (0.12%) | 9 / 7,455 (0.12%) |
| First-batch confidence p90, PRES / PRES_CD / SEN / GOV / HOU | 0.516 / 0.475 / 0.435 / 0.461 / 0.668 | 0.434 / 0.449 / 0.434 / 0.434 / 0.434 |

The after scan contains 1,199,360 reading steps and 1,606 firewall mutations. It recorded 5,031 jumps, or 4.19 per 1,000
steps, just below the 4.2 ceiling. The largest increase crossing 10% counted is 0.149. Before the change that boundary step
could rise by 0.831 on main; the earlier 0.896 figure was measured against a stale pre-PR-#67 baseline and is superseded.

The low-count ramp diagnostic covers 14,252 readings below 10%. Median confidence is 0.300 with or without the ramp; p90 is
0.434 with the ramp and 0.457 with it removed. Thus vote-mass accounting keeps the median conservative by itself, while the
ramp trims the early upper tail. The ramp remains in place as a safety cap.

The paired county-basis regression experiment changed median first-call timing by at most 0.2 percentage points and did not
change wrong-race counts by kind, so it was not adopted. The model continues to project outstanding votes from prior-known
unit priors, `expShare`, and the aggregate vote-weighted residual update.

Low-mass reports combined with abrupt early/election-day mix changes caused the Hawaii spike. In the earlier branch trace, a
0.4-point increase in counted share moved confidence from 0.418 to 1.000 at 67.4% to 67.8% counted. With the report-mass
guard the same step moves 0.300 to 0.449; confidence reaches 1.000 on the later 72.5% report. Against current main, seed 13
is also smoother: at 13.5% counted confidence is 0.265 on main and 0.269 after; at 67.4% it is 1.000 on main and 0.300
after; the after trace moves to 0.449 at 67.8% and calls at 72.5%. The guard applies to report size and vote-type mix for all
v4 races, without a Hawaii special case.

V4 schedules use truth draws for reporting order, batch timing, count pace, and heavy-tail delays. The prior stream fixes each
unit's planned report count and vote-type shares; truth changes only the timing, order, and realized contents of those
scheduled reports. A late-ballot storyline enlarges and delays a scheduled type-2 report in down-ballot races. `modelV4`
uses the prior-known `plannedBatchCount` plus the counted prefix when it recognizes completion, so hidden future report shape
does not affect a reading.
The shared timing remap applies slow-count tails and state storylines without advancing or changing presidential schedules.

### Situation difficulty

V4 accepts `difficulty: 'calm' | 'normal' | 'wild' | 'chaos'` separately from assist. Missing means `normal`; versions 1–3 ignore the setting. Normal leaves the existing v4 scenario byte-identical. Calm, wild, and chaos draw modifiers independently per contest at about 1/60, 1/10, and 1/4 respectively. Presidential, Senate, and governor races have 1.1x the House draw weight, and one contest gets at most one tag. The six tags are: `slow-awkward-race` (largest batches containing over nine-tenths of the votes report last), `reversing-mirage` (the early-vote margin tilts toward the eventual loser and later batches offset the tilt), `large-county-mail-dump`, `polls-early-disagree`, `recount-margin`, and `central-count-last`. Calm uses mild tilts; wild and chaos use stronger tilts and more frequent draws.

Modifiers use `${seed}:modifiers:4` and per-office, per-contest substreams. They change reporting times or realized batch contents after the base v4 scenario is built. They do not change polls, ratings, forecasts, expected report counts, or other prior-known desk fields. The model continues to receive one contest and uses prior fields plus the counted prefix; it does not read modifier metadata or uncounted batches. Contest modifiers and the night summary are included in finalized telemetry under `reveal.scenario.modifiers`; they are post-night reveal data. Primary contests use the same per-race draw and modifier path. A primary recount-margin tag applies only when the top two prior expectations are within 8 points; otherwise that draw becomes a late central-count report.

## Lab build and telemetry (local only)
A gated local build (`npm run dev:lab`, never deployed) selects generation version 4 and records telemetry for post-game analysis:
per-turn confidence/leader/counted-share snapshots per race, every player and rival call with the confidence at the time, and an
end-of-game reveal (final results, storylines, hidden parameters). Exported as JSON and analyzed by `scripts/analyze-telemetry.ts`.

## Compatibility
- Generation versions 1-3 and saved games replay byte-for-byte unchanged. Everything new is gated on `generationVersion >= 4`.
- Multiplayer protocol is untouched; primary rooms continue to use generation version 3.
- Sim changes change what a replayed night looks like: noted here per `AGENTS.md`.

## Checklist
- [x] Solo presidential, primary, Senate, Governor, and House v4 generation uses separate prior and truth streams, with structure substreams and per-kind `labTruthSalt` firewall tests.
- [x] Every v4 contest exposes prior-only forecasts, polls, exit polls, ratings, expected shares, and expected reporting patterns.
- [x] County and district geography uses the shared swing field, county basis, urban gradient, prior-cycle mode expectation, and drifting or surprise truth regimes.
- [x] Truth schedules vary by seed and include reporting pace, timing remap, slow-count tails, and late ballot windows.
- [x] `modelV4` uses counted prefixes and prior information only; Senate, Governor, and House have separate confidence calibration checks.
- [x] `primaryModelV4` handles multi-candidate leaders and delegate viability using counted prefixes and prior information only.
- [x] Generation versions 1-3 remain covered by the byte-for-byte fixture hashes.
- [ ] Review and merge only after the PR checks and collaborator review are complete.

## Calibration on generation 7 nights (#30)

First read at 90% confidence, 10 nights (`npx tsx scripts/measure-calibration.ts 7 10`):

| Race type | Reads | Wrong |
|---|---|---|
| President, statewide | 477 | 14 (2.9%) |
| President, district | 46 | 2 (4.3%) |
| Senate | 346 | 0 |
| Governor | 109 | 0 |
| House | 4343 | 9 (0.2%) |
| Primary | 510 | 1 (0.2%) |

None came before 10% was in. Varied counting makes presidential reads riskier than on generation 4 (1 of 509), still inside the 10% the number claims.
