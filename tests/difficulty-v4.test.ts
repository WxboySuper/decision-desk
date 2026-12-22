import { createHash } from 'node:crypto';
import { modelFor } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest, SetupOptions } from '../src/sim/types';

const modes = [
  ['pres', { pres: true, sen: false, hou: false, gov: false }],
  ['sen', { pres: false, sen: true, hou: false, gov: false }],
  ['house', { pres: false, sen: false, hou: true, gov: false }],
  ['gov', { pres: false, sen: false, hou: false, gov: true }],
  ['all', { pres: true, sen: true, hou: true, gov: true }],
] as const;
const baselineHash = '047ecc4a45b65ff0abbc28708493cf63ef670cc973bb9cb5bf0c0841a99af6b7';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const options = (seed: string, generationVersion: SetupOptions['generationVersion'], selectedModes: SetupOptions['modes'], difficulty?: SetupOptions['difficulty']): SetupOptions => ({
  seed, generationVersion, modes: selectedModes, network: 'Baseline', assist: 'analyst', ...(difficulty ? { difficulty } : {}),
});
function deskView(contest: Contest) {
  return {
    primary: contest.primary, id: contest.id, kind: contest.kind, state: contest.state, stateName: contest.stateName,
    label: contest.label, title: contest.title, ev: contest.ev, closeT: contest.closeT, cands: contest.cands,
    forecast: contest.forecast, priorState: contest.priorState, shiftHat: contest.shiftHat,
    preSd: contest.preSd, polls: contest.polls, pollAvg: contest.pollAvg, exit: contest.exit,
    rating: contest.rating, ratingParty: contest.ratingParty, preExpect: contest.preExpect, unitWord: contest.unitWord,
    weight: contest.weight, open: contest.open, incumbentParty: contest.incumbentParty,
    units: contest.units.map(unit => ({ primary: unit.primary, name: unit.name, fips: unit.fips, history: unit.history,
      expected: unit.expected, plannedBatchCount: unit.plannedBatchCount, expShare: unit.expShare,
      prior: unit.prior, urban: unit.urban, basis: unit.basis })),
  };
}
function assertBatchInvariant(contest: Contest): void {
  const totals = contest.cands.map((_, candidate) => contest.units.reduce((sum, unit) =>
    sum + unit.batches.reduce((subtotal, batch) => subtotal + (batch.votes[candidate] ?? 0), 0), 0));
  if (JSON.stringify(totals) !== JSON.stringify(contest.finalVotes)) throw new Error(`${contest.id} batch totals differ from finalVotes`);
  const winner = contest.finalVotes.reduce((best, votes, index) => votes > contest.finalVotes[best] ? index : best, 0);
  if (contest.winner !== winner) throw new Error(`${contest.id} winner does not match finalVotes`);
}
function feedBatches(contest: Contest): { beforeLastConfidence: number; firstShare: number | null; earlyLeaderWrong: boolean } {
  const events = contest.units.flatMap((unit, ui) => unit.batches.map((batch, bi) => ({ unit, batch, bi, ui })))
    .sort((a, b) => a.batch.t - b.batch.t || a.ui - b.ui || a.bi - b.bi);
  const total = events.reduce((n, event) => n + event.batch.votes.reduce((a, b) => a + b, 0), 0);
  const heldTime = Math.max(...events.map(event => event.batch.t));
  let firstShare: number | null = null, beforeLastConfidence = 0;
  for (const { unit, batch, bi } of events) {
    unit.done = bi + 1;
    const count = batch.votes.reduce((a, b) => a + b, 0);
    unit.total += count; contest.total += count; contest.pctIn = contest.total / Math.max(1, total);
    batch.votes.forEach((value, candidate) => { unit.rep[candidate] += value; unit.repT[batch.type][candidate] += value; contest.votes[candidate] += value; });
    const model = modelFor(contest, 4);
    if (firstShare === null && model.callConfidence! >= .90) firstShare = contest.total / total;
    if (batch.t < heldTime) beforeLastConfidence = Math.max(beforeLastConfidence, model.callConfidence ?? 0);
  }
  const early = contest.units.flatMap(unit => unit.batches.filter(batch => batch.type === 0));
  const pair = contest.primary
    ? contest.finalVotes.map((votes, index) => ({ votes, index })).sort((a, b) => b.votes - a.votes).slice(0, 2).map(entry => entry.index)
    : [contest.cands.findIndex(candidate => candidate.party === 'D'), contest.cands.findIndex(candidate => candidate.party === 'R')];
  const earlyDelta = early.reduce((sum, batch) => sum + (batch.votes[pair[0]] ?? 0) - (batch.votes[pair[1]] ?? 0), 0);
  const finalDelta = contest.finalVotes[pair[0]] - contest.finalVotes[pair[1]];
  return { beforeLastConfidence, firstShare, earlyLeaderWrong: Math.sign(earlyDelta) !== Math.sign(finalDelta) };
}

