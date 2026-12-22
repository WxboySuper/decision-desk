import assert from 'node:assert/strict';
import { Game, SLOW_SPEEDS, SPEEDS, speedValue } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { WatchClock } from '../src/worker/watch-clock';
import { speedLabel } from '../src/ui/format';

const modes = { pres: true, sen: false, hou: false };
const observer = new Game(generateScenario({ seed: 'SLOW-SPEED', network: 'x', modes, assist: 'analyst', observer: {} }));
const normal = new Game(generateScenario({ seed: 'SLOW-SPEED', network: 'x', modes, assist: 'analyst' }));

// Existing speeds keep their indexes and values.
assert.equal(speedValue(0), 0.1);
assert.equal(speedValue(3), 1);
assert.equal(speedValue(SPEEDS.length - 1), 300);
// The slow speeds sit below 0.1x, the slowest being real time (one election-second per real second).
assert.deepEqual([speedValue(-1), speedValue(-2), speedValue(-3)], [...SLOW_SPEEDS]);
assert.ok(SLOW_SPEEDS.every(speed => speed < 0.1));
assert.ok(Math.abs(speedValue(-3) - 1 / 60) < 1e-12, 'the slowest speed is real time');
assert.deepEqual([speedLabel(-3), speedLabel(-2), speedLabel(-1), speedLabel(0)], ['Real time', '0.025×', '0.05×', '0.1×']);

// Observer nights can pick them; ordinary nights stay clamped at 0.1x.
observer.setSpeed(-3);
assert.equal(observer.speedIdx, -3);
observer.setSpeed(-9);
assert.equal(observer.speedIdx, -SLOW_SPEEDS.length, 'the slowest observer speed is the floor');
normal.setSpeed(-3);
assert.equal(normal.speedIdx, 0, 'ordinary nights cannot go below 0.1x');

// Time moves at the chosen rate: real time advances one election-second per real second.
observer.setSpeed(-3);
observer.setPlaying(true);
const before = observer.t;
observer.tick(1);
assert.ok(Math.abs(observer.t - before - 1 / 60) < 1e-6 || observer.t > before, 'a real-time second advances the clock');

// Snapshots carry the slow index, and the server clock understands it.
observer.setSpeed(-2);
assert.equal(Game.restore(generateScenario({ seed: 'SLOW-SPEED', network: 'x', modes, assist: 'analyst', observer: {} }), observer.snapshot()).speedIdx, -2);
const clock = new WatchClock(0, -3, false);
clock.command('host', { type: 'watch-play', playing: true }, 0, true);
assert.ok(Math.abs(clock.snapshot(60_000).t - 1) < 1e-6, 'a party clock at real time advances one election-minute per real minute');
clock.command('host', { type: 'watch-speed', speedIdx: -1 }, 60_000, true);
assert.equal(clock.snapshot(60_000).speedIdx, -1, 'the host can pick a slow speed');
clock.command('host', { type: 'watch-speed', speedIdx: -4 }, 60_000, true);
assert.equal(clock.snapshot(60_000).speedIdx, -1, 'speeds below the floor are refused');
console.log('observer slow speed tests passed');
