import assert from 'node:assert/strict';
import { pollsVsResults } from '../src/ui/polls-board';
import type { Contest } from '../src/sim/types';

const poll = { pollster: 'P', daysOut: 1, n: 500, pop: 'LV', shares: [.52, .48], undecided: 0 };
const race = { title: 'Zed', closeT: 100, pctIn: .25, cands: [{ last: 'Able', party: 'D' }, { last: 'Baker', party: 'R' }], polls: [poll], exit: { shares: [.45, .55], n: 900 }, votes: [40, 60], total: 100 } as unknown as Contest;

const data = pollsVsResults(race, 100);
assert.deepEqual(data.names.map(n => n.name), ['Able', 'Baker']);
assert.deepEqual(data.rows.map(row => row.margin === null ? null : Math.round(row.margin)), [4, -10, -20]);
const early = pollsVsResults({ ...race, total: 0, votes: [0, 0], polls: [] } as Contest, 99);
assert.ok(early.rows.every(row => row.shares === null && row.margin === null), 'no polls, no exit poll before close, nothing counted');
assert.deepEqual(early.rows.map(row => row.note), ['No polls of this race', 'Arrives at poll close', 'No votes counted yet']);
assert.equal(pollsVsResults(undefined, 0).rows.length, 0);
console.log('polls board: ok');
