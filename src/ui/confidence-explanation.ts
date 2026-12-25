import type { Contest } from '../sim/types';

/** Plain-language account of what the desk model can use for this race right now. */
export function confidenceExplanation(contest: Contest): string {
  if (contest.total === 0) {
    return contest.polls.length || contest.exit
      ? 'No votes are reported yet. This estimate uses available polls and the exit poll, with uncertainty about how the remaining vote will break.'
      : 'No votes or polls are available yet. This estimate starts from the race’s prior results and carries more uncertainty until reports arrive.';
  }
  return `The estimate uses ${contest.pctIn.toFixed(0)}% of expected votes reported and about ${Math.max(0, Math.round(contest.model?.remaining ?? 0)).toLocaleString()} votes outstanding${contest.polls.length || contest.exit ? ', along with available polls and the exit poll' : ''}. The range reflects uncertainty in how the remaining votes will break.`;
}
