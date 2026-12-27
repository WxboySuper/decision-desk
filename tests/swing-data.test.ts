import assert from 'node:assert/strict';
import { countySwing, stateSwing } from '../src/ui/swing-data';
import type { Contest } from '../src/sim/types';

const unit = (name: string, rep: number[], expected: number, history: number[] | undefined) =>
  ({ name, rep, total: rep[0] + rep[1], expected, history });
const race = { kind: 'PRES', state: 'ZZ', stateName: 'Zed', pctIn: .5, cands: [{ party: 'D' }, { party: 'R' }], units: [
  unit('Mirror', [0, 0], 100, [0, 0, 0]),
  unit('Blue', [60, 40], 200, [30, 30, 10]),
  unit('Red', [30, 70], 100, [-60, -60, -20]),
  unit('New', [500, 0], 500, undefined),
] } as unknown as Contest;

const county = countySwing(race);
// Like for like: only places with votes and history, weighted by their counted votes.
assert.equal(county.total!.now, -10);
assert.equal(county.total!.was, -5);
assert.equal(county.total!.swing, -5);
const mirror = county.rows.find(row => row.name === 'Mirror')!;
assert.ok(mirror.bellwether && mirror.now === null && mirror.swing === null, 'an uncounted bellwether shows no result');
assert.equal(county.rows.find(row => row.name === 'Blue')!.swing, 10);
assert.equal(countySwing({ ...race, cands: [{ party: 'D' }, { party: 'I' }] } as unknown as Contest).rows.length, 0);
assert.equal(countySwing({ ...race, kind: 'HOU' } as Contest).rows.length, 0, 'county history does not fit a district');

const states = stateSwing([race, { ...race, kind: 'SEN' }, { ...race, units: [unit('Empty', [0, 0], 10, [0, 0, 0])] }] as Contest[]);
assert.deepEqual(states.rows.map(row => [row.name, row.swing]), [['Zed', -5]]);
console.log('swing data: ok');
