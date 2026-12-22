import { POLLS_COUNTDOWN_MINUTES } from '../sim/engine';
import { NIGHT_OPEN_LEAD_MIN } from '../shared/primary-schedule';

const EPS = 1e-9;
/** How many sim minutes a linked client may trail the room clock before it shows "Catching up" and the
 *  director's skip controls wait for it. */
export const LINK_CATCH_UP_LIMIT_MINUTES = 5;
/** Per-frame simulation CPU while a linked client is keeping up. */
export const LINK_CATCH_UP_FRAME_MS = 12;
/** Per-frame CPU allowed while the client is behind the room clock. A browser that renders slowly gets fewer
 *  animation frames per second; a fixed 12 ms slice can then advance slower than a 60 sim-min/s room clock,
 *  so the client never closes the gap. While behind, let a frame use up to this slice (still under the 50 ms
 *  long-task threshold) to run at the room's pace and recover within a few frames. */
export const LINK_CATCH_UP_RECOVERY_MS = 32;
/** Lag over which the recovery slice applies. At 60x one browser frame is several sim-minutes, so any frame
 *  that starts a little behind needs to finish the frame at the room's target. */
export const LINK_CATCH_UP_RECOVERY_LAG_MINUTES = 0.5;

export function linkCatchUpLag(targetT: number, localT: number): number {
  return Math.max(0, targetT - localT);
}

export function isLinkCatchingUp(targetT: number, localT: number, limitMinutes = LINK_CATCH_UP_LIMIT_MINUTES): boolean {
  return linkCatchUpLag(targetT, localT) > limitMinutes + EPS;
}

type CatchUpBatch = { t: number };
type CatchUpContest = {
  closeT: number;
  units: readonly { batches: readonly CatchUpBatch[] }[];
  primary?: { date?: string };
  rivalPending?: readonly ({ t: number } | null)[];
};

export interface LinkCatchUpGame {
  t: number;
  isFinished(): boolean;
  runTo(target: number): unknown;
  contests?: readonly CatchUpContest[];
  nextVoteTime?(): number | null;
  nextDeskCallTime?(): number | null;
}

const timelines = new WeakMap<readonly CatchUpContest[], readonly number[]>();

/** Every sim minute a linked game can change at: vote batches, poll closings, their countdowns, rival call
 *  deadlines and the primary night openings whose cards air. Sorted and deduplicated once per scenario. */
export function primaryCatchUpTimeline(contests: readonly CatchUpContest[]): readonly number[] {
  const cached = timelines.get(contests);
  if (cached) return cached;
  const times = new Set<number>();
  const nightCloses = new Map<string, number>();
  for (const contest of contests) {
    times.add(contest.closeT);
    times.add(contest.closeT - POLLS_COUNTDOWN_MINUTES);
    for (const unit of contest.units) for (const batch of unit.batches) times.add(batch.t);
    for (const pending of contest.rivalPending ?? []) if (pending) times.add(pending.t);
    const date = contest.primary?.date;
    if (date) nightCloses.set(date, Math.min(nightCloses.get(date) ?? Infinity, contest.closeT));
  }
  for (const closeT of nightCloses.values()) times.add(closeT - NIGHT_OPEN_LEAD_MIN);
  const sorted = [...times].filter(Number.isFinite).sort((a, b) => a - b);
  timelines.set(contests, sorted);
  return sorted;
}

function nextAfter(times: readonly number[], after: number): number | null {
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= after + EPS) lo = mid + 1;
    else hi = mid;
  }
  return lo < times.length ? times[lo]! : null;
}

function nextBoundary(game: LinkCatchUpGame, times: readonly number[], after: number): number | null {
  let next = nextAfter(times, after);
  const consider = (t: number | null | undefined) => {
    if (typeof t === 'number' && t > after + EPS && (next === null || t < next)) next = t;
  };
  consider(game.nextVoteTime?.());
  consider(game.nextDeskCallTime?.());
  return next;
}

/** Advance a linked game toward the room clock. Cross every event boundary (vote batch, poll close,
 *  countdown, desk call, rival call or primary night opening) through Game.runTo, and cross quiet dead
 *  time by moving the clock straight to the room target without running the simulation. */
export function catchUpLinkedPrimary(game: LinkCatchUpGame, target: number, frameStart: number, budgetMs = LINK_CATCH_UP_FRAME_MS,
  now: () => number = () => performance.now(), maxSteps = 40, notify?: () => void): number {
  const timeline = game.contests ? primaryCatchUpTimeline(game.contests) : null;
  let steps = 0;
  let flushed = false;
  while (steps < maxSteps && game.t < target - EPS && !game.isFinished()) {
    const exhausted = typeof game.nextVoteTime === 'function' && game.nextVoteTime() === null && !game.isFinished();
    const behind = target - game.t > LINK_CATCH_UP_RECOVERY_LAG_MINUTES + EPS;
    const budget = behind ? Math.max(budgetMs, LINK_CATCH_UP_RECOVERY_MS) : budgetMs;
    if (!timeline || exhausted) {
      const before = game.t;
      game.runTo(target);
      steps++;
      if (game.t <= before || now() - frameStart > budget) break;
      continue;
    }
    const next = nextBoundary(game, timeline, game.t);
    if (next === null || next > target + EPS) {
      game.t = target;
      notify?.();
      flushed = true;
      steps++;
      break;
    }
    const before = game.t;
    game.runTo(Math.min(target, next));
    steps++;
    if (game.t <= before || now() - frameStart > budget) break;
  }
  // Notify once when the local game reached the room target (including a closing hold) or finished, so a
  // throttled runTo notification cannot leave the monitor/feed a frame or an event behind.
  if (!flushed && steps > 0 && (game.isFinished() || game.t >= target - EPS)) notify?.();
  return steps;
}
