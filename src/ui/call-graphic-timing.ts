import type { Contest } from '../sim/types';

export const CALL_RESULTS_FADE_MS = 300;
export const STATE_CALL_TIMING = { resultsMs: 4_700, autoAdvanceMs: 7_500 } as const;
export const PRESIDENTIAL_STATE_REVEAL_MS = 2_700;
export const PRESIDENTIAL_STATE_HOLD_MS = 10_000;
export const PRESIDENTIAL_STATE_MAP_HOLD_MS = 3_300;

/** The comparison gets ten full seconds after the intro has completely cleared. */
export const PRESIDENTIAL_STATE_CALL_TIMING = {
  resultsMs: PRESIDENTIAL_STATE_REVEAL_MS + PRESIDENTIAL_STATE_HOLD_MS,
  autoAdvanceMs: PRESIDENTIAL_STATE_REVEAL_MS + PRESIDENTIAL_STATE_HOLD_MS + PRESIDENTIAL_STATE_MAP_HOLD_MS,
} as const;

export function isPresidentialStateProjection(contest: Pick<Contest, 'kind' | 'primary'>) {
  return !contest.primary && (contest.kind === 'PRES' || contest.kind === 'PRES_CD');
}

/** Primary, Senate and House presentations retain their existing schedules. */
export function callGraphicTiming(contest: Pick<Contest, 'kind' | 'primary'>) {
  return isPresidentialStateProjection(contest) ? PRESIDENTIAL_STATE_CALL_TIMING : STATE_CALL_TIMING;
}
