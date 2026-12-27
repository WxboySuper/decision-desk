import { modelFor } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';

// #30: how often a 90% read is wrong on the nights players get now, split by race type.
export type Calibration = { races: number; reached: number; wrong: number; early: number };

function scan(contest: Contest, version: number, into: Calibration) {
  into.races++;
  const events = contest.units.flatMap((unit, ui) => unit.batches.map((batch, bi) => ({ unit, batch, ui, bi })))
    .sort((a, b) => a.batch.t - b.batch.t || a.ui - b.ui || a.bi - b.bi);
  const total = Math.max(1, contest.finalVotes.reduce((a, b) => a + b, 0));
  for (const { unit, batch, bi } of events) {
    unit.done = bi + 1;
    const votes = batch.votes.reduce((a, b) => a + b, 0);
    unit.total += votes; contest.total += votes; contest.pctIn = contest.total / total;
    batch.votes.forEach((v, i) => { unit.rep[i] += v; unit.repT[batch.type][i] += v; contest.votes[i] += v; });
    const read = modelFor(contest, version);
    if ((read.callConfidence ?? 0) >= .9) {
      into.reached++;
      if (contest.total / total < .1) into.early++;
      if (read.winner !== contest.winner) into.wrong++;
      return;
    }
  }
}

export function measureCalibration(version: number, nights: number, prefix = 'calibration') {
  const out: Record<string, Calibration> = {};
  for (let night = 0; night < nights; night++) {
    for (const primary of [false, true]) {
      const scenario = generateScenario({
        seed: `${prefix}-${night}`, generationVersion: version as 7, network: 'Calibration', assist: 'analyst',
        modes: primary ? { pres: true, sen: false, hou: false, gov: false } : { pres: true, sen: true, hou: true, gov: true },
        ...(primary ? { primary: { version: 3 as const, party: 'D' as const, candidates: ['Avery Lane', 'Jordan Bell', 'Morgan Reed', 'Casey Park'] } } : { houseGeographyVersion: 3 as const }),
      });
      for (const contest of scenario.contests) {
        const key = primary ? 'PRIMARY' : contest.kind;
        scan(contest, version, out[key] ??= { races: 0, reached: 0, wrong: 0, early: 0 });
      }
    }
  }
  return out;
}

if (process.argv[1]?.endsWith('measure-calibration.ts')) {
  const [version = 7, nights = 5, prefix] = process.argv.slice(2);
  console.log(`generation ${version}, ${nights} nights`);
  console.table(measureCalibration(Number(version), Number(nights), prefix));
}
