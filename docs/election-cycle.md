# Full election cycle

The cycle mode runs a whole election from the first nomination contest to the general election night with one seed. It models elections in general, not a specific one: the calendar, caucuses, fields, momentum, dropouts, endorsements, conventions and the November night all come from the seed.

## Flow

1. **Primaries and caucuses.** One game plays both parties' contests interleaved on a seeded calendar (or one party, if chosen at setup). The clock jumps from contest night to contest night. Use the **Democratic / Republican / Both** switch to follow each race.
2. **Conventions.** A non-interactive broadcast: roll call of the states, extra ballots in the rare contested or brokered case, the nominee, and the running mate. The desk makes no call and the convention is not scored.
3. **Recap.** The delegate math, the nominees, the campaign storylines and your primary score.
4. **General election night.** The existing general-election generator (`generateScenario`, generator v5) runs with the nominees, their coalitions, primary momentum, how bruising the nomination was, and the running mates applied. House, Senate and governor primaries run on their state's cycle date when those chambers are selected at setup. Their winning names carry into those general contests, while the seeded general results stay fixed.

Your score is one running cycle total with a per-phase breakdown.

Senate and governor primary calls score at half the value of a presidential primary state. House primary calls score at one quarter.

## Watching and multiplayer

- **Watch the cycle.** Choose "Watch the night" with the full cycle: your station's desk calls every primary and caucus (both parties), the conventions play, and the general election night is broadcast on the same station. Scores are hidden while watching.
- **Cycle watch parties.** A room shares one server clock for the full cycle. The timeline plays primary contest windows in order, skipping dead time between them, then gives each convention 90 minutes, the recap 60 minutes, and general election night 30,000 minutes. Players can join late and receive the current clock position; watch controls and holds work as they do for election-night watch parties.
- **Multiplayer.** "Create election cycle room" hosts a room that shares one turn log across the whole cycle. The primaries play like a primary room (shared report every turn); when the primaries end each player watches the conventions and recap locally, and the same room then runs election night with every player as a rival network. The server never needs to know the stage: it only coordinates turns and the existing shared-report ready gate. Cycle rooms need multiplayer protocol 16 (`src/shared/protocol.ts`), generation 5, and shared reports; they cannot be combined with primary rooms, and spectators can join them: they replay the same shared log through the primaries, conventions and election night without making calls or holding up a turn. Older clients are refused with the usual version message.

## Seeds

The cycle seed is plain text with no meaning; it only makes a cycle repeatable. Every part of the cycle draws from its own labelled stream derived from the seed (`cycle:calendar:…`, `cycle:rules:…`, `cycle:dynamics:…`, `cycle:convention:…`, `cycle:handoff:…`), so changing one system never reshuffles another. The general election uses the seed `<cycle seed>::general`, so it keeps every behaviour of the general generator: archetypes, difficulty, third-party and deadlock shake-ups. A primary can nudge the general (the nominees, their coalitions, unity), but never decides its archetype. Your calls never change any result.

Public information (priors, polls, ratings) is built from separate streams from the hidden campaign truth, and polls reflect only what was knowable before each contest, as in primary v4.

## Rules modelled (2024 era, seed-varied)

- **Democrats.** About 4,000 pledged delegates split into statewide and congressional-district pools, a 15% threshold, proportional allocation, plus unpledged ("automatic") delegates that vote only on a contested first ballot. Majority is of pledged delegates.
- **Republicans.** About 2,400 delegates; each state's rule is seeded by date: proportional, winner-take-all-if-majority, hybrid (statewide and by district), or full winner-take-all after a seeded date. Majority is of all delegates.
- **Caucuses.** A seeded subset of states and territories (it can differ per party) hold caucuses: first and final alignment with viability for Democrats, slower and later reporting, state-delegate-equivalent style counts.
- **Dynamics.** Momentum follows results; dropouts depend on results, money and an arithmetically hopeless position; dropouts may endorse a survivor. Campaign news is shown at the level chosen at setup (minimal, normal, rich); the news level never changes a number.
- **Convention.** Most seasons clinch before the convention; a contested or brokered convention is rare.

## Code map

| Piece | File |
| --- | --- |
| Calendar | `src/sim/cycle-calendar.ts` |
| Delegate rules and allocation | `src/sim/cycle-rules.ts` |
| Momentum, dropouts, endorsements, news | `src/sim/cycle-dynamics.ts` |
| Season generator (primary v5) | `src/sim/primary-v5.ts` |
| Convention and running mate | `src/sim/cycle-convention.ts` |
| Handoff to the general | `src/sim/cycle-handoff.ts` |
| Stage controller | `src/sim/cycle-game.ts` |
| Room replay across stages | `src/ui/mp/replay.ts` (`replayCycleLog`) |
| Cycle desk, convention, recap | `src/ui/CycleDesk.tsx`, `src/ui/ConventionBroadcast.tsx` |

Primary versions 1–4 and generator versions 1–5 are unchanged and still replay their saved games.
