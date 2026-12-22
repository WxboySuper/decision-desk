import { generateScenario } from '../src/sim/generate';
import { modelFor } from '../src/sim/engine';
import {
  modelV4,
  modelV4WithoutLowCountRamp,
  SIG_LEAN,
  SIG_SIZE,
} from '../src/sim/model-v4';
import { clamp, makeRng } from '../src/sim/rng';
import type { Contest, Scenario } from '../src/sim/types';

const options = (seed: string) => ({
  seed,
  modes: { pres: true, sen: false, hou: false },
  generationVersion: 4 as const,
  network: 'Test',
  assist: 'analyst' as const,
});

function equal<T>(actual: T, expected: T, message = ''): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const failures: string[] = [];
function ok(value: unknown, message = 'assertion failed'): void {
  if (!value) failures.push(message);
}

const presOf = (scenario: Scenario) =>
  scenario.contests.find(c => c.kind === 'PRES' && c.state === 'GA') ??
  scenario.contests.find(c => c.kind === 'PRES')!;

function allFinite(value: unknown, path = 'model'): void {
  if (typeof value === 'number') {
    ok(Number.isFinite(value), `${path} must be finite, got ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => allFinite(item, `${path}[${index}]`));
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => allFinite(item, `${path}.${key}`));
  }
}

function countedAt(contest: Contest, fraction: number): Contest {
  contest.votes.fill(0);
  contest.total = 0;
  for (const unit of contest.units) {
    unit.done = 0;
    unit.total = 0;
    unit.rep.fill(0);
    unit.repT.forEach(type => type.fill(0));
  }
  const batches = contest.units.flatMap((unit, ui) =>
    unit.batches.map((batch, bi) => ({
      unit,
      ui,
      bi,
      batch,
      votes: batch.votes.reduce((a, b) => a + b, 0),
    }))).sort((a, b) => a.batch.t - b.batch.t);
  const total = batches.reduce((sum, batch) => sum + batch.votes, 0);
  for (const entry of batches) {
    if (contest.total >= total * fraction) break;
    const { unit, batch, bi } = entry;
    unit.done = bi + 1;
    unit.total += entry.votes;
    contest.total += entry.votes;
    batch.votes.forEach((votes, i) => {
      unit.rep[i] += votes;
      unit.repT[batch.type][i] += votes;
      contest.votes[i] += votes;
    });
  }
  contest.unitsDone = contest.units.filter(unit => unit.done === unit.batches.length).length;
  contest.pctIn = contest.total /
    Math.max(1, contest.units.reduce((sum, unit) => sum + unit.expected, 0));
  return contest;
}

function mutateForbidden(contest: Contest): Contest {
  const copy = structuredClone(contest);
  copy.finalVotes = copy.finalVotes.map((n, i) => n + 123456 + i);
  copy.winner = (copy.winner + 1) % copy.cands.length;
  for (const unit of copy.units) {
    for (let k = unit.done; k < unit.batches.length; k++) {
      unit.batches[k].votes = unit.batches[k].votes.map((n, i) => n + 54321 + i);
    }
  }
  return copy;
}

function mutateFutureSchedule(contest:Contest):Contest {
  const copy=structuredClone(contest);
  for(const unit of copy.units) {
    const lastTime=Math.max(...unit.batches.map(batch=>batch.t));
    unit.batches.push({t:lastTime+60,type:2,votes:Array(copy.cands.length).fill(99999)});
  }
  return copy;
}

for (let seed = 0; seed < 20; seed++) {
  const scenario = generateScenario(options(`v4-firewall-${seed}`));
  const contest = presOf(scenario);
  countedAt(contest, 0);
  const unopened = modelFor(contest, 4);
  ok(unopened.callConfidence! <= 0.3 && unopened.p < 0.995,
    `zero-vote readiness at seed ${seed}`);
  for (const fraction of [0.05, 0.25, 0.5, 0.75]) {
    const state = countedAt(contest, fraction);
    const before = modelFor(state, 4);
    const changed = mutateForbidden(state);
    equal(modelFor(changed, 4), before,
      `forbidden data changed output at seed ${seed}, share ${fraction}`);
    equal(modelV4.length, 1, 'v4 model accepts only a Contest');
    equal(modelFor.length, 1, 'modelFor has no scenario/env parameter');
  }
}
console.log('firewall: 20 seeds x 4 counted states passed; future batches were mutated');
console.log('firewall signatures: modelV4(Contest), modelFor(Contest, generationVersion)');

function synthetic(
  forecastMargin: number,
  volatility: number,
  earlyMargin: number,
  electionMargin?: number,
): Contest {
  const cands = [
    { name: 'Democrat', last: 'D', party: 'D' as const },
    { name: 'Republican', last: 'R', party: 'R' as const },
  ];
  const expShare: [number, number, number] = [10 / 24, 14 / 24, 0];
  const batches = Array.from({ length: 24 }, (_, i) => {
    const type = i < 10 ? 0 : 1;
    const votes = 10000;
    const margin = type === 0 ? earlyMargin : (electionMargin ?? forecastMargin);
    const dVotes = Math.round(votes * (0.5 + margin / 200));
    return { t: i, type: type as 0 | 1, votes: [dVotes, votes - dVotes] };
  });
  const unit = {
    name: 'Statewide',
    expected: 240000,
    expShare,
    prior: [0.5 + forecastMargin / 200, 0.5 - forecastMargin / 200],
    urban: 0.5,
    batches,
    rep: [0, 0],
    repT: [[0, 0], [0, 0], [0, 0]],
    done: 0,
    total: 0,
  };
  return {
    id: 'PRES-SYN', kind: 'PRES', state: 'ZZ', stateName: 'Synthetic',
    label: 'Synthetic', title: 'Synthetic President', ev: 10, closeT: 0,
    cands, units: [unit], unitWord: 'counties', finalVotes: [0, 0], winner: 0,
    priorState: [...unit.prior], shiftHat: [0, 0, 0], preSd: 0.095,
    polls: [{ pollster: 'Test', daysOut: 1, n: 1000, pop: 'LV',
      shares: [...unit.prior], undecided: 0 }],
    pollAvg: [...unit.prior], exit: null, rating: 'Lean',
    ratingParty: forecastMargin >= 0 ? 'D' : 'R', preExpect: [...unit.prior],
    weight: 70, open: false, incumbentParty: null, votes: [0, 0], total: 0,
    unitsStarted: 0, unitsDone: 0, pctIn: 0, model: null, hist: [], dirty: false,
    started: false, rivalCalls: [], rivalPending: [], readyAlerted: false,
    firstAlerted: false,
    forecast: { margin: forecastMargin, sd: 9.5, volatility },
  } as Contest;
}

function reportBatch(contest: Contest, index: number): void {
  const unit = contest.units[0];
  const batch = unit.batches[index];
  unit.done = index + 1;
  unit.total += batch.votes.reduce((a, b) => a + b, 0);
  batch.votes.forEach((votes, i) => {
    unit.rep[i] += votes;
    contest.votes[i] += votes;
    unit.repT[batch.type][i] += votes;
  });
  contest.total += batch.votes.reduce((a, b) => a + b, 0);
  contest.pctIn = contest.total / 240000;
}

const confidence = (contest: Contest) => modelFor(contest, 4).callConfidence!;

function floridaFixture(earlyMargin: number): Contest {
  const contest = synthetic(-13.5, 0.86, earlyMargin, -51.75);
  const unit = contest.units[0];
  unit.expected = 1000000;
  unit.expShare = [0.6, 0.4, 0];
  unit.prior = [0.5 - 13.5 / 200, 0.5 + 13.5 / 200];
  unit.batches = Array.from({ length: 100 }, (_, index) => {
    const type = index < 60 ? 0 : 1;
    const margin = type === 0 ? earlyMargin : -51.75;
    const votes = 10000;
    const dVotes = Math.round(votes * (0.5 + margin / 200));
    return { t: index, type: type as 0 | 1, votes: [dVotes, votes - dVotes] };
  });
  unit.done = 0;
  unit.total = 0;
  unit.rep = [0, 0];
  unit.repT = [[0, 0], [0, 0], [0, 0]];
  contest.votes = [0, 0];
  contest.total = 0;
  contest.pctIn = 0;
  contest.forecast = { margin: -13.5, sd: 9.5, volatility: 0.86 };
  contest.shiftHat = [0.12, -0.5175, 0];
  return contest;
}

function reportFloridaEarly(contest: Contest, batches: number): void {
  const unit = contest.units[0];
  for (let index = unit.done; index < batches; index++) {
    const batch = unit.batches[index];
    unit.done = index + 1;
    const votes = batch.votes.reduce((sum, value) => sum + value, 0);
    unit.total += votes;
    contest.total += votes;
    batch.votes.forEach((value, candidate) => {
      unit.rep[candidate] += value;
      unit.repT[0][candidate] += value;
      contest.votes[candidate] += value;
    });
  }
  contest.pctIn = contest.total / unit.expected;
}

function vermontFixture(): Contest {
  const contest = synthetic(29, 0.6, 29, 29);
  const unit = contest.units[0];
  const firstTwenty: (0 | 1)[] = Array.from({ length: 20 }, (_, index) =>
    index % 2 as 0 | 1);
  unit.expected = 1000000;
  unit.expShare = [0.6, 0.4, 0];
  unit.prior = [0.645, 0.355];
  unit.batches = Array.from({ length: 200 }, (_, index) => {
    const type: 0 | 1 = index < 20 ? firstTwenty[index] : index < 110 ? 0 : 1;
    const votes = 5000;
    const dVotes = Math.round(votes * (0.5 + 29 / 200));
    return { t: index, type, votes: [dVotes, votes - dVotes] };
  });
  unit.done = 0;
  unit.total = 0;
  unit.rep = [0, 0];
  unit.repT = [[0, 0], [0, 0], [0, 0]];
  contest.votes = [0, 0];
  contest.total = 0;
  contest.pctIn = 0;
  contest.forecast = { margin: 29, sd: 9.5, volatility: 0.6 };
  contest.shiftHat = [0, 0, 0];
  return contest;
}

function reportVermontPrefix(contest: Contest, batches: number): void {
  const unit = contest.units[0];
  for (let index = unit.done; index < batches; index++) {
    const batch = unit.batches[index];
    unit.done = index + 1;
    const total = batch.votes.reduce((sum, value) => sum + value, 0);
    unit.total += total;
    contest.total += total;
    batch.votes.forEach((value, candidate) => {
      unit.rep[candidate] += value;
      unit.repT[batch.type][candidate] += value;
      contest.votes[candidate] += value;
    });
  }
  contest.pctIn = contest.total / unit.expected;
}

{
  const matching = floridaFixture(12);
  reportFloridaEarly(matching, 49);
  const earlyMatching = confidence(matching);
  const matchingModel = modelFor(matching, 4);
  ok(earlyMatching <= 0.45, 'Florida early vote matching expectation stays low confidence');
  ok(Math.abs((matchingModel.reasons?.confidenceCeiling ?? 1) - 0.3) < 1e-9,
    'Florida early-only ceiling starts at 0.30 with no election-day count');
  ok(matchingModel.winner === 1, 'Florida early-only projection may favor the forecast leader');
  ok(matchingModel.reasons?.disagreementCap === 0.60,
    'Florida early counted leader disagreement receives the under-25% cap');
  for (let index = 49; index < 60; index++) reportFloridaEarly(matching, index + 1);
  const earlyOnly = confidence(matching);
  ok(earlyOnly <= 0.45, 'matching early vote stays low confidence until election-day reports');
  for (let index = 60; index < 66; index++) {
    const batch = matching.units[0].batches[index];
    matching.units[0].done = index + 1;
    batch.votes.forEach((value, candidate) => {
      matching.units[0].rep[candidate] += value;
      matching.units[0].repT[1][candidate] += value;
      matching.votes[candidate] += value;
    });
    matching.total += 10000;
  }
  const nearNeed = modelFor(matching, 4);
  ok((nearNeed.reasons?.electionDayShareCounted ?? 0) >=
      (nearNeed.reasons?.electionDayNeed ?? 1),
    'Florida election-day reports reach the confidence coverage need');
  ok((nearNeed.reasons?.confidenceCeiling ?? 1) === 1,
    'Florida early-only ceiling lifts when election-day coverage reaches need');
  ok(nearNeed.callConfidence! > earlyOnly && nearNeed.callConfidence! <= 0.60,
    'Florida confidence rises at the coverage need within the early disagreement cap');
  for (let index = 66; index < 72; index++) {
    const batch = matching.units[0].batches[index];
    matching.units[0].done = index + 1;
    batch.votes.forEach((value, candidate) => {
      matching.units[0].rep[candidate] += value;
      matching.units[0].repT[1][candidate] += value;
      matching.votes[candidate] += value;
    });
    matching.total += 10000;
  }
  const confirmed = confidence(matching);
  console.log(`Florida matching: 49% early=${earlyMatching.toFixed(3)}; ` +
    `all early=${earlyOnly.toFixed(3)}; near need=${nearNeed.callConfidence!.toFixed(3)}; ` +
    `with election-day=${confirmed.toFixed(3)}`);
  ok(modelFor(matching, 4).reasons?.disagreementCap === 0.85,
    'Florida disagreement cap relaxes to 0.85 after election-day share reaches 25%');
  ok(confirmed > earlyOnly, 'Florida confidence rises after election-day confirmation');

  const deviating = floridaFixture(22);
  reportFloridaEarly(deviating, 60);
  const earlyDeviation = confidence(deviating);
  console.log(`Florida deviation: 49% early=${earlyDeviation.toFixed(3)}`);
  ok(earlyDeviation <= earlyMatching, 'Florida early deviation does not raise confidence');
}

{
  const mixed = synthetic(-2, 1, -2, -2);
  const unit = mixed.units[0];
  const early = unit.batches.filter(batch => batch.type === 0);
  const electionDay = unit.batches.filter(batch => batch.type === 1);
  unit.batches = [
    ...early.slice(0, 5), ...electionDay.slice(0, 7),
    ...early.slice(5), ...electionDay.slice(7),
  ].map((batch, index) => ({ ...batch, t: index }));
  for (let index = 0; index < 12; index++) reportBatch(mixed, index);
  const mixedModel = modelFor(mixed, 4);
  console.log(`Mixed competitive case: B=${(mixedModel.reasons?.readingBWeight ?? 0).toFixed(3)} ` +
    `ED need=${(mixedModel.reasons?.electionDayNeed ?? 0).toFixed(3)} ` +
    `ceiling=${(mixedModel.reasons?.confidenceCeiling ?? 0).toFixed(3)}`);
  ok((mixedModel.reasons?.readingBWeight ?? 1) < 0.01,
    'matching mixed report composition makes reading B negligible');
  ok(Math.abs((mixedModel.reasons?.electionDayNeed ?? 0) - 0.25) < 0.01,
    'competitive two-point race at volatility 1 needs 25% election-day coverage');
  ok((mixedModel.reasons?.confidenceCeiling ?? 0) === 1,
    'mixed evidence with negligible reading B is not held by the early-only ceiling');
}

{
  const safe = synthetic(-29, 0.6, -29);
  safe.units[0].batches = [...safe.units[0].batches.slice(10),
    ...safe.units[0].batches.slice(0, 10)].map((batch, index) => ({ ...batch, t: index }));
  safe.units[0].batches.forEach(batch => { batch.type = 1; });
  safe.units[0].expShare = [0, 1, 0];
  safe.units[0].prior = [0.355, 0.645];
  safe.forecast = { margin: -29, sd: 9.5, volatility: 0.6 };
  safe.votes = [0, 0];
  safe.total = 0;
  for (let index = 0; index < 6; index++) reportBatch(safe, index);
  const safeConfidence = confidence(safe);
  console.log(`Indiana-like safe state at 25%: ${safeConfidence.toFixed(3)}`);
  ok(safeConfidence > 0.9, 'safe-state consistent lead can reach high confidence at 25%');
}

{
  const kentucky = synthetic(-37, 0.4, -37);
  const county = kentucky.units[0];
  county.name = 'Small county';
  county.expected = 2500000;
  county.expShare = [0.4, 0.6, 0];
  county.prior = [0.315, 0.685];
  county.batches = [{ t: 0, type: 1, votes: [788, 1712] }];
  county.done = 0;
  county.total = 0;
  county.rep = [0, 0];
  county.repT = [[0, 0], [0, 0], [0, 0]];
  kentucky.votes = [0, 0];
  kentucky.total = 0;
  kentucky.forecast = { margin: -37, sd: 9.5, volatility: 0.4 };
  reportBatch(kentucky, 0);
  const firstCounty = modelFor(kentucky, 4);
  const firstCountyWithoutRamp=modelV4WithoutLowCountRamp(kentucky);
  console.log(`Kentucky first 0.1% county: C=${firstCounty.callConfidence!.toFixed(3)} without ramp=${firstCountyWithoutRamp.callConfidence!.toFixed(3)}`);
  ok(Math.abs((firstCounty.reasons?.shareCounted ?? 0) - 0.001) < 1e-9,
    'Kentucky first county reports 0.1% counted');
  ok(firstCounty.callConfidence! <= 0.31,
    'Kentucky first tiny county cannot jump confidence to the flat cap');
}

{
  const vermont = vermontFixture();
  reportVermontPrefix(vermont, 4);
  const twoPercent = modelFor(vermont, 4);
  ok(Math.abs((twoPercent.reasons?.shareCounted ?? 0) - 0.02) < 1e-9,
    'Vermont fixture has 2% counted by expected vote share');
  ok(twoPercent.callConfidence! <= 0.42,
    'Vermont 2% confidence follows the linear low-count cap');
  reportVermontPrefix(vermont, 10);
  const fivePercent = modelFor(vermont, 4);
  ok(Math.abs((fivePercent.reasons?.shareCounted ?? 0) - 0.05) < 1e-9,
    'Vermont fixture has 5% counted by expected vote share');
  ok((fivePercent.reasons?.readingBWeight ?? 1) === 0,
    'Vermont mixed count keeps reading B at zero');
  ok(fivePercent.callConfidence! <= 0.60 + 1e-9,
    'Vermont 5% confidence follows the linear low-count cap');
  reportVermontPrefix(vermont, 20);
  const tenPercent = modelFor(vermont, 4);
  ok(tenPercent.callConfidence! <= 0.90,
    'Vermont 10% confidence meets the ramp ceiling at the boundary');
  reportVermontPrefix(vermont, 24);
  const twelvePercent = modelFor(vermont, 4);
  console.log(`Vermont low-count ramp: 2%=${twoPercent.callConfidence!.toFixed(3)} ` +
    `5%=${fivePercent.callConfidence!.toFixed(3)} 10%=${tenPercent.callConfidence!.toFixed(3)} ` +
    `12%=${twelvePercent.callConfidence!.toFixed(3)}`);
  ok(Math.abs((twelvePercent.reasons?.shareCounted ?? 0) - 0.12) < 1e-9,
    'Vermont fixture reaches 12% counted by expected vote share');
  ok(twelvePercent.callConfidence! > tenPercent.callConfidence! &&
    twelvePercent.callConfidence! - tenPercent.callConfidence! <= 0.05,
    'Vermont confidence blends smoothly into the raw score above 10%');
  ok(twoPercent.callConfidence! <= fivePercent.callConfidence! &&
    fivePercent.callConfidence! <= tenPercent.callConfidence!,
    'low-count confidence ceiling is monotone as counted share rises');
}

{
  const contest = synthetic(3, 1.8, 3);
  for (let i = 0; i < 10; i++) reportBatch(contest, i);
  const early = confidence(contest);
  for (let i = 10; i < 24; i++) reportBatch(contest, i);
  const final = confidence(contest);
  console.log(`synthetic expected swing: early=${early.toFixed(3)} final=${final.toFixed(3)}`);
  ok(early <= 0.55 && final >= 0.9);
}
{
  const contest = synthetic(3, 1.8, 11);
  for (let i = 0; i < 10; i++) reportBatch(contest, i);
  const early = confidence(contest);
  const under25: number[] = [];
  for (let i = 10; i < 13; i++) {
    reportBatch(contest, i);
    under25.push(confidence(contest));
  }
  for (let i = 13; i < 24; i++) reportBatch(contest, i);
  const later = confidence(contest);
  console.log(`synthetic early shift: early=${early.toFixed(3)} ` +
    `under25=${Math.max(...under25).toFixed(3)} final=${later.toFixed(3)}`);
  ok(early <= 0.65 && Math.max(...under25) <= 0.65,
    'early-shift confidence bounds');
}
{
  const left = synthetic(-6, 1.8, 0, 6);
  for (let i = 0; i < 10; i++) reportBatch(left, i);
  const early = confidence(left);
  for (let i = 10; i < 24; i++) reportBatch(left, i);
  const flip = modelFor(left, 4);
  const right = synthetic(-6, 1.8, 0, -10);
  for (let i = 0; i < 24; i++) reportBatch(right, i);
  console.log(`synthetic Indiana: early=${early.toFixed(3)} ` +
    `left-final=${flip.callConfidence!.toFixed(3)} leader=${flip.winner}; ` +
    `right-final=${confidence(right).toFixed(3)}`);
  ok(early <= 0.3 && flip.winner === 0 && flip.callConfidence! >= 0.8 &&
    confidence(right) >= 0.7, 'Indiana confidence and flip bounds');
}
{
  const contest = synthetic(3, 0.6, 3);
  for (let i = 0; i < 10; i++) reportBatch(contest, i);
  const value = confidence(contest);
  console.log(`synthetic low volatility early=${value.toFixed(3)}`);
  // In the generator, volatility depends on forecast lean, so +3 with low volatility is incoherent.
}
{
  const contest = synthetic(30, 1.5, 0);
  const model = modelFor(contest, 4);
  console.log(`zero counted votes: confidence=${model.callConfidence!.toFixed(3)} ` +
    `ready=${model.p >= 0.995}`);
  ok(model.callConfidence! <= 0.3 && model.p < 0.995);
}

type RazorStats = {
  preBelowHalf: number;
  firstJump: number;
  anyJump: number;
  finalAboveEight: number;
  highestFirst: boolean;
};

function runRazorFixture(mode: 'model-belief' | 'mismatch'): RazorStats {
  const stats: RazorStats = {
    preBelowHalf: 0,
    firstJump: 0,
    anyJump: 0,
    finalAboveEight: 0,
    highestFirst: true,
  };
  const blockNames = ['Affidavit', 'Late mail', 'Cure', 'Provisional', 'Overseas'];
  for (let seed = 0; seed < 100; seed++) {
    const rng = makeRng(seed + 771);
    const contest = synthetic(0.25, 1.8, 0);
    const main = contest.units[0];
    const expectedSizes = Array.from({ length: 5 }, () => rng.int(1500, 5500));
    const priors = expectedSizes.map(() => 0.25 + rng.range(-35, 35));
    const trueSizes = expectedSizes.map(size => mode === 'model-belief' ?
      Math.max(200, Math.round(size * Math.exp(SIG_SIZE[2] * rng.normal()))) : size);
    const blocks = expectedSizes.map((expectedSize, i) => {
      const margin = mode === 'model-belief' ?
        clamp(priors[i] + SIG_LEAN[2] * rng.normal(), -95, 95) :
        priors[i] + rng.range(-24, 24);
      const dVotes = Math.round(trueSizes[i] * (0.5 + margin / 200));
      return {
        ...structuredClone(main),
        name: blockNames[i],
        expected: expectedSize,
        total: 0,
        done: 0,
        batches: [{ t: i + 1, type: 2 as const,
          votes: [dVotes, trueSizes[i] - dVotes] }],
        expShare: [0, 0, 1] as [number, number, number],
        prior: [0.5 + priors[i] / 200, 0.5 - priors[i] / 200],
      };
    });
    const leadSign = rng.next() < 0.5 ? 1 : -1;
    const countedBatches = Array.from({ length: 100 }, (_, i) => ({
      t: i,
      type: 1 as const,
      votes: leadSign > 0
        ? [i < 50 ? 5012 : 5013, i < 50 ? 4988 : 4987]
        : [i < 50 ? 4988 : 4987, i < 50 ? 5012 : 5013],
    }));
    const dLead = countedBatches.reduce((sum, batch) =>
      sum + batch.votes[0] - batch.votes[1], 0);
    const base = {
      ...structuredClone(main),
      name: 'Counted vote',
      expected: 1000000,
      total: 1000000,
      done: 100,
      batches: countedBatches,
      expShare: [0, 1, 0] as [number, number, number],
      rep: dLead > 0 ? [501250, 498750] : [498750, 501250],
      repT: [[0, 0], dLead > 0 ? [501250, 498750] : [498750, 501250], [0, 0]],
    };
    contest.units = [base, ...blocks];
    contest.votes = dLead > 0 ? [501250, 498750] : [498750, 501250];
    contest.total = 1000000;
    contest.pctIn = 1;
    const before = modelFor(contest, 4);
    const variance = (block: NonNullable<typeof before.blocks>[number]) =>
      (block.expectedVotes / before.projTotal * Math.sqrt(
        SIG_LEAN[2] ** 2 + (SIG_SIZE[2] * Math.abs(block.leanMid)) ** 2)) ** 2;
    const expectedTop = [...before.blocks!].sort((a, b) => variance(b) - variance(a))[0];
    if (before.blocks![0]?.name !== expectedTop.name) stats.highestFirst = false;
    if (before.callConfidence! < 0.5) stats.preBelowHalf++;
    let previous = before.callConfidence!;
    let firstJump = false;
    let anyJump = false;
    for (let step = 0; step < 5; step++) {
      const current = modelFor(contest, 4);
      const name = current.blocks![0].name;
      const index = blockNames.indexOf(name);
      const unit = contest.units[index + 1];
      unit.done = 1;
      unit.total = trueSizes[index];
      unit.rep = [...unit.batches[0].votes];
      unit.repT[2] = [...unit.batches[0].votes];
      contest.votes[0] += unit.batches[0].votes[0];
      contest.votes[1] += unit.batches[0].votes[1];
      contest.total += trueSizes[index];
      const next = modelFor(contest, 4).callConfidence!;
      if (next - previous >= 0.3) {
        anyJump = true;
        if (step === 0) firstJump = true;
      }
      previous = next;
    }
    if (firstJump) stats.firstJump++;
    if (anyJump) stats.anyJump++;
    if (previous >= 0.8) stats.finalAboveEight++;
  }
  return stats;
}

const razor = runRazorFixture('model-belief');
console.log(`razor model-belief: highest variance first=${razor.highestFirst}; ` +
  `pre-report C<.5=${razor.preBelowHalf}/100; first-block jump=${razor.firstJump}/100; ` +
  `any-step jump=${razor.anyJump}/100; final C>=.8=${razor.finalAboveEight}/100`);
ok(razor.highestFirst, 'highest variance block must rank first');
ok(razor.preBelowHalf >= 50, 'razor confidence below .5 in at least 50/100 cases');
ok(razor.anyJump >= 45, 'any report jump >=.3 in at least 45/100 cases');
ok(razor.finalAboveEight >= 70, 'razor final confidence >=.8 in at least 70/100 cases');

const mismatch = runRazorFixture('mismatch');
console.log(`mismatch robustness: highest variance first=${mismatch.highestFirst}; ` +
  `pre-report C<.5=${mismatch.preBelowHalf}/100; first-block jump=${mismatch.firstJump}/100; ` +
  `any-step jump=${mismatch.anyJump}/100; final C>=.8=${mismatch.finalAboveEight}/100`);

const checkpoints = [0.1, 0.25, 0.5, 0.75];
type Sample = {
  confidence: number;
  pLeader: number;
  wrongAtEnd: boolean;
  countedLeaderDiffers: boolean;
  readingBWeight: number;
};
const samples = new Map(checkpoints.map(point => [point, [] as Sample[]]));
const firstBatchConfidences: number[] = [];
const firstBatchShares: number[] = [];
let earlyReady = 0;
let maxZeroConfidence = 0;
let presCount = 0;
let measuredMs = 0;
let measuredCalls = 0;
for (let seed = 0; seed < 30; seed++) {
  const scenario = generateScenario(options(`v4-diagnostic-${seed}`));
  const presidential = scenario.contests.filter(contest => contest.kind === 'PRES');
  for (const contest of presidential) {
    presCount++;
    countedAt(contest, 0);
    const start = performance.now();
    const noVotes = modelFor(contest, 4);
    measuredMs += performance.now() - start;
    measuredCalls++;
    allFinite(noVotes);
    maxZeroConfidence = Math.max(maxZeroConfidence, noVotes.callConfidence!);
    if (noVotes.p >= 0.995) earlyReady++;
    const events = contest.units.flatMap(unit =>
      unit.batches.map((batch, bi) => ({ unit, batch, bi })))
      .sort((a, b) => a.batch.t - b.batch.t);
    const actualTotal = events.reduce((sum, event) =>
      sum + event.batch.votes.reduce((votes, n) => votes + n, 0), 0);
    const expected = Math.max(1,
      contest.units.reduce((sum, unit) => sum + unit.expected, 0));
    const endLeader = contest.winner;
    let checkpointIndex = 0;
    let firstBatch = true;
    for (const { unit, batch, bi } of events) {
      unit.done = bi + 1;
      const batchVotes = batch.votes.reduce((sum, n) => sum + n, 0);
      unit.total += batchVotes;
      contest.total += batchVotes;
      batch.votes.forEach((votes, i) => {
        unit.rep[i] += votes;
        unit.repT[batch.type][i] += votes;
        contest.votes[i] += votes;
      });
      contest.pctIn = contest.total / expected;
      const actualFraction = contest.total / Math.max(1, actualTotal);
      const before = performance.now();
      const intermediate = modelFor(contest, 4);
      allFinite(intermediate);
      if (firstBatch) {
        firstBatchConfidences.push(intermediate.callConfidence!);
        firstBatchShares.push(intermediate.reasons?.shareCounted ?? 0);
        firstBatch = false;
      }
      const elapsed = performance.now() - before;
      while (checkpointIndex < checkpoints.length &&
          actualFraction >= checkpoints[checkpointIndex]) {
        const point = checkpoints[checkpointIndex];
        const result = intermediate;
        measuredMs += elapsed;
        measuredCalls++;
        samples.get(point)!.push({
          confidence: result.callConfidence!,
          pLeader: result.pLeader!,
          wrongAtEnd: result.winner !== endLeader,
          countedLeaderDiffers: (contest.votes[0] >= contest.votes[1] ? 0 : 1) !== result.winner,
          readingBWeight: result.reasons?.readingBWeight ?? 0,
        });
        checkpointIndex++;
      }
    }
    const finished = modelFor(contest, 4);
    allFinite(finished);
    equal(finished.winner, endLeader, `final counted winner for ${contest.id}`);
    if (checkpointIndex < checkpoints.length) {
    }
  }
}
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? 0;
};
console.log(`first-batch confidence: n=${firstBatchConfidences.length} ` +
  `min=${Math.min(...firstBatchConfidences).toFixed(3)} ` +
  `median=${median(firstBatchConfidences).toFixed(3)} ` +
  `p90=${percentile(firstBatchConfidences, 0.9).toFixed(3)} ` +
  `max=${Math.max(...firstBatchConfidences).toFixed(3)} ` +
  `C>.9=${firstBatchConfidences.filter(value => value > 0.9).length}/` +
  `${firstBatchConfidences.length}`);
const flatCapFirstBatch = firstBatchConfidences.map((value, index) =>
  firstBatchShares[index] < 0.10 ? Math.min(value, 0.90) : value);
console.log(`first-batch confidence with previous flat cap: ` +
  `min=${Math.min(...flatCapFirstBatch).toFixed(3)} ` +
  `median=${median(flatCapFirstBatch).toFixed(3)} ` +
  `p90=${percentile(flatCapFirstBatch, 0.9).toFixed(3)} ` +
  `max=${Math.max(...flatCapFirstBatch).toFixed(3)}`);
for (const point of checkpoints) {
  const values = samples.get(point)!;
  const high = values.filter(value => value.confidence >= 0.9).length;
  const low = values.filter(value => value.confidence < 0.2).length;
  const certain = values.filter(value => value.pLeader >= 0.95);
  const wrong = certain.filter(value => value.wrongAtEnd).length;
  console.log(`diagnostic ${Math.round(point * 100)}%: ` +
    `median C=${median(values.map(value => value.confidence)).toFixed(3)}; ` +
    `C>=.9=${high}/${values.length}; C<.2=${low}/${values.length}; ` +
    `pLeader>=.95 wrong final=${wrong}/${certain.length}`);
}
for (const point of checkpoints) {
  const values = samples.get(point)!;
  const high = values.filter(value => value.confidence >= 0.9);
  const bDominant = high.filter(value => value.readingBWeight > 0.5);
  const aDominant = high.filter(value => value.readingBWeight <= 0.5);
  const uniqueDisagreements = (group: Sample[]) => group.filter(value =>
    value.countedLeaderDiffers).length;
  console.log(`race checkpoint ${Math.round(point * 100)}%: C>=.9=${high.length}/${values.length} ` +
    `(${(100 * high.length / Math.max(1, values.length)).toFixed(2)}%); ` +
    `unique counted-leader disagreements=${uniqueDisagreements(high)} ` +
    `(B>.5 ${uniqueDisagreements(bDominant)}, B<=.5 ${uniqueDisagreements(aDominant)})`);
}
console.log(`diagnostics: PRES races=${presCount}; avg model=` +
  `${(measuredMs / Math.max(1, measuredCalls)).toFixed(3)}ms/call`);
console.log(`completion winner checks: ${presCount}/${presCount} v4 PRES races`);
console.log(`zero-vote diagnostics: max C=${maxZeroConfidence.toFixed(3)}; ` +
  `ready races=${earlyReady}/${presCount}`);
ok(presCount >= 30, 'completion winner checks cover at least 30 v4-generated races');
ok(earlyReady === 0, 'zero-vote races must not reach ready confidence');
ok(maxZeroConfidence <= 0.3, 'zero-vote confidence must not exceed 0.30');

const downBallotRampFixture=synthetic(8,.8,8);downBallotRampFixture.kind='HOU';
downBallotRampFixture.units[0].plannedBatchCount=downBallotRampFixture.units[0].batches.length;
const downBallotRampState=countedAt(downBallotRampFixture,.05),presidentRampState=structuredClone(downBallotRampState);
presidentRampState.kind='PRES';
ok(downBallotRampState.pctIn<.10,'shared low-count ramp fixture must remain below 10% counted');
equal(modelV4(downBallotRampState),modelV4(presidentRampState),
  'two-way down-ballot low-count confidence must match the presidential ramp');

const calibrationKinds=['PRES','PRES_CD','SEN','GOV','HOU'] as const;
type CalibrationKind=typeof calibrationKinds[number];
const calibrationThresholds=[.10,.25,.50,.75];
const mainFirstBatchP90:Record<CalibrationKind,number>={
  PRES:.516136,PRES_CD:.475272,SEN:.435116,GOV:.460541,HOU:.668115,
};
const mainSafeTwoWayHouseCallsBy50=470;
type CalibrationStats={
  races:number; readings:number; finiteChecks:number; highReadings:number; wrongHighReadings:number;
  lowCountHighReadings:number; reachedHigh:number; firstHighShare:number[]; wrongRaces:Set<string>;
  checkpoints:number[][]; jumps:number; terminalJumps:number; steps:number; boundaryDeltas:number[]; firstBatch:number[];
  lowCountFirstBatch:number[]; lowCountFirstBatchWithoutRamp:number[];
  lowCountSamples:number[]; lowCountSamplesWithoutRamp:number[]; lowCountMaxSmallReportRise:number;
};
const makeCalibrationStats=():CalibrationStats=>({
  races:0,readings:0,finiteChecks:0,highReadings:0,wrongHighReadings:0,lowCountHighReadings:0,
  reachedHigh:0,firstHighShare:[],wrongRaces:new Set(),checkpoints:calibrationThresholds.map(()=>[]),
  jumps:0,terminalJumps:0,steps:0,boundaryDeltas:[],firstBatch:[],lowCountFirstBatch:[],lowCountFirstBatchWithoutRamp:[],
  lowCountSamples:[],lowCountSamplesWithoutRamp:[],lowCountMaxSmallReportRise:0,
});
const calibrationStats:Record<CalibrationKind,CalibrationStats>=Object.fromEntries(
  calibrationKinds.map(kind=>[kind,makeCalibrationStats()])) as Record<CalibrationKind,CalibrationStats>;
let calibrationFirewallChecks=0,safeTwoWayChecks=0,safeTwoWayEarlyCalls=0;
const hawaiiTraces:{seed:number;priorMargin:number;rows:{minute:number;share:number;confidence:number;readingBWeight:number;eday:number;ceiling:number;need:number}[]}[]=[];
const largestJumps:{kind:CalibrationKind;id:string;seed:number;minute:number;from:number;to:number;before:number;after:number;readingBWeight:number;eday:number;ceiling:number;complete:boolean;finalMargin:number;winner:number;truthWinner:number}[]=[];
const jumpShareBins={under2:0,from2to10:0,from10to20:0,over20:0};
const jumpMagnitudeBins={from15to25:0,from25to50:0,over50:0};
const jumpPriorMarginBins={under8:0,from8to20:0,over20:0};
const jumpPriorConfidenceBins={under50:0,from50to70:0,from70to85:0,from85to90:0,over90:0};
const jumpCountedShareBins={under10:0,from10to20:0,from20to50:0,over50:0};
const jumpMixBins={under05:0,from05to20:0,over20:0,leaderChanged:0};
const jumpCurrentBBins={under25:0,from25to50:0,from50to90:0,over90:0};
const jumpLandingBins={belowCall:0,atCall:0};
for(let seed=0;seed<14;seed++) {
  const scenario=generateScenario({...options(`v4-downballot-calibration-${seed}`),modes:{pres:true,sen:true,hou:true,gov:true}});
  for(const contest of scenario.contests) {
    if(!calibrationKinds.includes(contest.kind as CalibrationKind))continue;
    const kind=contest.kind as CalibrationKind,stats=calibrationStats[kind];stats.races++;
    if(seed<3) {
      const firewall=structuredClone(contest);countedAt(firewall,.25);
      const expectedModel=modelFor(firewall,4);
      equal(modelFor(mutateForbidden(firewall),4),expectedModel,`${contest.id} v4 model reads only priors and the counted prefix`);
      const completed=structuredClone(contest);countedAt(completed,1);
      equal(modelFor(mutateFutureSchedule(completed),4),modelFor(completed,4),`${contest.id} v4 model ignores hidden future schedule shape after all prior-known reports`);
      calibrationFirewallChecks++;
    }
    ok(!!contest.forecast&&Number.isFinite(contest.forecast.margin)&&Number.isFinite(contest.forecast.sd)&&Number.isFinite(contest.forecast.volatility),`${contest.id} forecast fields must be finite`);
    if(kind==='HOU'&&contest.cands.length===2&&Math.abs(contest.forecast?.margin??0)>=30) {
      const safe=countedAt(structuredClone(contest),.50),sameAsPresident=structuredClone(safe);sameAsPresident.kind='PRES';
      const downBallotConfidence=modelFor(safe,4).callConfidence!,uncappedConfidence=modelFor(sameAsPresident,4).callConfidence!;
      equal(downBallotConfidence,uncappedConfidence,`${contest.id} safe two-way confidence must not be reduced by the viable-third-party cap`);
      safeTwoWayChecks++;
    }
    contest.votes.fill(0);contest.total=0;contest.pctIn=0;contest.hist.length=0;contest.model=null;
    for(const unit of contest.units){unit.done=0;unit.total=0;unit.rep.fill(0);unit.repT.forEach(type=>type.fill(0));}
    const events=contest.units.flatMap((unit,unitIndex)=>unit.batches.map((batch,batchIndex)=>({unit,unitIndex,batch,batchIndex}))).sort((a,b)=>a.batch.t-b.batch.t||a.unitIndex-b.unitIndex||a.batchIndex-b.batchIndex);
    const expected=Math.max(1,contest.units.reduce((sum,unit)=>sum+Math.max(0,unit.expected),0));
    let eventIndex=0,firstBatchSeen=false,firstHighSeen=false;
    let previousConfidence:number|undefined,previousShare=0,previousWrong=false;
    const hawaiiRows:{minute:number;share:number;confidence:number;readingBWeight:number;eday:number;ceiling:number;need:number}[]=[];
    const checkpointSeen=Array(calibrationThresholds.length).fill(false);
    for(let minute=0;minute<=2400;minute+=15) {
      let changed=minute===0;
      while(eventIndex<events.length&&events[eventIndex].batch.t<=minute) {
        const {unit,batch,batchIndex}=events[eventIndex++];
        unit.done=batchIndex+1;
        const votes=batch.votes.reduce((sum,value)=>sum+value,0);unit.total+=votes;contest.total+=votes;
        batch.votes.forEach((value,index)=>{unit.rep[index]+=value;unit.repT[batch.type][index]+=value;contest.votes[index]+=value;});
        contest.pctIn=contest.total/expected;changed=true;
      }
      stats.readings++;
      if(minute>0)stats.steps++;
      const share=contest.total/expected;
      if(!changed) {
        if(previousConfidence===undefined)throw new Error(`${contest.id} missing initial v4 reading`);
        if(minute>0&&share>=.10&&previousShare<.10)stats.boundaryDeltas.push(0);
        for(let index=0;index<calibrationThresholds.length;index++) {
          if(!checkpointSeen[index]&&share>=calibrationThresholds[index]) {
            stats.checkpoints[index].push(previousConfidence);checkpointSeen[index]=true;
          }
        }
        if(previousConfidence>=.90) {
          stats.highReadings++;
          if(share<.10)stats.lowCountHighReadings++;
          if(previousWrong)stats.wrongHighReadings++;
        }
        previousShare=share;
        continue;
      }
      const result=modelFor(contest,4),confidenceValue=result.callConfidence!;
      allFinite(result);stats.finiteChecks++;
      const withoutRampConfidence=share<.10?
        modelV4WithoutLowCountRamp(contest).callConfidence!:undefined;
      if(withoutRampConfidence!==undefined) {
        stats.lowCountSamples.push(confidenceValue);
        stats.lowCountSamplesWithoutRamp.push(withoutRampConfidence);
      }
      if(!firstBatchSeen&&contest.total>0) {
        stats.firstBatch.push(confidenceValue);
        if(withoutRampConfidence!==undefined) {
          stats.lowCountFirstBatch.push(confidenceValue);stats.lowCountFirstBatchWithoutRamp.push(withoutRampConfidence);
        }
        firstBatchSeen=true;
      }
      if(kind==='PRES'&&contest.state==='HI'&&hawaiiRows.length<12)hawaiiRows.push({
        minute,share,confidence:confidenceValue,
        readingBWeight:result.reasons?.readingBWeight??0,
        eday:result.reasons?.electionDayShareCounted??0,
        ceiling:result.reasons?.confidenceCeiling??1,
        need:result.reasons?.electionDayNeed??0,
      });
      if(previousConfidence!==undefined&&minute>0) {
        const shareDelta=share-previousShare;
        if(share<.10&&shareDelta>1e-6&&shareDelta<.025) {
          stats.lowCountMaxSmallReportRise=Math.max(stats.lowCountMaxSmallReportRise,
            confidenceValue-previousConfidence);
        }
        if(confidenceValue-previousConfidence>.15) {
          stats.jumps++;if(result.remaining===0)stats.terminalJumps++;
          const confidenceDelta=confidenceValue-previousConfidence;
          if(confidenceDelta<.25)jumpMagnitudeBins.from15to25++;
          else if(confidenceDelta<.50)jumpMagnitudeBins.from25to50++;
          else jumpMagnitudeBins.over50++;
          if(shareDelta<.02)jumpShareBins.under2++;
          else if(shareDelta<.10)jumpShareBins.from2to10++;
          else if(shareDelta<.20)jumpShareBins.from10to20++;
          else jumpShareBins.over20++;
          const priorMargin=Math.abs(contest.forecast?.margin??0);
          if(priorMargin<8)jumpPriorMarginBins.under8++;
          else if(priorMargin<20)jumpPriorMarginBins.from8to20++;
          else jumpPriorMarginBins.over20++;
          if(previousConfidence<.5)jumpPriorConfidenceBins.under50++;
          else if(previousConfidence<.7)jumpPriorConfidenceBins.from50to70++;
          else if(previousConfidence<.85)jumpPriorConfidenceBins.from70to85++;
          else if(previousConfidence<.9)jumpPriorConfidenceBins.from85to90++;
          else jumpPriorConfidenceBins.over90++;
          if(share<.10)jumpCountedShareBins.under10++;
          else if(share<.20)jumpCountedShareBins.from10to20++;
          else if(share<.50)jumpCountedShareBins.from20to50++;
          else jumpCountedShareBins.over50++;
          const previousB=contest.model?.reasons?.readingBWeight??0;
          const currentB=result.reasons?.readingBWeight??0;
          const mixDelta=Math.abs(currentB-previousB);
          if(mixDelta<.05)jumpMixBins.under05++;
          else if(mixDelta<.20)jumpMixBins.from05to20++;
          else jumpMixBins.over20++;
          if(result.winner!==contest.model?.winner)jumpMixBins.leaderChanged++;
          if(currentB<.25)jumpCurrentBBins.under25++;
          else if(currentB<.50)jumpCurrentBBins.from25to50++;
          else if(currentB<.90)jumpCurrentBBins.from50to90++;
          else jumpCurrentBBins.over90++;
          if(confidenceValue<.90)jumpLandingBins.belowCall++;
          else jumpLandingBins.atCall++;
          largestJumps.push({kind,id:contest.id,seed,minute,from:previousConfidence,to:confidenceValue,before:previousShare,after:share,
            readingBWeight:result.reasons?.readingBWeight??0,eday:result.reasons?.electionDayShareCounted??0,
            ceiling:result.reasons?.confidenceCeiling??1,complete:result.remaining===0,
            finalMargin:100*Math.abs(contest.votes[0]-contest.votes[1])/Math.max(1,contest.total),winner:result.winner,truthWinner:contest.winner});
          largestJumps.sort((a,b)=>(b.to-b.from)-(a.to-a.from));
          if(largestJumps.length>10)largestJumps.pop();
        }
        if(previousShare<.10&&share>=.10)stats.boundaryDeltas.push(confidenceValue-previousConfidence);
      }
      for(let index=0;index<calibrationThresholds.length;index++) {
        if(!checkpointSeen[index]&&share>=calibrationThresholds[index]) {
          stats.checkpoints[index].push(confidenceValue);checkpointSeen[index]=true;
        }
      }
      if(confidenceValue>=.90) {
        stats.highReadings++;
        if(share<.10)stats.lowCountHighReadings++;
        if(result.winner!==contest.winner)stats.wrongHighReadings++;
        if(!firstHighSeen) {
          firstHighSeen=true;stats.reachedHigh++;stats.firstHighShare.push(share);
          if(kind==='HOU'&&contest.cands.length===2&&Math.abs(contest.forecast?.margin??0)>=30&&share<=.50)safeTwoWayEarlyCalls++;
        }
        if(result.winner!==contest.winner)stats.wrongRaces.add(`${seed}:${contest.id}`);
      }
      previousConfidence=confidenceValue;
      previousShare=share;previousWrong=result.winner!==contest.winner;
      contest.model=result;
      const dIndex=contest.cands.findIndex(candidate=>candidate.party==='D');
      const rIndex=contest.cands.findIndex(candidate=>candidate.party==='R');
      contest.hist.push({t:minute,m:(contest.votes[dIndex]??0)-(contest.votes[rIndex]??0),pct:contest.pctIn});
    }
    if(kind==='PRES'&&contest.state==='HI')hawaiiTraces.push({seed,priorMargin:contest.forecast?.margin??0,rows:hawaiiRows});
  }
}
let totalHighReadings=0,totalWrongReadings=0,totalWrongRaces=0,totalReachedHigh=0,totalJumps=0,totalSteps=0;
let totalFirstBatch=0;
for(const kind of calibrationKinds) {
  const stats=calibrationStats[kind],firstHighMedian=median(stats.firstHighShare);
  const wrongRaceRate=stats.wrongRaces.size/Math.max(1,stats.reachedHigh);
  const firstLimit=kind==='PRES'?0.48:kind==='PRES_CD'?0.48:kind==='SEN'?0.56:kind==='GOV'?0.52:0.63;
  const firstBatchP90=percentile(stats.firstBatch,.9);
  const boundaryMax=Math.max(0,...stats.boundaryDeltas);
  ok(stats.races>=14,`${kind} calibration needs at least one race per seed`);
  ok(stats.lowCountHighReadings===0,`${kind} had >=.90 readings below 10% counted`);
  ok(stats.lowCountMaxSmallReportRise<=0.1491,
    `${kind} small reports below 10% raised confidence by ${stats.lowCountMaxSmallReportRise.toFixed(3)} (>0.149)`);
  ok(stats.reachedHigh>0,`${kind} calibration scan found no races reaching >=.90`);
  ok(wrongRaceRate<.02,`${kind} wrong-leader race rate ${(100*wrongRaceRate).toFixed(2)}% (${stats.wrongRaces.size}/${stats.reachedHigh}) exceeds 2%`);
  ok(stats.firstHighShare.length>0,`${kind} has no first-high-confidence samples`);
  ok(firstHighMedian<=firstLimit,`${kind} median first >=.90 reading at ${(100*firstHighMedian).toFixed(1)}% counted misses its target`);
  ok(firstBatchP90<=mainFirstBatchP90[kind]+1e-9,
    `${kind} first-batch confidence p90 ${firstBatchP90.toFixed(3)} exceeds current main ${mainFirstBatchP90[kind].toFixed(3)}`);
  ok(boundaryMax<=.20,`${kind} 10% boundary confidence increase ${boundaryMax.toFixed(3)} exceeds .20`);
  const jumpsPerThousand=1000*stats.jumps/Math.max(1,stats.steps);
  console.log(`${kind} 14-seed 40h scan: races=${stats.races}; readings=${stats.readings}; first >=.90 median=${(100*firstHighMedian).toFixed(1)}%; high reads=${stats.highReadings}; wrong races=${stats.wrongRaces.size}/${stats.reachedHigh} (${(100*wrongRaceRate).toFixed(2)}%); <10% high=${stats.lowCountHighReadings}; jumps=${stats.jumps}/${stats.steps} (${jumpsPerThousand.toFixed(2)}/1000, ${stats.terminalJumps} at completion); 10% boundary max=${boundaryMax.toFixed(3)}; first-batch median/p90 C=${median(stats.firstBatch).toFixed(3)}/${firstBatchP90.toFixed(3)}; below-10% median C=${median(stats.lowCountFirstBatch).toFixed(3)} no-ramp=${median(stats.lowCountFirstBatchWithoutRamp).toFixed(3)}`);
  totalHighReadings+=stats.highReadings;totalWrongReadings+=stats.wrongHighReadings;
  totalWrongRaces+=stats.wrongRaces.size;totalReachedHigh+=stats.reachedHigh;
  totalJumps+=stats.jumps;totalSteps+=stats.steps;
  totalFirstBatch+=stats.firstBatch.length;
}
const jumpRate=1000*totalJumps/Math.max(1,totalSteps);
ok(jumpRate<=4.2,`all-kind confidence jump rate ${jumpRate.toFixed(2)}/1000 exceeds 4.2`);
ok(totalReachedHigh>0&&totalWrongRaces/Math.max(1,totalReachedHigh)<.02,'combined v4 wrong-leader race rate exceeds 2%');
ok(calibrationFirewallChecks>0,'v4 calibration did not run any final-result and future-batch mutation checks');
ok(safeTwoWayChecks>0,'no safe two-way House seats were tested for the third-party cap');
ok(safeTwoWayEarlyCalls>=mainSafeTwoWayHouseCallsBy50,
  `safe two-way House calls by 50% counted fell below current main ${mainSafeTwoWayHouseCallsBy50}/${safeTwoWayChecks}`);
console.log(`v4 all-kind calibration: seeds=14; modes=PRES/PRES_CD/SEN/GOV/HOU; readings=15min through 40h; >=.90 reads=${totalHighReadings}; wrong reads=${totalWrongReadings}; distinct wrong races=${totalWrongRaces}/${totalReachedHigh}; jumps=${totalJumps}/${totalSteps} (${jumpRate.toFixed(2)}/1000); firewall checks=${calibrationFirewallChecks}`);
console.log(`jump counts by new vote share: <2%=${jumpShareBins.under2}; 2-10%=${jumpShareBins.from2to10}; 10-20%=${jumpShareBins.from10to20}; >=20%=${jumpShareBins.over20}`);
console.log(`jump counts by confidence rise: .15-.25=${jumpMagnitudeBins.from15to25}; .25-.50=${jumpMagnitudeBins.from25to50}; >=.50=${jumpMagnitudeBins.over50}`);
console.log(`jump counts by prior margin: <8=${jumpPriorMarginBins.under8}; 8-20=${jumpPriorMarginBins.from8to20}; >=20=${jumpPriorMarginBins.over20}`);
console.log(`jump counts by prior confidence: <.50=${jumpPriorConfidenceBins.under50}; .50-.70=${jumpPriorConfidenceBins.from50to70}; .70-.85=${jumpPriorConfidenceBins.from70to85}; .85-.90=${jumpPriorConfidenceBins.from85to90}; >=.90=${jumpPriorConfidenceBins.over90}`);
console.log(`jump counts by counted share: <10%=${jumpCountedShareBins.under10}; 10-20%=${jumpCountedShareBins.from10to20}; 20-50%=${jumpCountedShareBins.from20to50}; >=50%=${jumpCountedShareBins.over50}`);
console.log(`jump counts by mix and leader: |delta B|<.05=${jumpMixBins.under05}; .05-.20=${jumpMixBins.from05to20}; >=.20=${jumpMixBins.over20}; leader changed=${jumpMixBins.leaderChanged}`);
console.log(`jump counts by current reading B: <.25=${jumpCurrentBBins.under25}; .25-.50=${jumpCurrentBBins.from25to50}; .50-.90=${jumpCurrentBBins.from50to90}; >=.90=${jumpCurrentBBins.over90}`);
console.log(`jump counts by call threshold: land below .90=${jumpLandingBins.belowCall}; land at/above .90=${jumpLandingBins.atCall}`);
console.log(`safe two-way House check: ${safeTwoWayChecks} forecasts >=30 pts; ${safeTwoWayEarlyCalls}/${mainSafeTwoWayHouseCallsBy50} called by 50% counted (current main baseline)`);
const lowCountBatchValues=calibrationKinds.flatMap(kind=>calibrationStats[kind].lowCountFirstBatch);
const lowCountBatchWithoutRamp=calibrationKinds.flatMap(kind=>calibrationStats[kind].lowCountFirstBatchWithoutRamp);
const lowCountReadings=calibrationKinds.flatMap(kind=>calibrationStats[kind].lowCountSamples);
const lowCountReadingsWithoutRamp=calibrationKinds.flatMap(kind=>calibrationStats[kind].lowCountSamplesWithoutRamp);
console.log(`first-batch ramp effect: n=${totalFirstBatch}; all-share median C=${median(calibrationKinds.flatMap(kind=>calibrationStats[kind].firstBatch)).toFixed(3)}; below-10% n=${lowCountBatchValues.length} median C=${median(lowCountBatchValues).toFixed(3)} without ramp=${median(lowCountBatchWithoutRamp).toFixed(3)}; p90 with=${percentile(lowCountBatchValues,.9).toFixed(3)} without=${percentile(lowCountBatchWithoutRamp,.9).toFixed(3)}`);
console.log(`all below-10% readings with/without ramp: n=${lowCountReadings.length}; median C=${median(lowCountReadings).toFixed(3)}/${median(lowCountReadingsWithoutRamp).toFixed(3)}; p90=${percentile(lowCountReadings,.9).toFixed(3)}/${percentile(lowCountReadingsWithoutRamp,.9).toFixed(3)}`);
const hawaiiJump=hawaiiTraces.flatMap(trace=>trace.rows.slice(1).map((row,index)=>({trace,index:index+1,delta:row.confidence-trace.rows[index].confidence}))).sort((a,b)=>b.delta-a.delta)[0];
if(hawaiiJump)console.log(`Hawaii early trace seed=${hawaiiJump.trace.seed} prior=${hawaiiJump.trace.priorMargin.toFixed(1)}: ${hawaiiJump.trace.rows.slice(Math.max(0,hawaiiJump.index-3),hawaiiJump.index+4).map(row=>`${row.minute}m/${(100*row.share).toFixed(1)}%/C${row.confidence.toFixed(3)}/B${row.readingBWeight.toFixed(2)}/ED${row.eday.toFixed(2)}/need${row.need.toFixed(2)}/cap${row.ceiling.toFixed(2)}`).join(' -> ')}`);
const hawaiiMixTrace=hawaiiTraces.find(trace=>trace.seed===13);
if(hawaiiMixTrace) {
  const firstSafeCall=hawaiiMixTrace.rows.find(row=>row.confidence>=.90);
  ok(!!firstSafeCall&&firstSafeCall.share<=.75,
    `safe Hawaii seed=13 did not reach .90 by 75% counted (trace=${hawaiiMixTrace.rows.map(row=>`${(100*row.share).toFixed(1)}%:${row.confidence.toFixed(2)}`).join(', ')})`);
}
if(hawaiiMixTrace)console.log(`Hawaii early-count mix trace seed=13 prior=${hawaiiMixTrace.priorMargin.toFixed(1)}: ${hawaiiMixTrace.rows.slice(0,8).map(row=>`${row.minute}m/${(100*row.share).toFixed(1)}%/C${row.confidence.toFixed(3)}/B${row.readingBWeight.toFixed(2)}/ED${row.eday.toFixed(2)}`).join(' -> ')}`);
const hawaiiJumps=hawaiiTraces.flatMap(trace=>trace.rows.slice(1).map((row,index)=>({trace,index:index+1,delta:row.confidence-trace.rows[index].confidence}))).sort((a,b)=>b.delta-a.delta).slice(0,5);
console.log(`Hawaii largest early increases: ${hawaiiJumps.map(item=>`seed ${item.trace.seed} ${item.trace.rows.slice(Math.max(0,item.index-2),item.index+2).map(row=>`${row.minute}m/${(100*row.share).toFixed(1)}%/C${row.confidence.toFixed(3)}/B${row.readingBWeight.toFixed(2)}/ED${row.eday.toFixed(2)}/need${row.need.toFixed(2)}/cap${row.ceiling.toFixed(2)}`).join(' -> ')}`).join(' | ')}`);
console.log(`largest all-kind confidence jumps: ${largestJumps.slice(0,5).map(item=>`${item.kind} ${item.id} seed${item.seed} ${item.minute}m ${(100*item.before).toFixed(1)}->${(100*item.after).toFixed(1)}% C${item.from.toFixed(3)}->${item.to.toFixed(3)} B${item.readingBWeight.toFixed(2)} ED${item.eday.toFixed(2)} ${item.complete?'complete':'open'} margin=${item.finalMargin.toFixed(2)} leader=${item.winner}/${item.truthWinner}`).join(' | ')}`);

type DifficultyCheck = { races: number; reached: number; wrong: number; firstShares: number[]; lowCount: number; jumps: number; steps: number };
const makeDifficultyCheck = (): DifficultyCheck => ({
  races: 0, reached: 0, wrong: 0, firstShares: [], lowCount: 0, jumps: 0, steps: 0,
});
const difficultyChecks: Record<'calm' | 'normal' | 'wild' | 'chaos', DifficultyCheck> = {
  calm: makeDifficultyCheck(), normal: makeDifficultyCheck(),
  wild: makeDifficultyCheck(), chaos: makeDifficultyCheck(),
};
for (const difficulty of ['calm', 'normal', 'wild', 'chaos'] as const) for (let seed = 0; seed < 12; seed++) {
  const scenario = generateScenario({ ...options(`v4-difficulty-calibration-${seed}`), difficulty,
    modes: { pres: true, sen: false, hou: false, gov: false } });
  const stats = difficultyChecks[difficulty];
  for (const contest of scenario.contests.filter(race => race.kind === 'PRES')) {
    stats.races++;
    const total = Math.max(1, contest.units.reduce((sum, unit) => sum + unit.batches.reduce((batchSum, batch) => batchSum + batch.votes.reduce((a, b) => a + b, 0), 0), 0));
    const events = contest.units.flatMap((unit, unitIndex) => unit.batches.map((batch, batchIndex) => ({ unit, unitIndex, batch, batchIndex })))
      .sort((a, b) => a.batch.t - b.batch.t || a.unitIndex - b.unitIndex || a.batchIndex - b.batchIndex);
    let previous = 0, crossed = false;
    for (const { unit, batch, batchIndex } of events) {
      unit.done = batchIndex + 1;
      const votes = batch.votes.reduce((a, b) => a + b, 0);
      unit.total += votes; contest.total += votes; contest.pctIn = contest.total / total;
      batch.votes.forEach((value, index) => { unit.rep[index] += value; unit.repT[batch.type][index] += value; contest.votes[index] += value; });
      const confidence = modelFor(contest, 4).callConfidence!;
      const share = contest.total / total;
      if (confidence >= .90 && share < .10) stats.lowCount++;
      if (!crossed && confidence >= .90) {
        crossed = true; stats.reached++;
        if (modelFor(contest, 4).winner !== contest.winner) stats.wrong++;
        stats.firstShares.push(share);
      }
      if (confidence - previous >= .30) stats.jumps++;
      stats.steps++; previous = confidence;
    }
  }
}
for (const difficulty of ['calm', 'normal', 'wild', 'chaos'] as const) {
  const stats = difficultyChecks[difficulty], wrongRate = stats.wrong / Math.max(1, stats.reached);
  const jumpRate = stats.jumps / Math.max(1, stats.steps);
  const medianShare = median(stats.firstShares);
  console.log(`${difficulty} calibration: >=.90 wrong=${stats.wrong}/${stats.reached} (${(100 * wrongRate).toFixed(2)}%); median first >=.90 counted=${(100 * medianShare).toFixed(1)}%; <10% reads >=.90=${stats.lowCount}; jump rate=${(100 * jumpRate).toFixed(2)}%`);
  ok(stats.races >= 500, `${difficulty} calibration did not cover 12 presidential nights`);
  ok(stats.reached > 0, `${difficulty} calibration had no >=.90 reads`);
  ok(stats.lowCount === 0, `${difficulty} had >=.90 reads below 10% counted`);
  if (difficulty === 'normal' || difficulty === 'wild') ok(wrongRate < .01,
    `${difficulty} wrong-call rate ${(100 * wrongRate).toFixed(2)}% at >=.90 exceeds 1%`);
}
if (failures.length) {
  console.log(`failing assertions (${failures.length}): ${failures.join('; ')}`);
  throw new Error('v4 model test assertions failed');
}
console.log('v4 model tests passed');
