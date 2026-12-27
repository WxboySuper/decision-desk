import assert from 'node:assert/strict';
import type { Contest, Unit } from '../src/sim/types';
import { countyCard } from '../src/ui/county-card';

const contest = { state: 'OH', cands: [{ name: 'Dana Blue', party: 'D' }, { name: 'Rex Red', party: 'R' }] } as unknown as Contest;
const unit = { name: 'Franklin', rep: [600, 400], total: 1000, expected: 4000, done: 1, batches: [{}, {}], prior: [.65, .35], history: [20, 31, 30], votes: [9999, 1] } as unknown as Unit;

const partial = countyCard(contest, unit);
assert.equal(partial.title, 'Franklin, OH');
assert.equal(partial.pctIn, .25);
assert.equal(partial.remaining, 3000);
assert.deepEqual(partial.rows.map(r => [r.name, r.votes, r.share, r.priorShare]), [['Dana Blue', 600, .6, .65], ['Rex Red', 400, .4, .35]]);
assert.deepEqual(partial.past.map(p => p.year), [2024, 2020, 2016]);
// The 2024 row and the 2024 shares must be the same baseline (the one swing uses), not stored history.
assert.equal(partial.past[0].margin, 'D+30.0');
assert.ok(!JSON.stringify(partial).includes('9999'), 'unreported votes never reach the card');

const done = countyCard(contest, { ...unit, done: 2 } as Unit);
assert.equal(done.complete, true);
assert.equal(done.remaining, 0);

const empty = countyCard(contest, { ...unit, rep: [0, 0], total: 0, done: 0 } as Unit);
assert.equal(empty.margin, null);
assert.equal(empty.swing, null);

const primary = countyCard({ ...contest, primary: {} } as unknown as Contest, unit);
assert.deepEqual(primary.past, []);
assert.equal(primary.swing, null);
console.log('county card checks passed');
