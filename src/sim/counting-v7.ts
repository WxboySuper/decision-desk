import { hashSeed, makeRng, type RNG } from './rng';
import type { CountingEventV6 } from './counting-v6';
import type { Batch, Contest, Scenario } from './types';

/** A state counts quickly, at its usual pace or slowly on a given night, so consecutive nights differ. */
const REGIMES = [[.25, .55], [.8, 1.25], [1.8, 2.8]] as const;
/** The largest early-versus-election-day swing, as a share of the smaller of the two ballot piles. */
const MAX_TILT = .3;

const votesIn = (batch: Batch) => batch.votes.reduce((sum, value) => sum + value, 0);

/** The two candidates with the most votes across a state's races, in candidate-list order. */
function leadingPair(contest: Contest): [number, number] {
  const totals = contest.cands.map((_, index) => contest.units.reduce((sum, unit) =>
    sum + unit.batches.reduce((votes, batch) => votes + batch.votes[index], 0), 0));
  const [a, b] = totals.map((_, index) => index).sort((x, y) => totals[y] - totals[x] || x - y);
  return [Math.min(a, b), Math.max(a, b)];
}

/**
 * Moves ballots of one candidate from early to election day and the same number of another's back.
 * Every batch keeps its size and every county keeps its candidate totals, so only the order the
 * preference shows up in changes: a positive share makes the early vote favor `a` (a mirage).
 */
function tilt(contest: Contest, a: number, b: number, share: number): void {
  const [to, from] = share > 0 ? [a, b] : [b, a];
  for (const unit of contest.units) {
    const early = unit.batches.filter(batch => batch.type === 0);
    const day = unit.batches.filter(batch => batch.type === 1);
    const size = (batches: Batch[]) => batches.reduce((sum, batch) => sum + votesIn(batch), 0);
    let left = Math.round(Math.abs(share) * Math.min(size(early), size(day)) / 2);
    for (const e of early) for (const d of day) {
      const moved = Math.min(left, e.votes[from], d.votes[to]);
      if (moved <= 0) continue;
      e.votes[from] -= moved; e.votes[to] += moved;
      d.votes[to] -= moved; d.votes[from] += moved;
      left -= moved;
    }
  }
}

const regime = (rng: RNG) => { const [lo, hi] = rng.pick([...REGIMES]); return rng.range(lo, hi); };

/** Applies the v7 reporting stream after all frozen generation paths have finished. Vote totals never change. */
export function varyCountingV7(scenario: Scenario): CountingEventV6[] {
  const rng = makeRng(hashSeed(`${scenario.seed}:counting:7`));
  const contestsByState = new Map<string, Contest[]>();
  for (const contest of scenario.contests) {
    const contests = contestsByState.get(contest.state) ?? [];
    contests.push(contest);
    contestsByState.set(contest.state, contests);
  }

  for (const contests of contestsByState.values()) {
    const statePace = regime(rng);
    const firstPace = statePace * rng.range(.75, 1.3), bulkPace = statePace * rng.range(.75, 1.3), tailPace = statePace * rng.range(.75, 1.3);
    const share = rng.range(-MAX_TILT, MAX_TILT);
    // Each county runs ahead of or behind the state, the same way in every race counting there.
    const countyPace = new Map<string, number>();
    for (const contest of contests) {
      const [a, b] = leadingPair(contest);
      if (contest.cands.length > 1) tilt(contest, a, b, share);
      for (const unit of contest.units) {
        const county = unit.name.replace(/ \(part\)$/, '');
        let local = countyPace.get(county);
        if (local === undefined) countyPace.set(county, local = rng.range(.55, 1.6));
        for (const batch of unit.batches) {
          const pace = batch.type === 0 ? firstPace : batch.type === 1 ? bulkPace : tailPace;
          batch.t = Math.round(contest.closeT + Math.max(0, batch.t - contest.closeT) * pace * local);
        }
        unit.batches.sort((x, y) => x.t - y.t);
      }
    }
  }

  const events: CountingEventV6[] = [];
  const states = [...contestsByState.keys()].filter(state => contestsByState.get(state)!.some(contest => contest.units.length > 1));
  if (states.length) {
    const state = rng.pick(states);
    const contests = contestsByState.get(state)!;
    const largest = contests.flatMap(contest => contest.units).sort((x, y) => y.expected - x.expected)[0];
    const county = largest.name.replace(/ \(part\)$/, '');
    const delayMinutes = rng.int(150, 300);
    for (const contest of contests) for (const unit of contest.units) {
      if (unit.name.replace(/ \(part\)$/, '') === county) for (const batch of unit.batches) batch.t += delayMinutes;
    }
    events.push({ state, kind: 'large-county-delay', county, delayMinutes });
    scenario.lab?.storylines.push(`large-county-delay: ${state}`);
  }

  scenario.endT = Math.max(0, ...scenario.contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))));
  return events;
}
