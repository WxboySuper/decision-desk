import assert from 'node:assert/strict';
import { generateScenario } from '../src/sim/generate';
import { canJoinRoom, DEFAULT_ROOM_OPTIONS, MP_PROTOCOL_VERSION } from '../src/shared/protocol';
import { measure, rollingMetrics, OPENING_STATES } from '../scripts/measure-counting-v6';
import { SOLO_GENERATION_VERSION } from '../src/ui/lab';
import type { Scenario, SetupOptions } from '../src/sim/types';

const latest = measure(7);
for (const state of OPENING_STATES) {
  const five = rollingMetrics(latest[state], 5);
  // #10 targets in five-night runs over 30 fixed nights: random nights cannot guarantee every run.
  assert.ok(five.filter(run => run.cv >= .35).length >= 24, state + ' pace spread in five-night runs');
  assert.equal(five.filter(run => run.stories >= 3).length, five.length, state + ' needs three counting stories in every five-night run');
  const tilts = latest[state].map(item => item.earlyTilt);
  assert.ok(Math.min(...tilts) <= -15 && Math.max(...tilts) >= 15, state + ' early vote must mislead in both directions on some nights');
}

const setup: SetupOptions = { seed: 'COUNTING7-REPLAY', generationVersion: 7, modes: { pres: true, sen: true, gov: true, hou: true }, houseGeographyVersion: 3, network: 'Replay', assist: 'analyst' };
const primary: SetupOptions = { ...setup, seed: 'COUNTING7-PRIMARY', houseGeographyVersion: undefined, primary: { version: 3, party: 'D', candidates: ['Avery Lane', 'Jordan Bell', 'Morgan Reed'] } };

// Only report times and the early/election-day mix move: county totals and batch sizes stay those of v4.
const sizes = (scenario: Scenario) => scenario.contests.map(contest => contest.units.map(unit => ({
  totals: contest.cands.map((_, index) => unit.batches.reduce((sum, batch) => sum + batch.votes[index], 0)),
  batches: unit.batches.map(batch => `${batch.type}:${batch.votes.reduce((a, b) => a + b, 0)}`).sort(),
})));
for (const options of [setup, primary]) {
  const night = generateScenario(options), base = generateScenario({ ...options, generationVersion: 4 });
  assert.deepEqual(generateScenario(options), night, 'v7 replays deterministically');
  assert.equal(night.generationVersion, 7);
  assert.deepEqual(sizes(night), sizes(base), 'v7 keeps county totals and batch sizes');
  for (const contest of night.contests) for (const unit of contest.units) {
    assert.ok(unit.batches.every((batch, i) => batch.t >= contest.closeT && (!i || batch.t >= unit.batches[i - 1].t)), 'reports are ordered and after poll close');
    assert.ok(unit.batches.every(batch => batch.votes.every(value => Number.isInteger(value) && value >= 0)), 'no negative ballots');
  }
}

assert.equal(SOLO_GENERATION_VERSION, 7);
const room = DEFAULT_ROOM_OPTIONS('COUNTING7');
assert.equal(room.generationVersion, 7);
assert.equal(canJoinRoom(room, MP_PROTOCOL_VERSION), true);
assert.equal(canJoinRoom(room, 21), false, 'older clients cannot replay a v7 night');
console.log('generation 7 counting varies each night and keeps every total');
