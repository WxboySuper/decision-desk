import type { Candidate, Contest } from '../sim/types';
import { contestDelegates } from '../sim/primary';
import { PROJECTION_BEATS } from './projection-beats';
import { PRIMARY_COLORS } from '../sim/primary-colors';

export const PRIMARY_STATE_RESULTS_MS = PROJECTION_BEATS.resultsMs + PROJECTION_BEATS.resultsFadeMs;
export const PRIMARY_STATE_ADVANCE_MS = PROJECTION_BEATS.settledMs;
export const PRIMARY_NOMINATION_RESULTS_MS = 12_200;

/** A state projection identifies a winner; it does not award that winner the entire delegation.
 *  Senate, governor and House primaries have no delegates: their projection names the party's nominee. */
export function primaryProjectionFacts(contest: Contest, candidate: Candidate) {
  if (!contest.primary) return null;
  const index = contest.cands.findIndex(person => candidate.id ? person.id === candidate.id : person.name === candidate.name);
  if (index < 0) return null;
  const party = candidate.party === 'R' ? 'REPUBLICAN' : 'DEMOCRATIC';
  const color = candidate.color ?? PRIMARY_COLORS[index % PRIMARY_COLORS.length];
  const complete = contest.unitsDone === contest.units.length;
  if (contest.primary.downBallot) {
    const office = contest.kind === 'SEN' ? 'SENATE' : contest.kind === 'GOV' ? 'GOVERNOR' : 'HOUSE';
    return { party, color, downBallot: true as const, office, totalDelegates: 0, delegates: 0, delegateLabel: '', complete };
  }
  const delegates = contestDelegates(contest, true)[index] ?? 0;
  return {
    party,
    color,
    downBallot: false as const,
    office: 'PRESIDENT',
    totalDelegates: contest.primary.delegates,
    delegates,
    delegateLabel: complete ? 'DELEGATES AWARDED' : 'ESTIMATED DELEGATES',
    complete,
  };
}

/** Reset every decorative layer to one common clock without moving the scene or camera. */
export function replayProjection(root: HTMLElement | null, timeline = document.timeline) {
  const start = timeline.currentTime;
  for (const animation of root?.getAnimations({ subtree: true }) ?? []) {
    animation.pause();
    animation.currentTime = 0;
    animation.play();
    if (start !== null) animation.startTime = start;
  }
}
