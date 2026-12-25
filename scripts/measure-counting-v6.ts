import { generateScenario } from '../src/sim/generate';
import type { Contest, SetupOptions } from '../src/sim/types';

export const OPENING_STATES = ['IN', 'KY', 'GA', 'VA', 'OH'] as const;
const SEEDS = Array.from({ length: 30 }, (_, index) => `counting-v6-${String(index).padStart(2, '0')}`);

type Metrics = { t50: number; firstCounty: string; earlyTilt: number };
function metrics(contest: Contest): Metrics {
  const batches = contest.units.flatMap((unit, unitIndex) => unit.batches.map(batch => ({ ...batch, unitIndex })))
    .sort((a, b) => a.t - b.t || a.unitIndex - b.unitIndex);
  const total = batches.reduce((sum, batch) => sum + batch.votes.reduce((a, b) => a + b, 0), 0);
  let counted = 0, t50 = batches.at(-1)?.t ?? contest.closeT;
  for (const batch of batches) {
    counted += batch.votes.reduce((a, b) => a + b, 0);
    if (counted >= total / 2) { t50 = batch.t - contest.closeT; break; }
  }
  const first = contest.units.map((unit, unitIndex) => ({ unitIndex, time: Math.min(...unit.batches.map(batch => batch.t)) }))
    .sort((a, b) => a.time - b.time || a.unitIndex - b.unitIndex)[0];
  const all = contest.cands.map((_, index) => batches.reduce((sum, batch) => sum + batch.votes[index], 0));
  const early = contest.cands.map((_, index) => batches.filter(batch => batch.type === 0).reduce((sum, batch) => sum + batch.votes[index], 0));
  const margin = (votes: number[]) => (votes[0] - votes[1]) / Math.max(1, votes.reduce((sum, value) => sum + value, 0)) * 100;
  return { t50, firstCounty: contest.units[first.unitIndex]?.name ?? '', earlyTilt: margin(early) - margin(all) };
}

const avg = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const sd = (values: number[]) => Math.sqrt(avg(values.map(value => (value - avg(values)) ** 2)));
export function measure(generationVersion: 5 | 6) {
  const samples = Object.fromEntries(OPENING_STATES.map(state => [state, [] as Metrics[]])) as Record<(typeof OPENING_STATES)[number], Metrics[]>;
  for (const seed of SEEDS) {
    const options: SetupOptions = { seed, generationVersion, modes: { pres: true, sen: false, hou: false, gov: false }, network: 'Measurement', assist: 'analyst' };
    const scenario = generateScenario(options);
    for (const state of OPENING_STATES) {
      const contest = scenario.contests.find(item => item.kind === 'PRES' && item.state === state);
      if (contest) samples[state].push(metrics(contest));
    }
  }
  return samples;
}

export function measurementTable() {
  const before = measure(5), after = measure(6);
  const rows: string[] = ['| State | v5/v6 time-to-50 CV (30 nights) | v5/v6 first counties (30 nights) | v5/v6 early-tilt range | v5 distinct stories (2/5/10) | v6 distinct stories (2/5/10) |', '|---|---:|---:|---:|---:|---:|'];
  for (const state of OPENING_STATES) {
    const a = before[state], b = after[state];
    const cv = (items: Metrics[]) => (sd(items.map(item => item.t50)) / avg(items.map(item => item.t50))).toFixed(2);
    const order = (items: Metrics[]) => new Set(items.map(item => item.firstCounty)).size;
    const tiltRange = (items: Metrics[]) => Math.max(...items.map(item => item.earlyTilt)) - Math.min(...items.map(item => item.earlyTilt));
    const stories = (items: Metrics[]) => [2, 5, 10].map(size => new Set(items.slice(0, size).map(item => Math.round(item.t50 / 30))).size).join(' / ');
    rows.push(`| ${state} | ${cv(a)} / ${cv(b)} | ${order(a)} / ${order(b)} | ${tiltRange(a).toFixed(1)} / ${tiltRange(b).toFixed(1)} pp | ${stories(a)} | ${stories(b)} |`);
  }
  return rows.join('\n');
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/scripts/measure-counting-v6.ts')) console.log(measurementTable());
