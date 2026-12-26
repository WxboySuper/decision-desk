import assert from 'node:assert/strict';
import { voteTypeSummary } from '../src/ui/VoteFlow';
import type { Contest } from '../src/sim/types';
const c = { cands: [{}, {}], units: [{ repT: [[4, 6], [0, 0], [2, 1]], expected: 100, expShare: [.4, .5, .1] }, { repT: [[0, 0], [0, 0], [0, 0]], expected: 0, expShare: [.3, .6, .1] }] } as unknown as Contest;
const rows = voteTypeSummary(c);
assert.deepEqual(rows.map(row => row.total), [10, 0, 3]);
assert.deepEqual(rows.map(row => row.expectedShare), [.4, .5, .1]);
