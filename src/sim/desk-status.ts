import type { Contest } from './types';

/** Desk guidance uses only reported returns and the current model, never final votes. */
export function canModelProjectTooClose(contest: Contest, t: number): boolean {
  if (contest.primary || t < contest.closeT || contest.total <= 0 || contest.pctIn < .2 || contest.pctIn >= 1 || contest.unitsDone === contest.units.length || !contest.model) return false;
  const votes = [...contest.votes].sort((a, b) => b - a);
  if (votes.length < 2) return false;
  const gap = (votes[0] - votes[1]) / contest.total;
  return gap <= .02 && contest.model.p < .975;
}
