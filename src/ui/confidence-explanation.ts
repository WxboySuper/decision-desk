import type { Contest } from '../sim/types';

/** Plain-language account of what the desk model can use for this race right now. */
export function confidenceExplanation(contest: Contest): string {
  return basis(contest) + likelyFinish(contest);
}

/** The desk model's 95% range for the final margin, as a sentence. */
function likelyFinish({ model, cands }: Contest): string {
  if (!model || !(model.projTotal > 0) || !Number.isFinite(model.sd) || model.remaining < 1) return '';
  const points = 100 / model.projTotal, lead = model.projMargin * points, half = 1.96 * model.sd * points;
  const other = model.winner === model.a ? model.b : model.a;
  const leader = cands[model.winner]?.last, trailer = cands[other]?.last;
  if (!leader || !trailer) return '';
  if (half > 25) return ' Too early to give a useful finishing range.';
  return lead > half
    ? ` Likely finish: ${leader} ahead by ${(lead - half).toFixed(1)} to ${(lead + half).toFixed(1)} points.`
    : ` Likely finish: anywhere from ${trailer} by ${(half - lead).toFixed(1)} to ${leader} by ${(lead + half).toFixed(1)} points.`;
}

function basis(contest: Contest): string {
  if (contest.total === 0) {
    return contest.polls.length || contest.exit
      ? 'No votes are reported yet. This estimate uses available polls and the exit poll, with uncertainty about how the remaining vote will break.'
      : 'No votes or polls are available yet. This estimate starts from the race’s prior results and carries more uncertainty until reports arrive.';
  }
  return `The estimate uses ${contest.pctIn.toFixed(0)}% of expected votes reported and about ${Math.max(0, Math.round(contest.model?.remaining ?? 0)).toLocaleString()} votes outstanding${contest.polls.length || contest.exit ? ', along with available polls and the exit poll' : ''}. The range reflects uncertainty in how the remaining votes will break.`;
}
