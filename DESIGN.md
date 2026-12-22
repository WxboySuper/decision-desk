# Decision Desk Simulator — design spec (sim layer)

A single-player election-night **decision desk** game. The player watches vote batches arrive (county by county) for
President (51 contests + ME/NE congressional districts), Senate, and House (435 districts) simultaneously or in any
subset, and must **call** winners. Every run is a freshly randomized, fictional scenario (fictional candidates, real
states/counties). Runs entirely in the browser; deployed as a Cloudflare Worker serving static Vite assets.

Files (sim layer, no React): `src/sim/{rng,types,data,generate,engine}.ts`, `src/sim/counties.json`, `tests/sim.test.ts`.
See [docs/scenario-generation.md](docs/scenario-generation.md) for the current generator, seed streams, and version history.
`src/sim/types.ts` and `src/sim/rng.ts` are DONE and are the contract — do not change existing fields; you may ADD
optional fields if truly needed (tell the parent). `src/sim/counties.json` is DONE: `{ABBR: [[name, word, pop, lat, lon], ...]}`
sorted by population desc (word = "County"/"Parish"/"Borough"/"Census Area"/"Ward"/"Region"; DC is 8 wards).

## Time
`t` = simulated minutes since **6:00 PM ET on election day**. `closeT = (closeHourET24 - 18) * 60`
(AK and HI close at hour 24 → 360). The simulation ends when every batch is processed (CA/AZ/AK tails run ~weeks:
cap any batch time at 30000 min).

## Core data model (see types.ts)
* **Contest** = one race. `kind`: PRES (statewide, `ev`; ME/NE statewide ev=2), PRES_CD (ME-1, ME-2, NE-1, NE-2, NE-3, ev=1),
  SEN, HOU. `id` examples: `PRES-GA`, `PRES-ME-1`, `SEN-GA`, `HOU-GA-07`. `label`: state name or `GA-07`.
  `title`: "Georgia — President" / "Georgia — Senate" / "GA-07 — House". `weight` for scoring: PRES 40+3*ev, PRES_CD 40, SEN 150, HOU 25.
* **Unit** = reporting unit (a county for PRES/SEN; a "precinct cluster" part of a county for HOU/PRES_CD,
  named e.g. "Cobb County (part)"). A unit's `batches` are the chunks of votes that arrive over time. Final unit votes
  = sum of batch votes (so the hidden truth `finalVotes`/`winner` is *computed from the batches*, never separately).
* PRES and SEN contests of the same state share county geography and **the same batch times and type fractions** (same ballots
  counted together) but have their own vote results.
* Batch **type**: 0 early/mail, 1 election day, 2 late/provisional. Each type has a partisan tilt (below).

## Scenario generation (`generate.ts`)  — `generateScenario(opts: SetupOptions): Scenario`
Deterministic from `opts.seed` (use `hashSeed` + `makeRng`). Everything random → no two scenarios alike.

### Environment (`Env`, hidden drivers + a public briefing)
`year` random even year 2028..2044 (election date = Tuesday after first Monday of Nov that year).
Pick an **archetype** by weight; fill `Env` (D−R margins in points, positive = D):
* Knife-edge 28%: nat~N(0,1.2) · Blue wave 12%: nat 5..10 · Red wave 12%: nat −10..−5
* Polling miss 12%: nat~N(0,3), pollBias ±(3.5..6) · Third-party shake-up 12%: strong independent, nat~N(0,3)
* Realignment 12%: realign factor k 0.55..0.75, big regional trends ±5, nat~N(0,3.5) · Split decision 12%: houseDelta ±(4..7) vs pres.
Defaults: pollBias~N(0,2) (positive = polls overstate D), exitBias~N(0.8,1.5), earlyShift (D tilt of early vote, pts)~N(6,5)
(sometimes negative!), approval 36..60, incumbentParty random, houseDelta~N(0,1.5), `headline` flavor text (do NOT reveal hidden bias
in the headline; archetype name is shown only in the post-game report), `topIssues` (6 issues summing to 100, scenario-dependent),
`nationalPoll` (d, r, other, generic = true nat + pollBias + noise).
Strong independent (`env.indep`): fictional name, home state, national share 8..20%, much stronger (up to 25–45%, can win) in
home state/region. Otherwise small L (≈1.2%, varies by state, bigger NH/AK/NM) and G (≈0.5%) candidates on the presidential ballot.

