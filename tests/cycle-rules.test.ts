import assert from 'node:assert/strict';
import counties from '../src/sim/counties.json';
import { generateCycleCalendar } from '../src/sim/cycle-calendar';
import { allocateDelegates, districtWeights, generateDelegateRules, type DelegateRule } from '../src/sim/cycle-rules';
import { STATES } from '../src/sim/data';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const countyRows = counties as unknown as Record<string, [string, string, number, number, number, string?][]>;
const seed = 'cycle-rules-test';
const calendar = generateCycleCalendar(seed);
const voteRows = [[60, 30, 10], [20, 50, 30], [40, 20, 40]];

for (const party of ['D', 'R'] as const) {
  const { rules, pools } = generateDelegateRules(seed, calendar, party);
  assert.equal(rules.length, calendar.slots.length);
  assert.equal(sum(rules.map(rule => rule.statewide + rule.districts.reduce((n, d) => n + d.delegates, 0) + rule.bonus + rule.unpledged)), pools.total);
  if (party === 'D') {
    assert.ok(pools.pledged >= 3900 && pools.pledged <= 4100);
    assert.ok(pools.unpledged >= Math.floor(pools.pledged * .14) - 1 && pools.unpledged <= Math.ceil(pools.pledged * .16) + 1);
    assert.equal(pools.total, pools.pledged + pools.unpledged);
    assert.equal(pools.needed, Math.floor(pools.pledged / 2) + 1);
    assert.ok(rules.every(rule => rule.allocation === 'proportional' && rule.threshold === .15));
  } else {
    assert.ok(pools.total >= 2300 && pools.total <= 2500);
    assert.equal(pools.needed, Math.floor(pools.total / 2) + 1);
  }
  for (const rule of rules) {
    const rows = countyRows[rule.state]?.length ?? voteRows.length;
    const result = allocateDelegates(rule, Array.from({ length: rows }, () => [60, 30, 10]));
    assert.equal(sum(result.statewide), rule.statewide + rule.bonus);
    assert.equal(result.districts.length, rule.districts.length);
    result.districts.forEach((row, index) => assert.equal(sum(row), rule.districts[index].delegates));
    const expected = rule.statewide + rule.bonus + rule.districts.reduce((n, d) => n + d.delegates, 0) + (party === 'R' ? rule.unpledged : 0);
    assert.equal(sum(result.total), expected);
  }
  const repeat = generateDelegateRules(seed, calendar, party);
  assert.deepEqual(repeat, { rules, pools });
}

for (const state of STATES.map(entry => entry.abbr)) {
  const rows = countyRows[state] ?? [];
  const mapping = districtWeights(state);
  for (let index = 0; index < rows.length; index++) {
    const share = mapping.reduce((n, district) => n + district.weights[index], 0);
    assert.ok(Math.abs(share - 1) < 1e-12, `${state} county row ${index} has weight ${share}`);
  }
}

function rule(overrides: Partial<DelegateRule> = {}): DelegateRule {
  return {
    state: 'AA', party: 'D', date: '2028-03-01', format: 'primary', statewide: 10,
    districts: [], unpledged: 4, allocation: 'proportional', threshold: .15,
    districtAllocation: 'proportional', bonus: 0, ...overrides,
  };
}

const proportional = allocateDelegates(rule(), [[60, 30, 10]]);
assert.deepEqual(proportional.statewide, [7, 3, 0]); // D automatic delegates are not allocated by votes.
assert.deepEqual(proportional.total, [7, 3, 0]);
assert.deepEqual(allocateDelegates(rule({ threshold: .4 }), [[60, 30, 10]]).statewide, [10, 0, 0]);
assert.deepEqual(allocateDelegates(rule({ threshold: .8 }), [[60, 30, 10]]).statewide, [6, 3, 1]); // no one clears, so votes still allocate all seats

const majorityRule = rule({ allocation: 'winner-take-all-if-majority' });
assert.deepEqual(allocateDelegates(majorityRule, [[51, 49]]).statewide, [10, 0]);
assert.deepEqual(allocateDelegates(majorityRule, [[50, 50]]).statewide, [5, 5]);
assert.deepEqual(allocateDelegates(rule({ allocation: 'winner-take-all' }), [[50, 50]]).statewide, [10, 0]);
assert.deepEqual(allocateDelegates(rule({ allocation: 'hybrid' }), [[51, 49]]).statewide, [10, 0]);
assert.deepEqual(allocateDelegates(rule({ statewide: 0, bonus: 2 }), [[51, 49]]).statewide, [2, 0]);
const republican = allocateDelegates(rule({ party: 'R', allocation: 'proportional', statewide: 0, unpledged: 3 }), [[51, 49]]);
assert.equal(sum(republican.total), 3);
assert.deepEqual(republican.total, [3, 0]);
assert.equal(sum(allocateDelegates(rule({ statewide: 10 }), [[0, 0]]).total), 0);

const weighted = allocateDelegates(rule({ statewide: 0, districts: [{ district: 'AA-01', delegates: 5 }, { district: 'AA-02', delegates: 5 }], districtAllocation: 'winner-take-all' }), [[100, 0], [0, 100]], [
  { district: 'AA-01', weights: [1, 0] }, { district: 'AA-02', weights: [0, 1] },
]);
assert.deepEqual(weighted.districts, [[5, 0], [0, 5]]);
assert.deepEqual(weighted.total, [5, 5]);

const variability = Array.from({ length: 100 }, (_, index) => {
  const generatedCalendar = generateCycleCalendar(`variation-${index}`);
  const rules = generateDelegateRules(`variation-${index}`, generatedCalendar, 'R').rules;
  return {
    wtaStart: rules.filter(item => item.allocation === 'winner-take-all').map(item => item.date).sort()[0],
    hybrids: rules.filter(item => item.allocation === 'hybrid').length,
    dPool: generateDelegateRules(`variation-${index}`, generatedCalendar, 'D').pools.pledged,
  };
});
assert.ok(new Set(variability.map(item => item.wtaStart)).size > 1);
assert.ok(new Set(variability.map(item => item.hybrids)).size > 1);
assert.ok(new Set(variability.map(item => item.dPool)).size > 1);

console.log('cycle-rules tests passed');
