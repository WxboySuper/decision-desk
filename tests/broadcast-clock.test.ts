import assert from 'node:assert/strict';
import * as clockModule from '../src/shared/broadcast-clock';
import { FAST_FORWARD_SPEED, PRIMARY_DEAD_TIME_SPEED, PRIMARY_FAST_FORWARD_SPEED, RoomClock, roomClockTargetAt, type ClockOracle } from '../src/shared/broadcast-clock';
import { POLLS_COUNTDOWN_MINUTES, speedValue } from '../src/sim/engine';

const oracle: ClockOracle = { closings: () => [60, 120], nextVoteTime: t => Math.floor(t / 5 + 1) * 5, nextCallTime: t => t + 60 };
const make = (extra = {}) => new RoomClock(oracle, { anchorT: 0, live: true, playing: true, ...extra });
let c = make();
assert.equal(speedValue(FAST_FORWARD_SPEED), 15, 'general-night fast-forward is 15 sim-minutes per second');
assert.ok(speedValue(PRIMARY_FAST_FORWARD_SPEED) <= 15, 'a primary skip across events runs no faster than a browser sustains');
assert.equal(speedValue(PRIMARY_DEAD_TIME_SPEED), 300, 'skipping empty dead time uses the quiet fast-forward speed');
c.skip('votes', 3, 0); assert.equal(c.toJSON().speedIdx, FAST_FORWARD_SPEED, 'general skip uses 6');
const primary = new RoomClock({ ...oracle, fastForwardSpeed: PRIMARY_FAST_FORWARD_SPEED }, { anchorT: 0, live: true, playing: true });
primary.skip('votes', 3, 0, 30); assert.equal(primary.toJSON().speedIdx, PRIMARY_FAST_FORWARD_SPEED, 'primary event skip uses the bounded primary speed');
assert.deepEqual(primary.advance(2_000, oracle), [{ kind: 'skip-done' }]); assert.equal(primary.targetT(2_000), 30);
const adaptive = { ...oracle, fastForwardSpeed: PRIMARY_FAST_FORWARD_SPEED, fastForwardSpeedFor: (_after: number, capT: number) => capT > 100 ? PRIMARY_DEAD_TIME_SPEED : PRIMARY_FAST_FORWARD_SPEED };
const deadSkip = new RoomClock(adaptive, { anchorT: 0, live: true, playing: true });
deadSkip.skip('call', 3, 0, 200); assert.equal(deadSkip.toJSON().speedIdx, PRIMARY_DEAD_TIME_SPEED, 'a skip with no events before its cap uses the quiet dead-time speed');
const eventSkip = new RoomClock(adaptive, { anchorT: 0, live: true, playing: true });
eventSkip.skip('votes', 3, 0, 30); assert.equal(eventSkip.toJSON().speedIdx, PRIMARY_FAST_FORWARD_SPEED, 'a skip that crosses events uses the bounded speed');
c = make({ anchorT: 50 }); c.skip('closing', 1, 0);
assert.deepEqual(c.advance(100_000, oracle), [{ kind: 'closing-hold', closeT: 60 }]);
assert.equal(c.toJSON().speedIdx, 1, 'a closing hold restores the requested post-skip speed');
c = make({ anchorT: 0, speedIdx: 3 }); c.skip('votes', 3, 0);
const skipMs = 5 / speedValue(FAST_FORWARD_SPEED) * 1000;
assert.deepEqual(c.advance(skipMs + 1000, oracle), [{ kind: 'skip-done' }]);
assert.ok(Math.abs(c.targetT(skipMs + 1000) - (5 + speedValue(3))) < 1e-9);
const pausedSkip = new RoomClock({ ...oracle, fastForwardSpeed: PRIMARY_FAST_FORWARD_SPEED }, { anchorT: 0, live: true, playing: true, speedIdx: 3 });
pausedSkip.skip('call', 3, 0, 300);
assert.equal(pausedSkip.toJSON().speedIdx, PRIMARY_FAST_FORWARD_SPEED, 'the skip runs at the fast-forward speed');
pausedSkip.pause(1_000);
assert.equal(pausedSkip.toJSON().speedIdx, 3, 'pausing during a skip returns the speed the Speed select showed before it');
pausedSkip.play(2_000);
assert.equal(pausedSkip.toJSON().speedIdx, 3, 'playing after a paused skip keeps that selected speed');
assert.deepEqual(c.advance(10_000_000, oracle), [{ kind: 'closing-hold', closeT: 60 }]);
assert.equal(c.targetT(20_000_000), 60 - POLLS_COUNTDOWN_MINUTES);

