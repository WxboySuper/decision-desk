import { generateScenario } from '../src/sim/generate';
import rawGeometry from '../public/broadcast/house-districts-119.json';

const assert = Object.assign((condition: unknown, message = 'Assertion failed') => { if (!condition) throw new Error(message); }, {
  equal(actual: unknown, expected: unknown, message = 'Values must match') { if (!Object.is(actual, expected)) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); },
});

interface District { id: string; number: number; d: string; bbox: number[]; anchor: number[] }
const geometry = rawGeometry as {
  congress: number; sourceYear: number; states: Record<string, District[]>;
};
assert.equal(geometry.congress, 119, 'Map must identify the fixed congressional reference plan.');
assert.equal(Object.keys(geometry.states).length, 50);
const districts = Object.values(geometry.states).flat();
assert.equal(districts.length, 435, 'Every voting House seat must have geography.');
const ids = new Set(districts.map(district => district.id));
assert.equal(ids.size, districts.length, 'Geographic districts must be unique.');
const scenario = generateScenario({ seed: 'district-map-coverage', network: 'Map test', modes: { pres: false, sen: false, hou: true }, assist: 'rookie' });
assert.equal(scenario.contests.length, 435);
for (const contest of scenario.contests) assert(ids.has(contest.label), `${contest.id} has no map polygon.`);
for (const state of ['AK', 'DE', 'ND', 'SD', 'VT', 'WY']) {
  assert.equal(geometry.states[state].length, 1);
  assert.equal(geometry.states[state][0].id, `${state}-01`, 'Census at-large 00 must select simulator district 01.');
}
for (const district of districts) {
  assert.equal(district.bbox.length, 4);
  assert.equal(district.anchor.length, 2);
  assert([...district.bbox, ...district.anchor].every(Number.isFinite), `${district.id} has invalid coordinates.`);
  const [x0, y0, x1, y1] = district.bbox;
  assert(x1 > x0 && y1 > y0, `${district.id} must have a nonempty extent.`);
  assert(district.anchor[0] >= x0 && district.anchor[0] <= x1 && district.anchor[1] >= y0 && district.anchor[1] <= y1, `${district.id} label lies outside its extent.`);
  assert(district.d.startsWith('M') && district.d.endsWith('Z') && !/NaN|Infinity/.test(district.d), `${district.id} has invalid polygon paths.`);
}
console.log('House map: all 435 simulator races match geographic districts; at-large seats and geometry bounds verified.');
