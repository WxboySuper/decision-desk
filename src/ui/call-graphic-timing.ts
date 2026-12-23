import type { Contest } from '../sim/types';
import { PROJECTION_BEATS } from './projection-beats';

export function isPresidentialStateProjection(contest: Pick<Contest, 'kind' | 'primary'>) {
  return !contest.primary && (contest.kind === 'PRES' || contest.kind === 'PRES_CD');
}

/** Every projection (every office, general and primary) runs the same beats: the results picture arrives at the
 *  chord, and the projection settles and ends. The race it called then stays on air. See projection-beats.ts. */
export function callGraphicTiming(_contest: Pick<Contest, 'kind' | 'primary'>) {
  return { resultsMs: PROJECTION_BEATS.resultsMs, autoAdvanceMs: PROJECTION_BEATS.settledMs } as const;
}
