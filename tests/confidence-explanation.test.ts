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
