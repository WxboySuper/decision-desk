import type { Contest } from '../sim/types';
import { PROJECTION_BEATS } from './projection-beats';

export function isPresidentialStateProjection(contest: Pick<Contest, 'kind' | 'primary'>) {
  return !contest.primary && (contest.kind === 'PRES' || contest.kind === 'PRES_CD');
}

/** Every projection runs the same slower beats, then holds the called race on air. See projection-beats.ts. */
export function callGraphicTiming(_contest: Pick<Contest, 'kind' | 'primary'>) {
  return { resultsMs: PROJECTION_BEATS.resultsMs, autoAdvanceMs: PROJECTION_BEATS.settledMs } as const;
}
