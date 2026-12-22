import type { Contest } from '../sim/types';

/** Public returns frozen when the call is accepted, never the simulation's final result. */
export interface StateCallResults {
  readonly votes: readonly number[];
  readonly total: number;
  readonly pctIn: number;
  readonly expected: number;
  readonly remaining: number;
}

export function captureStateCallResults(contest: Contest): StateCallResults {
  // Match the race desk's outstanding-vote estimate, including finished counties and
  // its reserve for unfinished counties that have exceeded their turnout estimate.
  const remaining = contest.unitsDone === contest.units.length ? 0 : Math.max(0,
    contest.model?.remaining ?? contest.units.reduce((sum, unit) => sum + (unit.done >= unit.batches.length
      ? 0 : Math.max(unit.expected - unit.total, .02 * unit.expected)), 0));
  return Object.freeze({
    votes: Object.freeze([...contest.votes]), total: contest.total, pctIn: contest.pctIn,
    expected: contest.total + remaining, remaining,
  });
}
