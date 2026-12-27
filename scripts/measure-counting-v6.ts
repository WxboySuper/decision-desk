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
export function measure(generationVersion: 5 | 6 | 7, seeds: readonly string[] = SEEDS) {
  const samples = Object.fromEntries(OPENING_STATES.map(state => [state, [] as Metrics[]])) as Record<(typeof OPENING_STATES)[number], Metrics[]>;
  for (const seed of seeds) {
    const options: SetupOptions = { seed, generationVersion, modes: { pres: true, sen: false, hou: false, gov: false }, network: 'Measurement', assist: 'analyst' };
    const scenario = generateScenario(options);
    for (const state of OPENING_STATES) {
      const contest = scenario.contests.find(item => item.kind === 'PRES' && item.state === state);
      if (contest) samples[state].push(metrics(contest));
    }
  }
  return samples;
}

export function rollingMetrics(items: Metrics[], size: 2 | 5 | 10) {
  return items.slice(size - 1).map((_, start) => {
    const run = items.slice(start, start + size);
    const times = run.map(item => item.t50);
    const tilts = run.map(item => item.earlyTilt);
    return {
      cv: sd(times) / avg(times),
      firstCounties: new Set(run.map(item => item.firstCounty)).size,
      tiltRange: Math.max(...tilts) - Math.min(...tilts),
      stories: new Set(times.map(time => Math.round(time / 30))).size,
    };
  });
}

function range(values: number[], digits = 0) {
  return [Math.min(...values), Math.max(...values)].map(value => value.toFixed(digits)).join(' to ');
}

export function measurementTable(before = measure(5), after = measure(6), latest = measure(7)) {
  const rows = [
    'Ranges cover all consecutive runs in 30 fixed nights. Stories group times to 50% by the nearest half hour.',
    '',
    '| State | Version | Nights | Time to 50% CV | Distinct first counties | Early tilt spread (pp) | Stories | Runs with CV >= 0.35 | Five-night runs with >= 3 stories |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ];
  for (const state of OPENING_STATES) {
    for (const size of [2, 5, 10] as const) {
      for (const [version, sample] of [['v5', before], ['v6', after], ['v7', latest]] as const) {
        const runs = rollingMetrics(sample[state], size);
        const passes = (count: number) => count + '/' + runs.length;
        const cells = [
          state, version, size,
          range(runs.map(run => run.cv), 2),
          range(runs.map(run => run.firstCounties)),
          range(runs.map(run => run.tiltRange), 1),
          range(runs.map(run => run.stories)),
          passes(runs.filter(run => run.cv >= .35).length),
          size === 5 ? passes(runs.filter(run => run.stories >= 3).length) : 'n/a',
        ];
        rows.push('| ' + cells.join(' | ') + ' |');
      }
    }
  }
  return rows.join('\n');
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/scripts/measure-counting-v6.ts')) console.log(measurementTable());