### States (`data.ts`)
Table of 51 entries (50 states + DC): abbr, name, ev (2024-apportionment, total 538), house seats (total 435, DC=0),
votes in thousands (~2024 turnout), `lean` (2024 presidential D−R margin pts, the **prior**), poll close hour ET (24h,
fractional ok: NC/OH/WV 19.5, AR 20.5), region (NE, MA, SO, MW, PL, SW, MT, PC), counting profile:
`[first, bulk, tail, earlyShare, lateShare, mailFirstProb]` in minutes-after-close / fractions, `central` flag
(WI, MI, PA, GA, NV, AZ big counties dump in 1–2 giant late batches). Calibrate to real behavior:
FL [8,140,2000,.60,.02,.97] · TX [25,270,2500,.55,.02,.95] · GA [12,300,4000,.5,.02,.8] · NC [20,200,4000,.5,.04,.95] ·
VA [12,240,3000,.4,.03,.35] · OH [25,210,3000,.3,.02,.9] · PA [40,560,4500,.3,.07,.1,central] · MI [45,480,4000,.45,.03,.4,central] ·
WI [50,540,3000,.38,.02,.1,central] · MN [30,280,2500,.4,.03,.8] · AZ [55,2400,12000,.8,.28,.7,central] · NV [45,1700,10000,.7,.22,.8,central] ·
CA [50,3600,28000,.85,.30,.85] · WA [30,2400,12000,.93,.30,.9] · OR [30,1800,12000,.93,.20,.9] · CO [35,360,4000,.92,.08,.9] · UT [40,1800,14000,.88,.22,.85] ·
AK [60,360,20000,.35,.22,.5] · IL [35,330,8000,.45,.12,.5] · NY [40,250,7000,.35,.08,.6] · NJ [35,400,5000,.5,.10,.5] · MD [40,700,7000,.5,.10,.4] ·
NM [40,250,5000,.6,.05,.9]; remaining states: bulk 90–240, tail 1500–4000, early .25–.55, late .02–.05 (IN/KY/SC/AL/MS/OK/AR/LA/WV/ND/SD/WY/ID/MT/NE/KS/TN/MO/IA fast;
New England/DE/DC/HI medium). Real poll-close hours ET (FL 19 etc.; KY/IN 18; AK 24; HI 24; CA/WA/OR 23; IA/MT/NV/UT/ID 22;
AZ/CO/LA/MN/NM/NY/WI/WY/NE/ND/SD 21; most others 20; GA/SC/VT/VA 19).
House seats per state (sum 435): AL7 AK1 AZ9 AR4 CA52 CO8 CT5 DE1 FL28 GA14 HI2 ID2 IL17 IN9 IA4 KS4 KY6 LA6 ME2 MD8 MA9 MI13 MN8 MS4 MO8 MT2
NE3 NV4 NH2 NJ12 NM3 NY26 NC14 ND1 OH15 OK5 OR6 PA17 RI2 SC7 SD1 TN9 TX38 UT4 VT1 VA11 WA10 WV2 WI8 WY1.
Leans (2024 pres margin D−R): AL−30 AK−13 AZ−5.5 AR−31 CA20 CO11 CT14 DE15 DC83 FL−13 GA−2 HI25 ID−36 IL11 IN−19 IA−13 KS−16 KY−30 LA−22 ME7 MD29 MA25
MI−1.4 MN4 MS−21 MO−18 MT−20 NE−20 NV−3 NH3 NJ6 NM6 NY13 NC−3 ND−36 OH−11 OK−34 OR14 PA−1.7 RI14 SC−18 SD−29 TN−30 TX−14 UT−21 VT32 VA6 WA18 WV−42 WI−0.9 WY−46.
Turnout (thousands): AL2265 AK340 AZ3390 AR1170 CA15860 CO3190 CT1760 DE520 DC325 FL11000 GA5300 HI515 ID905 IL5720 IN2930 IA1700 KS1330 KY2070 LA2010 ME825
MD3040 MA3470 MI5670 MN3250 MS1230 MO3000 MT600 NE960 NV1480 NH830 NJ4290 NM920 NY8200 NC5700 ND420 OH5770 OK1570 OR2430 PA7060 RI500 SC2550 SD430 TN3060 TX11390 UT1500
VT370 VA4490 WA4050 WV760 WI3420 WY280. Multiply by a scenario turnout factor (0.9..1.08) and per-unit noise.