const baseline: unknown[] = [];
for (const [mode, selectedModes] of modes) for (let index = 0; index < 30; index++) {
  const seed = `difficulty-baseline-${mode}-${String(index).padStart(2, '0')}`;
  baseline.push([mode, seed, generateScenario(options(seed, 4, selectedModes))]);
}
if (hash(baseline) !== baselineHash) throw new Error('normal v4 scenarios changed from the origin/main baseline (150 scenarios, 30 seeds x 5 mode sets)');
console.log('normal v4 output hash: 150 scenarios match origin/main e59ac68');

for (const version of [1, 2, 3] as const) {
  const seed = `legacy-difficulty-${version}`;
  const without = generateScenario(options(seed, version, { pres: true, sen: true, hou: true, gov: true }));
  const ignored = generateScenario(options(seed, version, { pres: true, sen: true, hou: true, gov: true }, 'chaos'));
  if (JSON.stringify(without) !== JSON.stringify(ignored)) throw new Error(`v${version} difficulty must be ignored`);
}

const modifierIds = new Set<string>();
const frequency = { calm: { total: 0, high: 0 }, wild: { total: 0, high: 0 }, chaos: { total: 0, high: 0 } };
let mirageCount = 0, mirageReversals = 0, slowCount = 0, slowPremature = 0;
for (const difficulty of ['calm', 'wild', 'chaos'] as const) {
  for (let index = 0; index < 20; index++) {
    const seed = `difficulty-repeat-${difficulty}-${index}`;
    const selectedModes = { pres: true, sen: true, hou: true, gov: true };
    const first = generateScenario(options(seed, 4, selectedModes, difficulty));
    const second = generateScenario(options(seed, 4, selectedModes, difficulty));
    if (JSON.stringify(first) !== JSON.stringify(second)) throw new Error(`${difficulty} scenario did not repeat for ${seed}`);
    const baselineScenario = generateScenario(options(seed, 4, selectedModes));
    const baselineById = new Map(baselineScenario.contests.map(contest => [contest.id, contest]));
    for (const contest of first.contests) {
      if (JSON.stringify(deskView(contest)) !== JSON.stringify(deskView(baselineById.get(contest.id)!))) throw new Error(`${difficulty} truth draws changed desk-visible prior fields for ${seed}/${contest.id}`);
      if (!contest.modifiers?.length) continue;
      if (contest.modifiers.length > 2) throw new Error(`${contest.id} has more than two modifiers`);
      assertBatchInvariant(contest);
      frequency[difficulty].total++;
      if (contest.kind !== 'HOU') frequency[difficulty].high++;
      for (const modifier of contest.modifiers) {
        modifierIds.add(modifier.id);
        if (modifier.id === 'reversing-mirage') { mirageCount++; if (feedBatches(contest).earlyLeaderWrong) mirageReversals++; }
        if (modifier.id === 'slow-awkward-race') { slowCount++; if (feedBatches(contest).beforeLastConfidence >= .90) slowPremature++; }
      }
    }
  }
}
for (const id of ['slow-awkward-race', 'reversing-mirage', 'large-county-mail-dump', 'polls-early-disagree', 'recount-margin', 'central-count-last']) {
  if (!modifierIds.has(id)) throw new Error(`modifier ${id} was not covered by the prior firewall`);
}
if (mirageCount < 5 || mirageReversals / mirageCount < .65) throw new Error(`mirage reversal rate too low (${mirageReversals}/${mirageCount})`);
if (slowCount < 5 || slowPremature) throw new Error(`slow-race model reached .90 before its last batch (${slowPremature}/${slowCount})`);
if (frequency.calm.high / 20 < 1 || frequency.calm.high / 20 > 3) throw new Error('calm high-profile frequency outside target range');
if (frequency.wild.high / 20 < 6) throw new Error('wild must average at least six modified non-House races per night');
if (frequency.chaos.high / 20 < 15) throw new Error('chaos must average at least fifteen modified non-House races per night');
console.log(`frequency over 20 full nights: calm=${frequency.calm.total}/high=${frequency.calm.high}; wild=${frequency.wild.total}/high=${frequency.wild.high}; chaos=${frequency.chaos.total}/high=${frequency.chaos.high}`);
console.log(`mirage early leader reversed: ${mirageReversals}/${mirageCount}; slow reads >=.90 before last batch: ${slowPremature}/${slowCount}`);

const primary = generateScenario({
  ...options('difficulty-primary', 4, { pres: true, sen: false, hou: false }, 'chaos'),
  primary: { version: 3, party: 'D', candidates: ['Avery Lane', 'Jordan Bell', 'Morgan Reed', 'Casey Park'] },
});
if (!primary.modifiers?.length) throw new Error('v4 primary seasons must receive situation modifiers');
for (const contest of primary.contests) if (contest.modifiers?.length) assertBatchInvariant(contest);
console.log('difficulty determinism, v1-v3 isolation, all-id desk-prior firewall, race invariants, and primary modifiers passed');
