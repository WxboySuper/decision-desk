import assert from 'node:assert/strict';
import { SPEEDS } from '../src/sim/engine';
import { HOLD_TIMEOUT_MS, WatchClock } from '../src/worker/watch-clock';

function equal(actual: unknown, expected: unknown, message?: string): void {
  if (message === undefined) assert.deepEqual(actual, expected);
  else assert.deepEqual(actual, expected, message);
}

function advancingAtEachSpeed(): void {
  for (let speedIdx = 0; speedIdx < SPEEDS.length; speedIdx++) {
    const clock = new WatchClock(10, speedIdx, true);
    equal(clock.snapshot(1000).t, 10);
    equal(clock.snapshot(3000).t, 10 + SPEEDS[speedIdx] * 2);
  }
}

function endTimeIsClamped(): void {
  const clock = new WatchClock(0, 8, true, 25);
  clock.snapshot(0);
  equal(clock.snapshot(10_000).t, 25);
  equal(clock.snapshot(20_000).t, 25);
}

function holdsFreezeAndRewind(): void {
  const clock = new WatchClock(0, 3, true);
  clock.snapshot(0);
  clock.snapshot(10_000);
  clock.hold('a', 4, 10_000);
  equal(clock.snapshot(20_000).t, 4);
  equal(clock.snapshot(20_000).hold, true);
  clock.release('a', 20_000);
  equal(clock.snapshot(22_000).t, 6);
}

function releaseResumesOnlyAfterAllHolds(): void {
  const clock = new WatchClock(0, 3, true);
  clock.snapshot(0);
  clock.hold('a', 3, 1000);
  clock.hold('b', 7, 2000);
  equal(clock.snapshot(3000).t, 1);
  clock.release('a', 3000);
  equal(clock.snapshot(4000).t, 7);
  clock.release('b', 4000);
  equal(clock.snapshot(5000).t, 8);
}

function holdTimeoutResumesClock(): void {
  const clock = new WatchClock(0, 3, true);
  clock.snapshot(0);
  clock.hold('a', 2, 1000);
  equal(clock.snapshot(1000 + HOLD_TIMEOUT_MS - 1).hold, true);
  equal(clock.snapshot(1000 + HOLD_TIMEOUT_MS).hold, false);
  equal(clock.snapshot(1000 + HOLD_TIMEOUT_MS + 1000).t, 2);
}

function disconnectDropsHold(): void {
  const clock = new WatchClock(0, 3, true);
  clock.snapshot(0);
  clock.setConnected('a', true, 0);
  clock.hold('a', 5, 1000);
  clock.setConnected('a', false, 2000);
  equal(clock.snapshot(3000).hold, false);
  equal(clock.snapshot(4000).t, 3);
}

function majority(connectedViewers: number, votesNeeded: number): void {
  const clock = new WatchClock(0, 3, false);
  clock.setConnected('host', true, 0);
  clock.command('host', { type: 'watch-play', playing: false }, 0, true);
  for (let i = 0; i < connectedViewers; i++) clock.setConnected(`v${i}`, true, 0);
  for (let i = 0; i < votesNeeded - 1; i++) {
    clock.command(`v${i}`, { type: 'watch-play', playing: true }, 100 + i, false);
    equal(clock.snapshot(100 + i).playing, false);
  }
  clock.command(`v${votesNeeded - 1}`, { type: 'watch-play', playing: true }, 200, false);
  equal(clock.snapshot(200).playing, true, `${connectedViewers} viewers need ${votesNeeded} votes`);
  equal(clock.snapshot(200).votes, null);
}

function votingMath(): void {
  majority(1, 1);
  majority(2, 2);
  majority(3, 2);
  majority(4, 3);

  const clock = new WatchClock(0, 3, false);
  clock.setConnected('host', true, 0);
  clock.command('host', { type: 'watch-play', playing: false }, 1, true);
  equal(clock.snapshot(1).votes, null);
  clock.setConnected('v', true, 2);
  clock.command('v', { type: 'watch-play', playing: true }, 3, false);
  equal(clock.snapshot(3).playing, true);
}

function disconnectRecomputesVotes(): void {
  const clock = new WatchClock(0, 3, false);
  clock.setConnected('host', true, 0);
  clock.command('host', { type: 'watch-play', playing: false }, 0, true);
  for (const id of ['a', 'b']) clock.setConnected(id, true, 0);
  clock.command('a', { type: 'watch-play', playing: true }, 1, false);
  equal(clock.snapshot(1).votes, { playing: true, count: 1, needed: 2 });
  clock.setConnected('b', false, 2);
  equal(clock.snapshot(2).playing, true);
  equal(clock.snapshot(2).votes, null);
}

function hostPriorityAndVoteClearing(): void {
  const clock = new WatchClock(0, 3, false);
  clock.setConnected('host', true, 0);
  clock.setConnected('a', true, 0);
  clock.setConnected('b', true, 0);
  clock.command('a', { type: 'watch-play', playing: true }, 1, false);
  equal(clock.snapshot(1).votes?.count, 1);
  clock.command('host', { type: 'watch-play', playing: false }, 2, true);
  equal(clock.snapshot(2).playing, false);
  equal(clock.snapshot(2).votes, null);
  clock.command('a', { type: 'watch-play', playing: true }, 3, false);
  clock.command('host', { type: 'watch-speed', speedIdx: 4 }, 4, true);
  equal(clock.snapshot(4).speedIdx, 4);
  equal(clock.snapshot(4).votes, null);
}

function speedIsHostOnly(): void {
  const clock = new WatchClock();
  clock.setConnected('host', true, 0);
  clock.setConnected('viewer', true, 0);
  clock.command('viewer', { type: 'watch-speed', speedIdx: 8 }, 1, false);
  equal(clock.snapshot(1).speedIdx, 3);
  clock.command('host', { type: 'watch-speed', speedIdx: 8 }, 2, true);
  equal(clock.snapshot(2).speedIdx, 8);
}

function jsonRoundTrip(): void {
  const clock = new WatchClock(12, 4, true, 500);
  clock.snapshot(1000);
  const restored = WatchClock.fromJSON(JSON.parse(JSON.stringify(clock)) as ReturnType<WatchClock['toJSON']>, 5000);
  equal(restored.snapshot(5000).t, 12);
  equal(restored.snapshot(6000).t, 12 + SPEEDS[4]);
  equal(restored.snapshot(6000).hold, false);
}

advancingAtEachSpeed();
endTimeIsClamped();
holdsFreezeAndRewind();
releaseResumesOnlyAfterAllHolds();
holdTimeoutResumesClock();
disconnectDropsHold();
votingMath();
disconnectRecomputesVotes();
hostPriorityAndVoteClearing();
speedIsHostOnly();
jsonRoundTrip();
console.log('watch clock tests passed');
