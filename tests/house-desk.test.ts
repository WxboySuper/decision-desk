import assert from 'node:assert/strict';
import { deskPersonality, deskTier, HouseDesk } from '../src/sim/house-desk';
import type { DeskObservation } from '../src/sim/observer-types';

const observation = (overrides: Partial<DeskObservation> = {}): DeskObservation => ({
  t: 100, contestId: 'race-1', leader: 0, confidence: 0.95, pctIn: 0.5, tier: 'PRES', ...overrides,
});

assert.deepEqual(deskPersonality(42), deskPersonality(42));
const normalMean = Array.from({ length: 200 }, (_, seed) => deskPersonality(seed).boldness).reduce((a, b) => a + b) / 200;
const recklessMean = Array.from({ length: 200 }, (_, seed) => deskPersonality(seed, { reckless: true }).boldness).reduce((a, b) => a + b) / 200;
assert.ok(recklessMean < normalMean, `reckless threshold ${recklessMean} should be lower than ${normalMean}`);

const personality = { boldness: 0.85, delay: 100, caution: 0.1, reckless: false } as const;
const flipDesk = new HouseDesk(personality, () => 0.5);
assert.deepEqual(flipDesk.observe(observation({ leader: 1, confidence: 0.9 }), { cand: 0, calledAt: 100 }), { type: 'retract' });
const cautiousDesk = new HouseDesk(personality, () => 0.5);
assert.deepEqual(cautiousDesk.observe(observation({ confidence: 0.849 })), { type: 'hold' });
assert.deepEqual(cautiousDesk.observe(observation({ pctIn: 0.049 })), { type: 'hold' });

for (const randomValue of [0, 0.25, 0.5, 0.75, 1]) {
  const jitterDesk = new HouseDesk(personality, () => randomValue);
  const action = jitterDesk.observe(observation({ t: 50 }));
  assert.equal(action.type, 'call');
  if (action.type === 'call') {
    assert.ok(action.at >= 50 + (100 * 0.5) / 60);
    assert.ok(action.at <= 50 + (100 * 1.5) / 60);
  }
}
assert.equal(deskTier('PRES_CD'), 'PRES');
assert.equal(deskTier('HOU'), 'HOU');
console.log('house desk tests passed');
