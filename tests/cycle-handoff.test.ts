import { applyCycleHandoff, generalSeedFor } from '../src/sim/cycle-handoff';
import { generateScenario } from '../src/sim/generate';
import type { CycleHandoff, NomineeProfile } from '../src/sim/cycle-handoff';
import type { Contest, Scenario } from '../src/sim/types';

function ok(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function equal(actual: unknown, expected: unknown, message: string) { if (!Object.is(actual, expected)) throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`); }
const setup = (seed: string, v5 = false) => ({ seed, generationVersion: v5 ? 5 as const : 4 as const, difficulty: 'normal' as const, modes: { pres: true, sen: true, hou: true }, network: 'Test', assist: 'analyst' as const });
const nominee = (party: 'D' | 'R', overrides: Partial<NomineeProfile> = {}): NomineeProfile => ({ name: party === 'D' ? 'Alex Example' : 'Riley Sample', party, homeState: '', coalition: 'broad', regionStrength: {}, urbanLean: 0, momentum: 0, delegateShare: .5, bruising: 0, ...overrides });
const handoff = (seed: string, d: Partial<NomineeProfile> = {}, r: Partial<NomineeProfile> = {}): CycleHandoff => ({ seed, nominees: { D: nominee('D', d), R: nominee('R', r) }, vps: { D: { name: 'D VP', homeState: '', effect: 0 }, R: { name: 'R VP', homeState: '', effect: 0 } } });
function nationalMargin(scenario: Scenario): number {
  let d = 0, r = 0;
  for (const contest of scenario.contests.filter(c => c.kind === 'PRES')) { d += contest.finalVotes[0] ?? 0; r += contest.finalVotes[1] ?? 0; }
  return (d - r) / Math.max(1, d + r) * 100;
}
function checkBatchSums(contest: Contest, before?: Contest) {
  const sum = Array(contest.cands.length).fill(0) as number[];
  for (const unit of contest.units) for (const batch of unit.batches) batch.votes.forEach((votes, index) => { sum[index] += votes; });
  equal(JSON.stringify(contest.finalVotes), JSON.stringify(sum), `${contest.id} final votes equal its batches`);
  for (const [unitIndex, unit] of contest.units.entries()) for (const [batchIndex, batch] of unit.batches.entries()) {
    ok(batch.votes.every(votes => Number.isInteger(votes) && votes >= 0), `${contest.id} batch votes are nonnegative integers`);
    if (before) equal(batch.votes.reduce((a, b) => a + b, 0), before.units[unitIndex].batches[batchIndex].votes.reduce((a, b) => a + b, 0), `${contest.id} batch ${batchIndex} keeps its total`);
  }
}

equal(generalSeedFor('x'), 'x::general', 'general seed suffix');
const base = generateScenario(setup('handoff-identity'));
const original = JSON.stringify(base);
const identity = applyCycleHandoff(base, handoff('identity'));
equal(JSON.stringify(base), original, 'transform leaves its input untouched');
for (const contest of base.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD')) {
  const changed = identity.contests.find(c => c.id === contest.id)!;
  equal(JSON.stringify(changed.finalVotes), JSON.stringify(contest.finalVotes), `${contest.id} zero profiles preserve truth`);
  equal(JSON.stringify(changed.units.map(u => u.batches)), JSON.stringify(contest.units.map(u => u.batches)), `${contest.id} zero profiles preserve batches`);
}
equal(JSON.stringify(identity), JSON.stringify(applyCycleHandoff(base, handoff('identity'))), 'handoff transform deterministic');

const positive = applyCycleHandoff(base, handoff('positive', { momentum: .6, regionStrength: Object.fromEntries(['NE', 'MA', 'SO', 'MW', 'PL', 'SW', 'MT', 'PC'].map(region => [region, 1])) }));
ok(nationalMargin(positive) > nationalMargin(base), 'stronger D profile moves national truth toward D');
const state = positive.contests.find(c => c.kind === 'PRES' && c.state === 'AZ')!;
const beforeState = base.contests.find(c => c.id === state.id)!;
ok((state.priorState[0] - state.priorState[1]) > (beforeState.priorState[0] - beforeState.priorState[1]), 'public prior shifts in the truth direction');
for (const contest of positive.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD')) checkBatchSums(contest, base.contests.find(c => c.id === contest.id)!);

let maxSwing = 0;
for (let index = 0; index < 100; index++) {
  const scenario = generateScenario(setup(`handoff-sweep-${index}`));
  const transformed = applyCycleHandoff(scenario, handoff(`sweep-${index}`, { momentum: .6, bruising: .8, urbanLean: .8, delegateShare: .8, regionStrength: { NE: .7, MA: .5, SO: .8, MW: .6, PL: .5, SW: .7, MT: .4, PC: .5 } }, { momentum: -.4, bruising: .2, urbanLean: -.3, delegateShare: .2, regionStrength: { NE: -.4, MA: -.5, SO: -.4, MW: -.3, PL: -.2, SW: -.4, MT: -.2, PC: -.4 } }));
  maxSwing = Math.max(maxSwing, Math.abs(nationalMargin(transformed) - nationalMargin(scenario)));
}
ok(maxSwing < 1.5, `national handoff swing stays under 1.5 points (observed ${maxSwing.toFixed(3)})`);

for (const seed of ['SHAKEUP32', 'SHAKEUP219', 'SHAKEUP70']) {
  const scenario = generateScenario(setup(seed, true));
  const transformed = applyCycleHandoff(scenario, handoff(`cycle-${seed}`, { momentum: .4, homeState: 'GA' }));
  ok(transformed.shakeup, `${seed} keeps its shake-up`);
  for (const contest of transformed.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD')) {
    ok(contest.cands.some(candidate => !['D', 'R'].includes(candidate.party)), `${seed} keeps third-party candidates in ${contest.id}`);
    checkBatchSums(contest);
  }
}
console.log(`cycle-handoff: identity, immutability, determinism, public/truth alignment, ${maxSwing.toFixed(3)}-point sweep bound, and shake-up/third-party scenarios passed`);
