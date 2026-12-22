import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';
import { broadcastScenario } from '../src/shared/broadcast-scenario';
import { catchUpLinkedPrimary } from '../src/ui/broadcaster-link-catchup';

// A 12.5 ms runTo matches the measured p95 on the primary room scenario. The room moves at
// 300 sim-min/s, or 5 minutes per 60 Hz frame. The old 3-minute step can only advance 3 minutes
// before its 12 ms frame budget expires, so local time falls behind after a bounded minute.
let wallMs = 0;
let roomT = 0;
const game = {
  t: 0,
  isFinished: () => false,
  runTo(target: number) { this.t = target; wallMs += 12.5; },
};

for (let frame = 0; frame < 60; frame++) {
  roomT += 5;
  const frameStart = wallMs;
  catchUpLinkedPrimary(game, roomT, frameStart, 12, () => wallMs);
  wallMs = Math.max(wallMs, frameStart + 1000 / 60);
}

assert.ok(game.t >= roomT, `local game should reach the room clock within 60 frames (local=${game.t}, room=${roomT})`);

// Exercise the room scenario and the same `new Game(broadcastScenario(...))` construction as BroadcastRoom.
const options = {
  ...DEFAULT_ROOM_OPTIONS('CATCHUP'), broadcast: { version: 1 as const, observer: {}, deskMode: 'ai' as const },
  cycle: { version: 1 as const, parties: ['D', 'R'] as ('D' | 'R')[], newsLevel: 'normal' as const },
  generationVersion: 5 as const, modes: { pres: true, sen: true, hou: true },
};
const primary = new Game(broadcastScenario(options, 'primaries'));
primary.subscribe(() => { primary.observerEvents(); });
let fakeWallMs = 0;
let primaryRoomT = primary.t;
const primaryLinkGame = {
  get t() { return primary.t; },
  isFinished: () => primary.isFinished(),
  runTo(target: number) { primary.runTo(target); fakeWallMs += 12.5; },
};
const firstClose = Math.min(...primary.contests.filter(contest => contest.primary).map(contest => contest.closeT));
for (let frame = 0; frame < 400 && primaryRoomT < firstClose + 60; frame++) {
  primaryRoomT += 5;
  const frameStart = fakeWallMs;
  catchUpLinkedPrimary(primaryLinkGame, primaryRoomT, frameStart, 12, () => fakeWallMs);
  fakeWallMs = Math.max(fakeWallMs, frameStart + 1000 / 60);
}
assert.ok(primary.t > firstClose, `local primary game should pass its first poll close (local=${primary.t}, close=${firstClose})`);
assert.ok(primary.contests.some(contest => contest.primary && contest.total > 0), 'local primary game should process vote batches after the close');

// Crossing ten dead days between primary nights must not run the simulation frame by frame: the catch-up
// should step straight through quiet time and only call runTo at real event boundaries.
{
  const day = 24 * 60;
  const contests = [
    { closeT: 600, units: [{ batches: [{ t: 570 }] }], primary: { date: '2028-01-16' } },
    { closeT: 600 + 10 * day, units: [{ batches: [{ t: 600 + 10 * day + 10 }] }], primary: { date: '2028-01-26' } },
  ];
  let calls = 0;
  const deadGame = {
    t: -5,
    contests,
    isFinished: () => false,
    runTo(target: number) { calls++; this.t = Math.max(this.t, target); return { t: this.t, blocked: false }; },
  };
  const endT = 600 + 10 * day + 25;
  let roomT = deadGame.t;
  while (roomT < endT) {
    roomT = Math.min(endT, roomT + 5);
    catchUpLinkedPrimary(deadGame as never, roomT, 0, 12, () => 0);
  }
  assert.ok(calls <= 10, `ten dead days should take only a few runTo calls, took ${calls}`);
  assert.equal(deadGame.t, endT, 'quiet catch-up still advances the local clock to the room target');
}

// Election night at 60 sim-min/s: a 17 fps browser gets 3.53 sim-min per frame. Model the dense vote
// batches of a general-election night (5 ms of simulated CPU per sim-minute) and a 12 ms slice like the
// control-room link loop. A fixed 12 ms slice can only run 2.4 minutes per frame and falls permanently
// behind the room clock; recovering when behind must process enough of the room's pace to stay caught up.
{
  const step = 0.2;
  const endT = 900;
  const times: number[] = [];
  for (let t = 0; t <= endT + 1e-9; t += step) times.push(Math.round(t * 1000) / 1000);
  const contests = [{ closeT: endT + 50, units: [{ batches: times.map(t => ({ t })) }], rivalPending: [] }];
  const nextTime = (after: number) => {
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! <= after + 1e-9) lo = mid + 1; else hi = mid; }
    return times[lo] ?? null;
  };
  let wallMs = 0;
  const game = {
    t: -5,
    contests,
    isFinished() { return this.t >= endT; },
    nextVoteTime() { return nextTime(this.t); },
    nextDeskCallTime() { return null; },
    runTo(target: number) {
      const before = this.t;
      const stop = target;
      this.t = Math.max(before, Math.min(stop, endT));
      wallMs += (this.t - before) * 5;
    },
  };
  const fps = 17;
  let roomT = game.t;
  let maxLag = 0;
  for (let frame = 0; frame < fps * 8 && !game.isFinished(); frame++) {
    roomT = Math.min(endT, roomT + 60 / fps);
    const frameStart = wallMs;
    catchUpLinkedPrimary(game as never, roomT, frameStart, 12, () => wallMs, 40, () => undefined);
    maxLag = Math.max(maxLag, roomT - game.t);
  }
  assert.ok(maxLag <= 5, `a 17 fps linked night keeps up with a 60 sim-min/s room clock (max lag ${maxLag.toFixed(1)} min)`);
}

// Reaching the room target (a closing hold) or finishing the night flushes one notification even though
// runTo notifications are coalesced during catch-up, so the monitor and feed never miss the last state.
{
  let notified = 0;
  const flag = { t: 0, isFinished() { return false; }, runTo(target: number) { this.t = target; } };
  const room = { ...flag, contests: [{ closeT: 100, units: [{ batches: [{ t: 10 }] }] }] };
  catchUpLinkedPrimary(room as never, 5, 0, 12, () => 0, 40, () => notified++);
  assert.equal(notified, 1, 'reaching a hold target flushes a notification');
  const finished = { t: 0, isFinished() { return this.t >= 5; }, runTo(target: number) { this.t = target; } };
  catchUpLinkedPrimary(finished as never, 5, 0, 12, () => 0, 40, () => notified++);
  assert.equal(notified, 2, 'finishing the night flushes a notification');
}

console.log('broadcaster link catch-up: bounded-frame and primary-room catch-up passed');
