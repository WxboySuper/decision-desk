import { modelFor } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest, Difficulty } from '../src/sim/types';

const modes = { pres: true, sen: true, hou: true, gov: true };
const difficulties: Difficulty[] = ['calm', 'normal', 'wild', 'chaos'];
type Stats = { races: number; reached: number; wrong: number; firstShare: number[]; lowReads: number; jumps: number; steps: number };
const empty = (): Stats => ({ races: 0, reached: 0, wrong: 0, firstShare: [], lowReads: 0, jumps: 0, steps: 0 });
const stats: Record<Difficulty, { modified: Stats; unmodified: Stats }> = Object.fromEntries(
  difficulties.map(difficulty => [difficulty, { modified: empty(), unmodified: empty() }]),
) as Record<Difficulty, { modified: Stats; unmodified: Stats }>;
const primaryStats = { modified: empty(), unmodified: empty() };
const primaryByModifier: Record<string, Stats> = {};
const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function scan(contest: Contest, target: Stats): void {
  target.races++;
  const events = contest.units.flatMap((unit, ui) => unit.batches.map((batch, bi) => ({ unit, batch, ui, bi })))
    .sort((a, b) => a.batch.t - b.batch.t || a.ui - b.ui || a.bi - b.bi);
  const total = Math.max(1, contest.finalVotes.reduce((sum, votes) => sum + votes, 0));
  let previousConfidence = 0, firstHigh = false, wrongRace = false;
  for (const { unit, batch, bi } of events) {
    unit.done = bi + 1;
    const batchTotal = batch.votes.reduce((sum, votes) => sum + votes, 0);
    unit.total += batchTotal; contest.total += batchTotal; contest.pctIn = contest.total / total;
    batch.votes.forEach((votes, candidate) => { unit.rep[candidate] += votes; unit.repT[batch.type][candidate] += votes; contest.votes[candidate] += votes; });
    const result = modelFor(contest, 4);
    const confidence = result.callConfidence ?? 0;
    const share = contest.total / total;
    if (confidence >= .90 && share < .10) target.lowReads++;
    if (confidence - previousConfidence >= .30) target.jumps++;
    target.steps++;
    if (confidence >= .90) {
      if (!firstHigh) {
        firstHigh = true; target.reached++; target.firstShare.push(share);
        if (result.winner !== contest.winner) wrongRace = true;
      }
    }
    previousConfidence = confidence;
  }
  if (wrongRace) target.wrong++;
}

const primaryOnly = process.env.DIFFICULTY_PRIMARY_ONLY === '1';
if (!primaryOnly) for (const difficulty of difficulties) for (let seed = 0; seed < 14; seed++) {
  const scenario = generateScenario({
    seed: `difficulty-calibration-v4-${seed}`,
    modes,
    generationVersion: 4,
    network: 'Calibration',
    assist: 'analyst',
    difficulty,
  });
  for (const contest of scenario.contests) {
    const group = contest.modifiers?.length ? stats[difficulty].modified : stats[difficulty].unmodified;
    scan(contest, group);
  }
}

// A 14-night contested primary season checks the same modifier contract on primary models.
for (let seed = 0; seed < 14; seed++) {
  const scenario = generateScenario({
    seed: `difficulty-primary-calibration-${seed}`,
    modes: { pres: true, sen: false, hou: false, gov: false },
    generationVersion: 4,
    network: 'Calibration',
    assist: 'analyst',
    difficulty: 'wild',
    primary: { version: 3, party: 'D', candidates: ['Avery Lane', 'Jordan Bell', 'Morgan Reed', 'Casey Park'] },
  });
  for (const contest of scenario.contests) {
    scan(structuredClone(contest), contest.modifiers?.length ? primaryStats.modified : primaryStats.unmodified);
    for (const modifier of contest.modifiers ?? []) {
      const group = primaryByModifier[modifier.id] ??= empty();
      scan(structuredClone(contest), group);
    }
  }
}

if (!primaryOnly) for (const difficulty of difficulties) {
  for (const label of ['modified', 'unmodified'] as const) {
    const group = stats[difficulty][label];
    const rate = group.wrong / Math.max(1, group.reached);
    const jumpRate = group.jumps / Math.max(1, group.steps);
    if (!group.races) {
      console.log(`${difficulty} ${label}: 0 races (normal has no modifiers)`);
      continue;
    }
    console.log(`${difficulty} ${label}: ${group.races} races; >=.90 wrong=${group.wrong}/${group.reached} (${(100 * rate).toFixed(2)}%); median counted at first >=.90=${(100 * median(group.firstShare)).toFixed(1)}%; >=.90 below 10%=${group.lowReads}; jump rate=${(100 * jumpRate).toFixed(2)}%`);
    if (!group.reached) throw new Error(`${difficulty} ${label} calibration had no >=.90 reads`);
    if (group.lowReads) throw new Error(`${difficulty} ${label} had >=.90 reads below 10% counted`);
    if (difficulty === 'wild' && label === 'modified' && rate >= .03) throw new Error(`wild modified wrong-call rate ${(100 * rate).toFixed(2)}% exceeds 3%`);
  }
}
for (const label of ['modified', 'unmodified'] as const) {
  const group = primaryStats[label];
  const rate = group.wrong / Math.max(1, group.reached);
  console.log(`wild primary ${label}: ${group.races} races; >=.90 wrong=${group.wrong}/${group.reached} (${(100 * rate).toFixed(2)}%); median counted=${(100 * median(group.firstShare)).toFixed(1)}%; >=.90 below 10%=${group.lowReads}; jump rate=${(100 * group.jumps / Math.max(1, group.steps)).toFixed(2)}%`);
  if (!group.races || !group.reached || group.lowReads) throw new Error(`primary ${label} calibration failed`);
  if (label === 'modified' && rate >= .03) throw new Error(`wild primary modified wrong-call rate ${(100 * rate).toFixed(2)}% exceeds 3%`);
}
for (const [id, group] of Object.entries(primaryByModifier)) {
  console.log(`wild primary ${id}: ${group.races} races; >=.90 wrong=${group.wrong}/${group.reached} (${(100 * group.wrong / Math.max(1, group.reached)).toFixed(2)}%); below-10 reads=${group.lowReads}`);
}