### Result generation
* **State true margin** `M_s = k*lean_s + (nat - (-1.5)) + regionTrend[region] + fat-tail N(0, 3.5)` (k=1 unless realignment).
  State-level shock `S_s = M_s - lean_s` is what the desk must discover. Third parties per above.
* **Counties** (use counties.json, real names/populations): vote weight ∝ population × noise. Urbanity u = normalized log-pop (largest = 1).
  `prior_i` (unit's last-cycle D−R margin) = `lean_s + a*(u − ū) + N(0,7)` recentered so the vote-weighted mean = lean_s (a≈ N(40,10) × state scale;
  smaller in VT/WY/etc.). True margin_i = prior_i + S_s + g*(u−ū) + N(0,3) (g~N(0,2.5), larger in realignment). Convert margins to shares with third parties.
  `Unit.prior` is a full share vector (prior third-party shares small: L .012, G .004, I 0).
* **Senate**: ~32–36 randomly chosen states have a race. 12% of races have a viable independent (12–40%, `caucus` set); L on ballot 70%.
  Margin = 0.85*presMargin_s + 0.15*lean_s + N(0,4.5) + incumbency (±3 for the incumbent party) + small chamber delta. Prior = 0.9*lean_s + incumbent bonus.
  60% incumbent-held. `SenateBase`: holdover seats (66ish) assigned to parties by state lean probabilities; `vpParty` = party of eventual president if PRES
  included else random. Control: 51 seats, or 50 with the VP's party.
* **House**: per state, district presidential-lean spread (sd ≈12, ≈7 for ≤3 seats) recentered so seat-weighted mean = state lean; 40% of multi-seat states
  are gerrymandered (pack ~25% of seats 30+ pts to the disadvantaged party). House margin_j = 0.8*(dpres_j + S_s) + houseDelta + incumbent bonus(3) + N(0,3.5).
  Prior_j = 0.8*dpres_j(+ incumbent bonus). 88% incumbent seats; candidate on ballot: D, R, L (30%), rare I. 3–5 units per district named "<County> (part)".
  `dpres_j` also seeds PRES_CD contests for ME/NE (true margin = dpres_j + S_s + N(0,2.5)).
* **Candidates**: fictional. Generate diverse first/last names from large pools; **avoid famous political surnames** (Biden, Trump, Harris, Obama, Clinton,
  Bush, Pelosi, McConnell, Sanders, Warren, Cruz, DeSantis, Newsom, etc.). Pres nominees get `Gov.`/`Sen.` style prefix-free names; set `last`.
  Parties D,R,I,L,G.
* **Counting timeline** per county/unit from the state profile (first, bulk, tail, earlyShare, lateShare, mailFirstProb):
  early (type 0) batch: if mailFirst: near `first` (+ size delay); else after election-day chunks near bulk. Election day (type 1): 1–6 chunks (bigger unit → more chunks)
  spread over [first, bulk*sizeFactor], sizeFactor 0.35 (rural/small) .. 1.0 (largest); `central` states: top ~3 counties dump ~all in 1–2 batches at 0.8–1.0×bulk.
  Late (type 2): 1–3 batches between bulk*1.1 and tail. All times = closeT + that, capped at 30000. Sum of type fractions = 1.
  **Type tilt** (fraction of margin, D positive): early tilt `es = (env.earlyShift/100) * f(earlyShare)` (+N(0,.015)), late tilt `ls ~ N(.015,.04)`, election-day tilt
  `ds = -(e*es + l*ls)/d` clamped ±.3. Apply by D += tilt/2, R −= tilt/2 on the unit's share vector for batches of that type (+ small per-batch noise, bigger for small batches).
  This yields red mirages / blue shifts naturally, and rural-first/urban-later counting.
* **Desk knowledge** (imperfect, used by the model): `Unit.expected` = true unit votes × (1 + stateErr + unitErr) with stateErr~N(0,.03) (bias −6% extra in
  CA/AZ/NV/WA/OR/UT/AK: turnout surprises), unitErr~N(0,.04); `Unit.expShare` = true type shares + N(0,.03) (renormalized);
  `Contest.shiftHat[k]` = true tilt + N(0,.02).