// At 60x a poll-closing hold must not snap the playout clock forward by the 750 ms playout delay
// (45 sim-minutes). The client is still on the previous playing segment until its playout time reaches
// the hold's effective time, then reaches the stop exactly, stays held for the server hold and resumes
// when playout reaches the Play op.
{
  const speedIdx = 7; // 60 sim-min/s
  const anchorMs = 1_000_000;
  const capT = 600;
  const base = anchorMs + (capT / speedValue(speedIdx)) * 1000; // server reaches the closing stop here
  const play = { anchorMs, anchorT: 0, playing: true, speedIdx, nextCapT: capT };
  const hold = { anchorMs: base, anchorT: capT, playing: false, speedIdx, nextCapT: null };
  const resume = { anchorMs: base + 350, anchorT: capT, playing: true, speedIdx, nextCapT: capT + 60 };
  const segments = [
    { at: anchorMs, clock: play },
    { at: base, clock: hold },
    { at: base + 350, clock: resume },
  ];
  assert.ok(Math.abs((roomClockTargetAt(segments, base - 750) ?? NaN) - 555) < 1e-9,
    'playout 750 ms before the hold is still 45 sim minutes before the stop, not snapped onto it');
  assert.ok(Math.abs((roomClockTargetAt(segments, base - 250) ?? NaN) - 585) < 1e-9,
    'the playout clock keeps approaching the hold at 60x');
  assert.equal(roomClockTargetAt(segments, base), capT, 'playout reaches the closing stop at the hold effective time');
  assert.equal(roomClockTargetAt(segments, base + 200), capT, 'the closing hold pauses the playout clock');
  assert.equal(roomClockTargetAt(segments, base + 350), capT, 'the playout clock stays at the stop until the Play op is effective');
  assert.ok(Math.abs((roomClockTargetAt(segments, base + 450) ?? NaN) - (capT + 6)) < 1e-9,
    'the playout clock resumes from the stop after the Play op');
  // The visible clock state (Paused / speed) must follow the same playout segment as the time, not the
  // latest server state: otherwise the header says Paused while the clock runs up to 45 sim-min past the
  // hold at 60x, and two clients can read different paused times (#178).
  const stateAt = (clockModule as unknown as { roomClockStateAt?: (s: typeof segments, playout: number) => { playing: boolean; speedIdx: number } | null }).roomClockStateAt;
  const beforeHold = stateAt?.(segments, base - 250);
  assert.ok(beforeHold?.playing === true && beforeHold.speedIdx === speedIdx,
    'playout state is still playing at 60x before the hold reaches playout');
  const atHold = stateAt?.(segments, base + 200);
  assert.ok(atHold?.playing === false, 'playout state is paused once the hold reaches playout');
  const afterResume = stateAt?.(segments, base + 450);
  assert.ok(afterResume?.playing === true && afterResume.speedIdx === speedIdx,
    'playout state plays again once the Play op reaches playout');
}
// A closing released by Play (played through at the hold) is published so every browser can mark it
// handled instead of expiring it into a pinned missed/replay prompt (#173).
{
  const held = make({ anchorT: 50 });
  held.skip('closing', 1, 0);
  assert.deepEqual(held.advance(100_000, oracle), [{ kind: 'closing-hold', closeT: 60 }]);
  assert.deepEqual(held.toProgramClock(100_000).releasedClosings, [], 'a held closing is not released yet');
  held.play(101_000);
  const resumed = held.toProgramClock(101_000);
  assert.ok(resumed.releasedClosings?.includes(60), 'playing through a held closing publishes it as released');
}
console.log('broadcast clock tests passed');

// Skipping to the closing the clock is already held at must not stack a second hold for it.
const heldAgain = make({ anchorT: 50 });
heldAgain.skip('closing', 3, 0); heldAgain.advance(100_000, oracle);
heldAgain.skip('closing', 3, 100_000, 60 - POLLS_COUNTDOWN_MINUTES); heldAgain.advance(100_001, oracle);
assert.equal(heldAgain.toJSON().holds.length, 1, 'one hold per closing');
assert.equal(heldAgain.toJSON().playing, false, 'the clock stays held');
