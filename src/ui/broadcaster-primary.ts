import type { Game } from '../sim/engine';
import type { FeedState } from './broadcaster-types';
import { NIGHT_OPEN_LEAD_MIN, PRIMARY_LEAD_MIN, primaryNights, type PrimaryNight } from './primary-schedule';
import { nextClosingStop, earliestStop } from './broadcaster-clock';
import { cyclePartyStandingsCached } from './primary-standings';

const EPS = 1e-9;

/** The sim minute at which the clock must hold for the next unreleased primary night, or null if none is left. */
export function nextNightStop(game: Game, released: ReadonlySet<string>): number | null {
  for (const night of primaryNights(game)) {
    if (released.has(night.date)) continue;
    const openT = night.closeT - NIGHT_OPEN_LEAD_MIN;
    if (openT >= game.t - EPS) return openT;
  }
  return null;
}

/** A director's explicit jump to the next contest night, bounded at its opening card. */
export function nextPrimaryNightJump(game: Game, afterT = game.t): number | null {
  for (const night of primaryNights(game)) {
    const openT = night.closeT - NIGHT_OPEN_LEAD_MIN;
    if (openT > afterT + EPS) return openT;
  }
  return null;
}

/** The minute a room director's fast-forward sends as its `skip` cap in primaries, from the room's minute.
 *  Between nights it is the next night's opening card. A skip to the next closing stops where solo does: at
 *  that closing's countdown moment, not the close itself. `callT` is the desk's next call, if it has one. */
export function linkSkipCap(game: Game, until: 'votes' | 'closing' | 'call', roomT: number, releasedCloses: ReadonlySet<number>, callT?: number): number | undefined {
  const jump = nextPrimaryNightJump(game, roomT);
  if (until === 'closing') return earliestStop(jump, nextClosingStop(game, releasedCloses, roomT)) ?? undefined;
  const activeNight = game.contests.some(contest => contest.primary && contest.closeT > roomT && contest.closeT - NIGHT_OPEN_LEAD_MIN <= roomT + EPS);
  if (!activeNight && jump !== null) return jump;
  if (until === 'call' && (callT === undefined || callT > roomT + EPS)) return callT;
  return game.contests.filter(contest => contest.primary)
    .flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t)))
    .filter(t => t > roomT + EPS).sort((a, b) => a - b)[0] ?? jump ?? undefined;
}

/** How long after a night's first polls close it is offered as over even if a race is still uncalled. */
export const PRIMARY_NIGHT_GIVE_UP_MIN = 12 * 60;

/** The primary night that has just wrapped up, with the one after it: every race is called (or counted out), or a
 *  night has passed on a count that drags, and the next night has not opened yet. Null at any other time, including
 *  after the last night of the season (the season-complete banner covers that). `counting` says ballots are left. */
export function finishedPrimaryNight(game: Game): { date: string; next: PrimaryNight; counting: boolean } | null {
  const nights = primaryNights(game);
  const over = (night: PrimaryNight) => night.done || (night.closeT + PRIMARY_NIGHT_GIVE_UP_MIN <= game.t)
    || night.contests.every(contest => contest.closeT <= game.t && (contest.pctIn >= 1 || game.deskCallFor(contest.id) !== null));
  let last = nights.length - 1;
  while (last >= 0 && !over(nights[last]!)) last--;
  const next = nights[last + 1];
  if (last < 0 || !next || next.opened) return null;
  return { date: nights[last]!.date, next, counting: !nights[last]!.done };
}

/** The unreleased primary night whose opening minute the clock is sitting at, if any. */
export function nightAt(game: Game, released: ReadonlySet<string>): PrimaryNight | null {
  for (const night of primaryNights(game)) {
    if (released.has(night.date)) continue;
    if (Math.abs(night.closeT - NIGHT_OPEN_LEAD_MIN - game.t) <= EPS) return night;
  }
  return null;
}

/** Add this primary night's opening card and any clinched nominations to the feed, once each by id. */
export function primaryFeedItems(state: FeedState, game: Game): FeedState {
  const seen = new Set(state.items.map(item => item.id));
  const items = [...state.items];
  for (const night of primaryNights(game)) {
    const openT = night.closeT - NIGHT_OPEN_LEAD_MIN;
    const id = `night:${night.date}`;
    if (seen.has(id) || openT > game.t + EPS || night.closeT <= game.t) continue;
    seen.add(id);
    items.push({ id, t: game.t, kind: 'night', date: night.date, openT, closeT: night.closeT, status: 'new' });
  }
  const standings = cyclePartyStandingsCached(game);
  for (const party of game.scenario.cycleSeason?.parties ?? []) {
    const nominee = standings[party]?.nominee;
    const id = `nominee:${party}`;
    if (nominee == null || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, t: game.t, kind: 'nomination', party, index: nominee, status: 'new' });
  }
  return { ...state, items };
}

/** Mark night cards still waiting for a decision once their first polls have closed. */
export function expireNights(state: FeedState, nowT: number): FeedState {
  return { ...state, items: state.items.map(item => item.kind === 'night' && item.status === 'new' && item.closeT < nowT ? { ...item, status: 'missed' } : item) };
}

/** The minute a dead-time jump lands on, or null while a count is running or nothing is left to skip to:
 *  the first stop ahead, which is the next night's opening card or the next closing's countdown moment,
 *  else five minutes before the next closing. A jump never passes a closing, so each one airs.
 *  Solo jumps there locally; a room director sends it as a `skip` cap so every browser follows the room clock. */
export function deadTimeTarget(game: Game, released: ReadonlySet<string>, releasedCloses: ReadonlySet<number> = new Set()): number | null {
  if (game.isFinished()) return null;
  const counting = game.contests.some(contest => contest.closeT <= game.t && contest.pctIn < 1);
  if (counting) return null;
  const next = game.contests.filter(contest => contest.closeT > game.t).sort((a, b) => a.closeT - b.closeT)[0];
  if (!next) return null;
  const stop = earliestStop(nextNightStop(game, released), nextClosingStop(game, releasedCloses));
  if (stop !== null && stop > game.t + EPS) return stop;
  const fallback = next.closeT - PRIMARY_LEAD_MIN;
  return fallback > game.t ? fallback : null;
}

/** Jump over dead time between primary nights and closings, to `deadTimeTarget`. */
export function skipDeadTime(game: Game, released: ReadonlySet<string>, releasedCloses: ReadonlySet<number> = new Set()): boolean {
  const target = deadTimeTarget(game, released, releasedCloses);
  if (target === null) return false;
  game.fastForward(target);
  return true;
}
