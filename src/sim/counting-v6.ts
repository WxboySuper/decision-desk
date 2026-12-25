import { hashSeed, makeRng } from './rng';
import type { Scenario } from './types';

export interface CountingEventV6 {
  state: string;
  kind: 'large-county-delay';
  county: string;
  delayMinutes: number;
}

/** Applies the v6 reporting-only stream after all frozen generation paths have finished. */
export function varyCountingV6(scenario: Scenario): CountingEventV6[] {
  const rng = makeRng(hashSeed(`${scenario.seed}:counting:6`));
  const contestsByState = new Map<string, typeof scenario.contests>();
  for (const contest of scenario.contests) {
    const contests = contestsByState.get(contest.state) ?? [];
    contests.push(contest);
    contestsByState.set(contest.state, contests);
  }

  const events: CountingEventV6[] = [];
  for (const [state, contests] of contestsByState) {
    // Each ballot class gets its own state-level pace draw, so the opening, bulk and tail
    // can move apart instead of the whole schedule merely running fast or slow together.
    const firstPace = rng.range(.25, 2.2), bulkPace = rng.range(.25, 2.2), tailPace = rng.range(.25, 2.2);
    for (const contest of contests) {
      const close = contest.closeT;
      for (const unit of contest.units) {
        for (const batch of unit.batches) {
          const pace = batch.type === 0 ? firstPace : batch.type === 1 ? bulkPace : tailPace;
          batch.t = Math.round(close + (batch.t - close) * pace);
        }
      }
    }
  }

  // One large county per night gets a multi-hour interruption. This draw is independent
  // from pace and does not change vote totals or the order of any other state's reports.
  const states = [...contestsByState.keys()].filter(state => contestsByState.get(state)!.some(contest => contest.units.length > 1));
  if (states.length) {
    const state = rng.pick(states);
    const contests = contestsByState.get(state)!;
    const largest = contests.flatMap(contest => contest.units.map(unit => ({ contest, unit })))
      .sort((a, b) => b.unit.expected - a.unit.expected)[0];
    const delayMinutes = rng.int(150, 300);
    const county = largest.unit.name.replace(/ \(part\)$/, '');
    // The whole county stops, so every race counting there waits, including part-county House units.
    for (const contest of contests) for (const unit of contest.units) {
      if (unit.name.replace(/ \(part\)$/, '') === county) for (const batch of unit.batches) batch.t += delayMinutes;
    }
    events.push({ state, kind: 'large-county-delay', county, delayMinutes });
  }

  if (events.length && scenario.lab) scenario.lab.storylines.push(`large-county-delay: ${events[0].state}`);

  scenario.endT = Math.max(0, ...scenario.contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))));
  return events;
}
