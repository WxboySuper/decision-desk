import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import type { Spotlight } from './observer-broadcast-types';

function reportedMargin(contest: Contest): number {
  const votes = [...contest.votes].sort((a, b) => b - a);
  const top = votes[0] ?? 0;
  const runnerUp = votes[1] ?? 0;
  const total = top + runnerUp;
  return total > 0 ? ((top - runnerUp) / total) * 100 : 100;
}

function importance(contest: Contest): number {
  switch (contest.kind) {
    case 'PRES':
    case 'PRES_CD':
      return Math.max(1, contest.ev);
    case 'SEN':
    case 'GOV':
      return 8;
    case 'HOU':
      return 1;
  }
}

/** Sim minutes a race stays worth a look after its polls close, even before the first votes arrive. */
export const FRESH_CLOSE_MINUTES = 120;

export function pickSpotlight(game: Game, exclude: ReadonlySet<string>, limit = 1): Spotlight[] {
  if (limit <= 0) return [];

  return game.contests
    .filter(contest => contest.closeT <= game.t
      && (contest.total > 0 || game.t - contest.closeT <= FRESH_CLOSE_MINUTES)
      && !contest.primary
      && !game.calls.has(contest.id)
      && !exclude.has(contest.id))
    .map(contest => {
      // Early in the night there is little to chase, so freshly closed polls are the story: they rank below any
      // race with real results, but above silence.
      if (contest.total <= 0) {
        const freshness = 1 - (game.t - contest.closeT) / FRESH_CLOSE_MINUTES;
        return { contestId: contest.id, reason: 'closing', score: importance(contest) * 0.03 * Math.max(0.1, freshness) } satisfies Spotlight;
      }
      const margin = reportedMargin(contest);
      // Races that have only just started reporting still earn air time: a broadcast shows results as they arrive.
      const data = Math.min(1, Math.max(0.15, contest.pctIn));
      const score = importance(contest) * (1 - Math.min(100, margin) / 100) * data;
      const reason = contest.pctIn < 0.05
        ? 'reporting'
        : margin < 3
        ? 'close'
        : importance(contest) >= 8 && margin < 8
          ? 'bellwether'
          : 'uncalled';
      return { contestId: contest.id, reason, score } satisfies Spotlight;
    })
    .sort((a, b) => b.score - a.score || a.contestId.localeCompare(b.contestId))
    .slice(0, Math.floor(limit));
}
