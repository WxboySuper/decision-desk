import assert from 'node:assert/strict';
import { initCampaign, pollOffsets, stepCampaign, supportOffsets, visibleEvents } from '../src/sim/cycle-dynamics';
import type { CampaignEvent, CampaignState } from '../src/sim/cycle-dynamics';

function next(seed: string, state: CampaignState, clusterIndex: number, shares: number[], allocatedPct = .12) {
  const candidates = state.candidates.length;
  const pool = 2000, allocatedTotal = Math.round(pool * allocatedPct), weights = shares.map(share => 100 * share / Math.max(1, shares.reduce((a, b) => a + b, 0)));
  const delegates = weights.map(weight => Math.round(allocatedTotal * weight / 100));
  return stepCampaign(seed, state, {
    clusterIndex, date: `2028-02-${String(clusterIndex + 1).padStart(2, '0')}`,
    names: Array.from({ length: candidates }, (_, i) => `Name ${i}`),
    results: { sharePct: shares, wins: shares.map((_, i) => Number(i === shares.indexOf(Math.max(...shares)))), delegates: shares.map(() => 0) },
    standings: { delegates, needed: 1000, remaining: Math.max(0, pool - allocatedTotal) },
  });
}

function run(seed: string, sharesByRound: number[][]): { state: CampaignState; events: CampaignEvent[] } {
  let state = initCampaign(seed, 'D', sharesByRound[0].length);
  const events: CampaignEvent[] = [];
  sharesByRound.forEach((shares, index) => {
    const result = next(seed, state, index, shares, Math.min(.9, (index + 1) * .08));
    state = result.state;
    events.push(...result.events);
  });
  return { state, events };
}

const starter = initCampaign('stable-seed', 'D', 4);
assert.deepEqual(initCampaign('stable-seed', 'D', 4), starter, 'initial state is deterministic');
assert.throws(() => initCampaign('x', 'R', 1), RangeError);
assert.deepEqual(run('same', Array.from({ length: 10 }, () => [55, 25, 15, 5])), run('same', Array.from({ length: 10 }, () => [55, 25, 15, 5])), 'campaign steps replay exactly');

const initialSupport = supportOffsets(starter);
const initialPolls = pollOffsets(starter);
assert.deepEqual(initialSupport, supportOffsets(starter));
assert(initialPolls.every(Number.isFinite));
const improved = next('momentum-seed', { party: 'R', candidates: starter.candidates.map((candidate, i) => ({ ...candidate, momentum: 0, pollShift: 0 })) }, 0, [68, 18, 9, 5], .08);
assert(improved.state.candidates[0].momentum > 0, 'beating expectations raises momentum');
assert(Number.isFinite(pollOffsets(improved.state)[0]));

const highNews: CampaignEvent[] = [
  { date: 'a', party: 'D', kind: 'dropout', candidate: 2, text: 'drop', core: true },
  { date: 'a', party: 'D', kind: 'endorsement', candidate: 2, target: 0, text: 'endorsement', core: true },
  { date: 'a', party: 'D', kind: 'momentum', candidate: 0, text: 'momentum', core: true },
  { date: 'a', party: 'D', kind: 'debate', candidate: 0, text: 'flavor', core: false },
];
const beforeFilter = JSON.stringify(starter);
assert.deepEqual(visibleEvents(highNews, 'minimal').map(event => event.kind), ['dropout', 'endorsement']);
assert.equal(visibleEvents(highNews, 'normal').length, 3);
assert.equal(visibleEvents(highNews, 'rich').length, 4);
visibleEvents(highNews, 'minimal').forEach(event => { event.text = 'changed copy'; });
assert.equal(JSON.stringify(starter), beforeFilter, 'filtering news never mutates campaign state');

const seedOutcomes = new Set<string>();
const activeCounts: number[] = [];
const dropoutRounds = new Set<number>();
const endorsementTargets = new Set<number>();
for (let seedIndex = 0; seedIndex < 200; seedIndex++) {
  const seed = `cycle-${seedIndex}`;
  let state = initCampaign(seed, 'R', 6);
  const record = { candidates: state.candidates.map(() => [] as number[]), events: [] as CampaignEvent[] };
  for (let round = 0; round < 12; round++) {
    const shares = [38, 26, 17, 10, 5, 4].map((value, index) => Math.max(1, value * (0.7 + ((seedIndex * 7 + round * 3 + index * 5) % 11) / 18)));
    const result = next(seed, state, round, shares, Math.min(.92, (round + 1) * .085));
    state = result.state;
    record.events.push(...result.events);
    record.candidates.forEach((values, i) => values.push(Number(state.candidates[i].active)));
    state.candidates.forEach(candidate => {
      assert(Number.isFinite(candidate.momentum) && Number.isFinite(candidate.pollShift) && Number.isFinite(candidate.money));
    });
    const count = state.candidates.filter(candidate => candidate.active).length;
    assert(count >= 1, 'at least one candidate stays active');
    const allocated = (round + 1) * .085;
    const leaderClinch = state.candidates[0].active && Math.round(2000 * Math.min(.92, allocated) * state.candidates.length) >= 1e9;
    if (allocated < .4 && !leaderClinch) assert(count >= 2, 'field cannot fall to one before 40% allocation');
  }
  const drops = record.events.filter(event => event.kind === 'dropout');
  drops.forEach(event => dropoutRounds.add(Number(event.date.slice(-2))));
  record.events.filter(event => event.kind === 'endorsement' && event.target !== undefined)
    .forEach(event => endorsementTargets.add(event.target!));
  activeCounts.push(state.candidates.filter(candidate => candidate.active).length);
  seedOutcomes.add(JSON.stringify({ alive: state.candidates.map(candidate => candidate.active), drops: drops.map(event => event.candidate) }));
}
assert(seedOutcomes.size > 20, 'dropout timing and survivors vary across seeds');
assert(dropoutRounds.size > 1, 'dropout timing varies');
assert(endorsementTargets.size > 1, 'endorsement targets vary');
assert(activeCounts.filter(count => count < 6).length > 100, 'most long trailing-field runs consolidate');
assert(new Set(activeCounts).size > 1, 'not every seed has the same dropout count');
console.log('cycle-dynamics: deterministic, realistic momentum/dropout behavior, news filtering, and 200-seed variability passed');
