import assert from 'node:assert/strict';
import { baselineNote, voteTypeSummary } from '../src/ui/VoteFlow';
import type { Contest } from '../src/sim/types';
const c = { cands: [{}, {}], units: [{ repT: [[4, 6], [0, 0], [2, 1]], expected: 100, expShare: [.4, .5, .1] }, { repT: [[0, 0], [0, 0], [0, 0]], expected: 0, expShare: [.3, .6, .1] }] } as unknown as Contest;
const rows = voteTypeSummary(c);
assert.deepEqual(rows.map(row => row.total), [10, 0, 3]);
assert.deepEqual(rows.map(row => row.expectedShare), [.4, .5, .1]);
const race = { cands: [{ last: 'Able' }, { last: 'Baker' }], priorState: [.55, .45], votes: [40, 60], total: 100 } as unknown as Contest;
assert.match(baselineNote(race)!, /Baker is doing 30\.0 points better against Able/);
assert.equal(baselineNote({ ...race, total: 0 } as Contest), null);
assert.equal(baselineNote({ ...race, primary: {} } as Contest), null);
// Older saves can carry an early plus late share above 100%.
const over = voteTypeSummary({ cands: [{}, {}], units: [{ repT: [[0, 0], [0, 0], [0, 0]], expected: 100, expShare: [.85, -.15, .3] }] } as unknown as Contest);
assert.deepEqual(over.map(row => row.expectedShare!.toFixed(2)), ['0.74', '0.00', '0.26']);