* **Polls** (`Contest.polls`, `pollAvg`): number by competitiveness (PRES |margin|<4 → 6–14 polls; <8 → 3–6; <15 → 1–3; else 0–1; SEN a bit fewer; HOU only |margin|<7: 0–3).
  poll D−R margin = true margin + env.pollBias + stateBias N(0,2) + sampling noise (sd≈100/√n pts) + house effect; fictional pollster names, `daysOut` 1..40, n 400..1800,
  `shares` (undecided already normalized out; `undecided` stored). `pollAvg` = recency/size-weighted share vector (null if none).
* **Exit poll** (PRES, SEN, PRES_CD only): `exit.shares` = true shares + env.exitBias tilt + N(0,3.2) pts margin noise. Shown from closeT.
* **Pre-election expectation**: `preExpect` (share vector) blends polls (if any) with fundamentals (prior + generic nat swing + noise); `preSd` = sd of the
  statewide swing as a *share-fraction margin sd* (e.g. 0.027 with good polls, ≈0.055 with none). `rating`/`ratingParty` from |preExpect margin|: <2 Toss-up, <5 Lean, <10 Likely, else Safe.
* Rivals: 3 fictional networks (names like "Beacon News","Meridian","Liberty Net"; boldness thresholds 0.985..0.9995, mean delay 2..12 min).
* `Contest.units[].rep/repT/done/total` and contest runtime fields must be initialized to zeros/empty. `rivalCalls`/`rivalPending` arrays sized to rivals.
* `Scenario.contests` sorted: PRES, PRES_CD, SEN, HOU, then by closeT. Respect `opts.modes` (only generate selected kinds; PRES_CD only with pres).
  `endT` = last batch time. Do not leak truth in anything the UI is supposed to see (truth fields: `finalVotes`, `winner`, batch contents are only revealed via the engine).

## Engine (`engine.ts`) — class `Game`
```ts
export const SPEEDS = [0.5, 1, 2, 4, 10, 30, 90, 300]; // sim-minutes per real second
export class Game {
  scenario: Scenario; contests: Contest[]; byId: Map<string, Contest>;
  t = 0; playing = false; speedIdx = 2; version = 0;
  calls = new Map<string, Call>(); alerts: Alert[] = []; starred = new Set<string>();
  autoPause = { ready: true, rival: false, close: false };   // which alert kinds pause the clock
  constructor(scenario: Scenario)
  subscribe(fn: () => void): () => void;  getVersion(): number;    // useSyncExternalStore friendly; notify throttled ≤ ~5/s while playing, immediately on user actions
  setPlaying(b: boolean); setSpeed(i: number); tick(realDtSec: number); // UI calls tick from rAF; advance t by dt*SPEEDS[speedIdx] while playing, process batches in order
  stepNextBatch();                 // advance to and process the next batch (all batches at that exact minute)
  skipToNextClose();               // jump to the next poll-close time (> t) among included contests
  jumpTo(t: number); finishAll();  // process everything up to t / to the end
  call(contestId: string, cand: number): { ok: boolean; reason?: string };  // only after closeT; one active call per contest
  retract(contestId: string);
  toggleStar(id: string);
  isFinished(): boolean;           // all batches processed
  tally(kind: 'PRES'|'SEN'|'HOU'): Tally;     // PRES counts EVs (incl. CDs); SEN includes holdovers (called/leading entries are *total* seats incl. holdovers; Ind counted by caucus into D/R, index 2 only for no-caucus); HOU seats; needed = 270 / 51 (or 50 w/ VP) / 218
  score(): ScoreSummary;
  nextCloseT(): number | null;
  rivalChamberCalls(): ...        // optional
}
```
### Processing
Global time-sorted event list `(t, contestIdx, unitIdx, batchIdx)`. On a batch: add votes to unit.rep / repT / total, `unit.done++`,
update contest `votes/total/unitsStarted/unitsDone/pctIn/started`, mark dirty. `pctIn` = Σ(unit complete ? expected : min(unit.total, .99*expected)) / Σ expected, capped
.99 until every unit is complete (then 1). After each tick's batches, recompute the **desk model** for each dirty contest, append to `hist` (≤ once per 10 sim min; keep ≤ 400
points; `m` = margin of (cand0 − cand1)... use leader-vs-runner-up stable orientation: D−R when both present, else top-2 by votes), then check alerts/rivals.
At t ≥ closeT (also before any votes) every contest must have a model (prior-only: polls + exit poll once t ≥ closeT).

