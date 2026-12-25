import { POLLS_COUNTDOWN_MINUTES, speedValue, type Game } from '../sim/engine';

/** The control room's clock rules, kept out of React so they run in the same step as the clock itself.
 *  A hold that waits for a re-render is too late: at 60× an hour of night passes every real second. */

const EPS = 1e-9;

/** The earliest of the stop minutes that are set, or null. A primary night holds at its opening card and at each
 *  closing's countdown moment; the clock stops at whichever comes first. */
export function earliestStop(...stops: (number | null)[]): number | null {
  const set = stops.filter((stop): stop is number => stop !== null);
  return set.length ? Math.min(...set) : null;
}

/** The countdown moment (5 sim seconds before the polls close) of the next closing the clock must stop at,
 *  skipping closings the producer has released (countdown run, skipped, or played through). Null if none left.
 *  Primary closings count too: each primary closing airs its countdown just like a general-election closing. */
export function nextClosingStop(game: Game, released: ReadonlySet<number>, fromT: number = game.t): number | null {
  let best: number | null = null;
  for (const c of game.contests) {
    if (released.has(c.closeT) || c.closeT <= fromT + EPS) continue;
    const stop = c.closeT - POLLS_COUNTDOWN_MINUTES;
    if (stop < fromT - EPS) continue;
    if (best === null || stop < best) best = stop;
  }
  return best;
}

/** The closing whose countdown moment the clock is sitting at, if any. */
export function closingAt(game: Game, released: ReadonlySet<number>): number | null {
  const stop = nextClosingStop(game, released);
  return stop !== null && Math.abs(game.t - stop) < EPS ? stop + POLLS_COUNTDOWN_MINUTES : null;
}

export type ClockLimits = {
  /** Pause here (a held poll closing). */
  holdAt: number | null;
  /** Stop a fast-forward here (it keeps playing; the caller restores the speed). */
  stopAt: number | null;
};
export type ClockStep = 'idle' | 'ran' | 'held' | 'stopped';

/** Advance one frame without ever passing a limit. Reaching `holdAt` pauses the night in this same step. */
export function stepClock(game: Game, dtSec: number, limits: ClockLimits): ClockStep {
  if (!game.playing || dtSec <= 0) return 'idle';
  const proposed = game.t + Math.min(0.25, dtSec) * speedValue(game.speedIdx);
  const caps = [limits.holdAt, limits.stopAt].filter((x): x is number => x !== null && x >= game.t - EPS);
  const cap = caps.length ? Math.min(...caps) : null;
  if (cap !== null && proposed >= cap - EPS) {
    // runTo stops at the engine's own next boundary (a vote batch, a desk call); only a limit actually reached counts.
    if (cap > game.t + EPS) game.runTo(cap);
    if (game.t < cap - EPS) return 'ran';
    if (limits.holdAt !== null && Math.abs(cap - limits.holdAt) < EPS) { game.setPlaying(false); return 'held'; }
    return 'stopped';
  }
  game.tick(Math.min(0.25, dtSec));
  return 'ran';
}

/** The speed to continue at after a fast-forward: the one you had, unless you chose another. */
export function speedAfterFastForward(before: number, after: number | 'mine'): number {
  return after === 'mine' ? before : after;
}

export type FastForwardUntil = 'votes' | 'closing' | 'call';
/** Fast-forward runs at 15×: quick, and every stop is exact anyway. */
export const FAST_FORWARD_SPEED = 6;

/** Where a fast-forward must stop, enforced in the clock step like a hold: the next vote batch, the desk's next
 *  decided call, or the next closing's countdown moment. Null when there is nothing (yet) to stop at. */
export function fastForwardStop(game: Game, until: FastForwardUntil | null, released: ReadonlySet<number>): number | null {
  if (!until) return null;
  if (until === 'closing') return nextClosingStop(game, released);
  const at = until === 'votes' ? game.nextVoteTime() : game.nextDeskCallTime();
  return at !== null && at > game.t + EPS ? at : null;
}
