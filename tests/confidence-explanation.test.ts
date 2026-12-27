import assert from 'node:assert/strict';
import { confidenceExplanation } from '../src/ui/confidence-explanation';
import type { Contest } from '../src/sim/types';

const base = {
  total: 0, polls: [], exit: null, pctIn: 0, model: { remaining: 1200 },
} as unknown as Contest;

assert.match(confidenceExplanation(base), /No votes or polls are available/);
assert.match(confidenceExplanation({ ...base, polls: [{}] as Contest['polls'] }), /available polls and the exit poll/);
assert.match(confidenceExplanation({ ...base, total: 800, pctIn: 40, polls: [] }), /40% of expected votes reported and about 1,200 votes outstanding/);
assert.match(confidenceExplanation({ ...base, total: 800, pctIn: 40, polls: [] }), /uncertainty/);

// #23: the range behind the number, in points, naming who it favors at each end.
const cands = [{ last: 'Smith' }, { last: 'Jones' }] as Contest['cands'];
const model = (sd: number) => ({ remaining: 1200, projMargin: 500, projTotal: 10000, sd, a: 0, b: 1, winner: 0 }) as Contest['model'];
assert.match(confidenceExplanation({ ...base, cands, model: model(100) }), /Likely finish: Smith ahead by 3\.0 to 7\.0 points\./);
assert.match(confidenceExplanation({ ...base, cands, model: model(500) }), /Likely finish: anywhere from Jones by 4\.8 to Smith by 14\.8 points\./);
assert.doesNotMatch(confidenceExplanation({ ...base, cands }), /Likely finish/);
// A range wider than 25 points either way says nothing useful (and could pass 100), and a finished count has none.
assert.match(confidenceExplanation({ ...base, cands, model: model(2000) }), /Too early to give a useful finishing range\./);
assert.doesNotMatch(confidenceExplanation({ ...base, cands, model: { ...model(10)!, remaining: 0 } }), /Likely finish/);