### Desk model (the core analytic; also gives pre-vote probability)
Pair (a,b): top two candidates by reported votes (if no votes: by preExpect). For unit i, type k, tilt vector `tilt_c` = +0.5 D, −0.5 R, 0 other,
`pairShift_k = shiftHat_k * (tilt_a − tilt_b)`. priorAB_i = prior_i[a] − prior_i[b].
* Deconvolved swing sum over reported units: `num = Σ_i Σ_k (mv_ik − v_ik*(priorAB_i + pairShift_k))`, `den = Σ_i Σ_k v_ik` where v_ik = votes of type k reported, mv_ik = (a−b) votes.
  `S_data = num/den`; `var_data = τ²·Σ_i v_i²/den² + σ_sh²` with τ=0.045, σ_sh=0.022 (infinite variance if den=0).
* Prior: `S0 = preMargin_ab − priorStateAB` (priorStateAB = weighted by expected votes; preMargin from `preExpect`, replaced by a precision-weighted blend with
  `exit.shares` once t ≥ closeT: exit sd 0.035 on margin), `σ0 = preSd`. Posterior S = precision-weighted (S0, S_data); σ_S.
* Remaining votes per unit: complete → 0; else `r_i = max(expected_i − total_i, 0.02*expected_i)` allocated over types by deficits vs `expShare` (min epsilon).
  Projected final margin votes `M = Σ_i [mv_i + Σ_k r_ik (priorAB_i + S + pairShift_k)]`; total `T = Σ total_i + Σ r_i`.
* Variance: `(R·√(σ_S² + 0.015²))² + Σ_i (r_i·0.04)² + (σ_sh_rem·R)² + (0.06·R·(|M/T|+0.05))²` (R = Σ r_i), then σ ×= 1.12 calibration.
  `p = Φ(|M|/σ)`, winner = a if M>0 else b. `needs` = share of remaining two-way vote the trailing candidate needs = 0.5 + currentMargin/(2R) for the leader-by-votes's rival (null if R≈0); >1 → impossible.
  Verify calibration with the headless test: among model readings with p ≥ 0.995 the winner should be wrong ≲0.5% of the time; tune the constants (not the structure) if needed.

### Rivals
After each recompute: for each rival r not yet called (and t ≥ closeT): if p ≥ boldness_r, schedule `rivalPending[r] = {t: t + delay_r*(0.5..1.5), cand: winner}`; when sim t passes it → record `rivalCalls[r]`, emit alert (kind 'rival'; text "Beacon News calls Georgia for <Candidate>").
Safe states are called at poll close because the prior alone gives p>0.999 — this is intended.

### Alerts (`Alert`)
`close` (polls closing in N states: emit at closeT per distinct close time, major), `first` (first votes from a contest with |ev|>=… or SEN; non-major for House), `ready` (player's contest model p ≥ 0.995 first time, major for PRES/SEN, minor House), `rival` (rival call; major for PRES/SEN),
`call` (player call logged), `verdict` (call confirmed/miscall when contest completes), `chamber` (a side reaches 270/51/218 by the player's calls or a rival's), `flip` (leader changes after ≥20% in on PRES/SEN). Pause the clock when an alert kind enabled in `autoPause` fires and is major.
### Scoring
Correct call: `weight × (1 + clamp((tFirstRival − tCall)/120, −0.5, 1))` (+0.5 if no rival ever calls); settled when the contest completes (compare to `winner`).
Miscall: `−(150 + 3·weight)`. Retraction before settle: `−(30 + weight/2)`. Scoop = correct and before every rival. Calls only after `closeT`.
`pending` counts unsettled calls. Provisional points shown separately by the UI via `score()`.

## Tests (`tests/sim.test.ts`, run with `npx tsx tests/sim.test.ts`)
* Determinism by seed; contest counts (PRES 51 + 5 CDs, EV 538 sums, 435 House, ~34 Senate); batch sums = finalVotes; all times within [closeT, 30000].
* Run N≥30 seeds to completion headlessly (finishAll) in < a few seconds each; verify tallies; print archetype mix and summary stats (e.g. how many seeds' EV winners, third-party wins).
* Calibration: during playthrough (step through time in 5-minute increments), for contests with model p ≥ 0.995 count how often `winner` differs from `Contest.winner`. Report rate by kind.
* Realism spot checks printed: for a few seeds, show FL/GA/PA/CA % in at +60/+180/+600 minutes after their close.
