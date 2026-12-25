import assert from 'node:assert/strict';
import { generateScenario } from '../src/sim/generate';
import { canJoinRoom, DEFAULT_ROOM_OPTIONS, MP_PROTOCOL_VERSION } from '../src/shared/protocol';
import { measure, measurementTable, rollingMetrics, OPENING_STATES } from '../scripts/measure-counting-v6';

const sample = [
  { t50: 30, firstCounty: 'A', earlyTilt: -4 },
  { t50: 90, firstCounty: 'B', earlyTilt: 3 },
  { t50: 90, firstCounty: 'B', earlyTilt: 5 },
];
assert.deepEqual(rollingMetrics(sample, 2), [
  { cv: .5, firstCounties: 2, tiltRange: 7, stories: 2 },
  { cv: 0, firstCounties: 1, tiltRange: 2, stories: 1 },
]);

const before = measure(5), after = measure(6);
// Fixed-seed baseline until #10 meets both targets in every five-night run.
const cvPasses = { IN: 20, KY: 17, GA: 19, VA: 21, OH: 19 };
for (const state of OPENING_STATES) {
  for (const size of [2, 5, 10] as const) {
    for (const data of [before, after]) {
      const runs = rollingMetrics(data[state], size);
      assert.equal(runs.length, 31 - size);
      assert.ok(runs.every(run => Number.isFinite(run.cv) && Number.isFinite(run.tiltRange)));
    }
  }
  const five = rollingMetrics(after[state], 5);
  assert.ok(five.filter(run => run.cv >= .35).length >= cvPasses[state], state + ' lost pace variation');
  assert.ok(five.filter(run => run.stories >= 3).length >= (state === 'IN' ? 24 : 26), state + ' lost distinct stories');
  const values = after[state].map(item => item.t50);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
  assert.ok(sd / mean >= .35, `${state} v6 time-to-50 CV must meet .35, got ${(sd / mean).toFixed(2)}`);
  assert.ok(new Set(after[state].slice(0, 5).map(item => Math.round(item.t50 / 30))).size >= 3, `${state} must show at least three distinct time-to-50 stories in five nights`);
  assert.ok(before[state].length === 30 && after[state].length === 30, `${state} measurement uses 30 fixed seeds`);
}

assert.equal(measurementTable(before, after).split('\n').slice(4).length, 30);

const options = { ...DEFAULT_ROOM_OPTIONS('COUNTING6'), modes: { pres: true, sen: false, hou: false } };
assert.equal(options.generationVersion, 6, 'new general rooms use generation 6');
assert.equal(canJoinRoom(options, MP_PROTOCOL_VERSION), true, 'current protocol can join a v6 room');
assert.equal(canJoinRoom(options, MP_PROTOCOL_VERSION - 1), false, 'v6 schedule requires the bumped protocol');

const setup = { seed: 'COUNTING6-REPLAY', generationVersion: 6 as const, modes: { pres: true, sen: false, hou: false }, network: 'Replay', assist: 'analyst' as const };
const first = generateScenario(setup), replay = generateScenario(setup);
assert.deepEqual(replay, first, 'v6 schedule and discrete event replay deterministically');
assert.ok(first.lab?.storylines.some(item => item.startsWith('large-county-delay: ')), 'night reveal identifies the delayed large county state');

const primaryOptions = { ...setup, seed: 'COUNTING6-PRIMARY', primary: { version: 3 as const, party: 'D' as const, candidates: ['Avery Lane', 'Jordan Bell', 'Morgan Reed'] } };
const primaryV6 = generateScenario(primaryOptions);
const primaryV4 = generateScenario({ ...primaryOptions, generationVersion: 4 });
assert.deepEqual(generateScenario(primaryOptions), primaryV6, 'v6 primary reporting schedules replay deterministically');
assert.ok(JSON.stringify(
  primaryV6.contests.map(contest => contest.units.map(unit => unit.batches.map(batch => batch.t))),
  ) !== JSON.stringify(primaryV4.contests.map(contest => contest.units.map(unit => unit.batches.map(batch => batch.t)))),
  'v6 primary schedules use the separate counting stream',
);
console.log('generation 6 counting variability meets its spread and deterministic replay checks');
