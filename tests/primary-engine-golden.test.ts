import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game } from '../src/sim/engine';
import { CycleGame } from '../src/sim/cycle-game';
import { generateScenario } from '../src/sim/generate';
import { cyclePartyStandings, primaryStandings } from '../src/sim/primary';
import type { Scenario, SetupOptions } from '../src/sim/types';

/**
 * Golden parity harness for the primary-election engine.
 *
 * The same deterministic scenarios are replayed and serialized at two kinds of checkpoints:
 * - clock checkpoints: full `game.snapshot()` JSON hashed every N sim minutes (the interval is per scenario class);
 * - batch checkpoints: a compact but complete mutable-state fingerprint hashed at every distinct batch/close time,
 *   folded into one rolling chain, plus a full snapshot and standings digest at the end.
 *
 * The expected hashes live in tests/fixtures/primary-engine-golden.json. Run with UPDATE_GOLDEN=1 only when
 * intentionally regenerating the fixture from a known-good base commit.
 */

const GOLDEN_PATH = fileURLToPath(new URL('./fixtures/primary-engine-golden.json', import.meta.url));
const SEEDS = ['GOLDEN-ALPHA', 'GOLDEN-BETA', 'GOLDEN-GAMMA'] as const;
const PRIMARY_CANDIDATES = ['Alex Morgan', 'Jordan Ellis', 'Morgan Rivera', 'Taylor Brooks'];

type Json = Record<string, unknown>;

const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function finalDigest(game: Game, extra: Json = {}): Json {
  return {
    snapshot: sha(game.snapshot()),
    score: sha(game.score()),
    networkStandings: sha(game.standings()),
    tally: sha({ pres: game.tally('PRES'), sen: game.tally('SEN'), hou: game.tally('HOU') }),
    ...extra,
  };
}

/** Compact serialization of every piece of mutable game state that affects subsequent output. */
function batchFingerprint(game: Game): string {
  const raw = game as any;
  const log = raw.observerLog;
  const core = {
    t: raw.t, ptr: raw.eventPtr, turn: raw.turn, rngDraws: raw.rngDraws, alertSeq: raw.alertSeq, version: raw.version,
    closedTimes: [...raw.closedTimes], countdownSent: [...raw.countdownSent],
    calls: [...raw.calls.values()], retracted: raw.retractedCalls,
    tooClose: [...raw.tooCloseCalls.values()],
    rivalTooClose: raw.rivalTooCloseCalls.map((calls: Map<string, unknown>) => [...calls.values()]),
    alerts: raw.alerts.map((a: any) => [a.id, a.t, a.kind, a.major, a.text, a.contestId]),
    nominations: [raw.primaryNomineeAnnounced, raw.cycleNomineesAnnounced],
    starred: [...raw.starred], autoPause: raw.autoPause, lastTurn: raw.lastTurn,
    pendingRemote: [raw.pendingRemoteForReport, raw.pendingRemoteTooClose], rivalVerdicts: [...raw.rivalVerdicts],
    contests: raw.contests.map((c: any) => [
      c.votes, c.total, c.unitsStarted, c.unitsDone, c.pctIn,
      c.model, c.hist.length, c.hist.length ? c.hist[c.hist.length - 1] : null, c.dirty, c.started,
      c.rivalCalls, c.rivalPending, c.readyAlerted, c.firstAlerted,
      c.drops ? [c.drops.length, c.drops.length ? c.drops[c.drops.length - 1] : null] : null,
    ]),
    observer: log ? {
      events: [log.events?.length ?? 0, log.events?.[log.events.length - 1] ?? null],
      cursor: raw.observerCursor, calls: [...raw.deskCalls], pending: [...raw.deskPending], rngDraws: raw.deskRngDraws,
    } : null,
  };
  return sha(core);
}

function driveTo(game: Game, target: number): void {
  let guard = 0;
  while (game.t < target && !game.isFinished() && guard++ < 100_000) {
    const before = game.t;
    game.runTo(target);
    if (game.t <= before) break;
  }
}

function finishToEnd(game: Game): void {
  let guard = 0;
  while (!game.isFinished() && guard++ < 100_000) {
    const before = game.t;
    game.runTo(Number.MAX_SAFE_INTEGER);
    if (game.t <= before) break;
  }
  if (!game.isFinished()) game.finishAll();
  assert.equal(game.isFinished(), true, `game did not finish (seed ${game.scenario.seed})`);
}

function clockCheckpoints(game: Game, interval: number, maxT: number): Json {
  const checkpoints: Json = { start: sha(game.snapshot()) };
  const end = Math.ceil(Math.max(maxT, game.t) / interval) * interval;
  for (let target = (Math.floor(game.t / interval) + 1) * interval; target <= end; target += interval) {
    if (game.isFinished()) break;
    driveTo(game, target);
    checkpoints[String(target)] = sha(game.snapshot());
  }
  finishToEnd(game);
  return checkpoints;
}

function scenarioTimes(scenario: Scenario, extra: number[] = []): number[] {
  const times = new Set<number>(extra);
  for (const contest of scenario.contests) {
    times.add(contest.closeT);
    for (const unit of contest.units) for (const batch of unit.batches) times.add(batch.t);
  }
  return [...times].sort((a, b) => a - b);
}

function batchChain(game: Game, times: number[]): { count: number; chain: string } {
  const hash = createHash('sha256');
  let count = 0;
  const emit = (time: number) => {
    hash.update(`${time}:${batchFingerprint(game)}\n`);
    count++;
  };
  emit(game.t);
  const start = game.t;
  for (const time of [...new Set(times)].filter(t => t > start).sort((a, b) => a - b)) {
    driveTo(game, time);
    emit(time);
  }
  return { count, chain: hash.digest('hex') };
}

function busiestWindow(times: number[], width: number): { from: number; to: number; times: number[] } {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  let best = { from: sorted[0] ?? 0, to: (sorted[0] ?? 0) + width, count: 0 };
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i];
    let j = i;
    while (j < sorted.length && sorted[j] <= from + width) j++;
    if (j - i > best.count) best = { from, to: from + width, count: j - i };
  }
  return { from: best.from, to: best.to, times: sorted.filter(t => t > best.from && t <= best.to) };
}

const runs: Json = {};
const timings: Record<string, number> = {};
const categoryTimings: Record<string, number> = {};
function timed<T>(name: string, fn: () => T): T {
  const started = Date.now();
  const result = fn();
  categoryTimings[name] = Date.now() - started;
  return result;
}

const generalSetup = (seed: string, generationVersion: 1 | 2 | 3 | 4 | 5, extra: Json = {}): SetupOptions => ({
  seed, network: 'Golden Desk', assist: 'analyst', playMode: 'live',
  modes: { pres: true, sen: true, hou: true, gov: true },
  generationVersion, houseGeographyVersion: generationVersion === 5 ? 2 : 1,
  ...extra,
} as SetupOptions);

function addClockRun(name: string, setup: SetupOptions, interval: number, primary: 'legacy' | 'cycle' | null = null): void {
  const started = Date.now();
  const scenario = generateScenario(setup);
  const game = new Game(scenario);
  const clock = clockCheckpoints(game, interval, scenario.endT);
  const extra: Json = {};
  if (primary === 'legacy' && game.scenario.primary) extra.primaryStandings = sha(primaryStandings(game));
  if (primary === 'cycle') {
    const parties = game.scenario.cycleSeason?.parties ?? [];
    extra.primaryStandings = sha(Object.fromEntries(parties.map(party => [party, primaryStandings(game, party)])));
    extra.cyclePartyStandings = sha(cyclePartyStandings(game));
  }
  runs[name] = { kind: 'clock', interval, clock, final: finalDigest(game, extra) };
  timings[name] = Date.now() - started;
}

function addCycleRun(name: string, setup: SetupOptions, primaryInterval: number, generalInterval: number): void {
  const started = Date.now();
  const cycle = CycleGame.start(setup);
  const parties = cycle.season.cycleSeason?.parties ?? [];
  const primaryClock = clockCheckpoints(cycle.primary, primaryInterval, cycle.season.endT);
  const primaryExtra: Json = {
    primaryStandings: sha(Object.fromEntries(parties.map(party => [party, primaryStandings(cycle.primary, party)]))),
    cyclePartyStandings: sha(cyclePartyStandings(cycle.primary)),
  };
  const primaryFinal = finalDigest(cycle.primary, primaryExtra);
  const stages: Json = { primaries: sha(cycle.snapshot()) };
  cycle.beginConventions();
  stages.convention = sha(cycle.snapshot());
  while (cycle.stage === 'convention') cycle.nextConvention();
  assert.equal(cycle.stage, 'recap');
  stages.recap = sha(cycle.snapshot());
  const general = cycle.startGeneral();
  const generalClock = clockCheckpoints(general, generalInterval, general.scenario.endT);
  stages.general = sha(cycle.snapshot());
  const generalFinal = finalDigest(general);
  cycle.finish();
  runs[name] = {
    kind: 'cycle', primaryInterval, generalInterval, primaryClock, generalClock, stages,
    final: { cycle: sha(cycle.snapshot()), score: sha(cycle.score()), primary: primaryFinal, general: generalFinal },
  };
  timings[name] = Date.now() - started;
}

function addBatchRun(name: string, game: Game, times: number[], meta: Json = {}, primary: 'legacy' | 'cycle' | null = null): void {
  const started = Date.now();
  const chain = batchChain(game, times);
  finishToEnd(game);
  const extra: Json = {};
  if (primary === 'legacy' && game.scenario.primary) extra.primaryStandings = sha(primaryStandings(game));
  if (primary === 'cycle') {
    const parties = game.scenario.cycleSeason?.parties ?? [];
    extra.primaryStandings = sha(Object.fromEntries(parties.map(party => [party, primaryStandings(game, party)])));
    extra.cyclePartyStandings = sha(cyclePartyStandings(game));
  }
  runs[name] = { kind: 'batch', ...meta, ...chain, final: finalDigest(game, extra) };
  timings[name] = Date.now() - started;
}

function legacyPrimarySetup(seed: string, generationVersion: 1 | 2 | 3 | 4 | 5, primaryVersion: 1 | 2 | 3, party: 'D' | 'R' = 'D', extra: Json = {}): SetupOptions {
  return {
    seed, network: 'Golden Desk', assist: 'analyst', playMode: 'live',
    modes: { pres: true, sen: false, hou: false },
    generationVersion, houseGeographyVersion: generationVersion === 5 ? 2 : 1,
    primary: { version: primaryVersion, party, candidates: PRIMARY_CANDIDATES },
    ...extra,
  } as SetupOptions;
}

function cycleSetup(seed: string, extra: Json = {}): SetupOptions {
  return {
    seed, network: 'Golden Desk', assist: 'analyst', playMode: 'live',
    modes: { pres: true, sen: true, hou: true, gov: false },
    generationVersion: 5, houseGeographyVersion: 2,
    cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    ...extra,
  } as SetupOptions;
}

// --- General-election nights: every generation version, solo and observer ---
timed('general', () => {
  for (const version of [1, 2, 3, 4, 5] as const) {
    const setup = generalSetup(SEEDS[0], version);
    addClockRun(`general/solo/gen${version}/${SEEDS[0]}`, setup, version <= 3 ? 2880 : 240);
  }
  addClockRun(`general/solo/gen5/${SEEDS[1]}`, generalSetup(SEEDS[1], 5), 240);
  addClockRun(`general/observer/gen5/${SEEDS[0]}`, generalSetup(SEEDS[0], 5, { observer: { reckless: false } }), 240);
});

// --- Legacy primary seasons: primary v1-v3, generation versions 1-5, both parties ---
timed('legacy-primary', () => {
  for (const version of [1, 2, 3, 4, 5] as const) {
    addClockRun(`legacy-primary/pv3/gen${version}/${SEEDS[0]}`, legacyPrimarySetup(SEEDS[0], version, 3), 8640, 'legacy');
  }
  addClockRun(`legacy-primary/pv3/gen5/${SEEDS[1]}`, legacyPrimarySetup(SEEDS[1], 5, 3), 8640, 'legacy');
  addClockRun(`legacy-primary/pv3/gen3/${SEEDS[1]}`, legacyPrimarySetup(SEEDS[1], 3, 3), 8640, 'legacy');
  addClockRun(`legacy-primary/pv3/gen5/R/${SEEDS[0]}`, legacyPrimarySetup(SEEDS[0], 5, 3, 'R'), 8640, 'legacy');
  addClockRun(`legacy-primary/pv1/gen3/${SEEDS[0]}`, legacyPrimarySetup(SEEDS[0], 3, 1), 8640, 'legacy');
  addClockRun(`legacy-primary/pv2/gen5/${SEEDS[0]}`, legacyPrimarySetup(SEEDS[0], 5, 2), 8640, 'legacy');
});

// --- Full election cycles, including conventions, recap and the general night ---
timed('cycle', () => {
  addCycleRun(`cycle/live/D+R/${SEEDS[0]}`, cycleSetup(SEEDS[0]), 8640, 240);
  addCycleRun(`cycle/turn/D+R/${SEEDS[1]}`, cycleSetup(SEEDS[1], { playMode: 'turn', turnMinutes: 10 }), 8640, 240);
});

// --- Every-batch-time streaming checkpoints ---
timed('batch', () => {
  {
    const scenario = generateScenario(legacyPrimarySetup(SEEDS[0], 5, 3));
    addBatchRun(`batch/legacy-primary/gen5/pv3/${SEEDS[0]}`, new Game(scenario), scenarioTimes(scenario), { type: 'full-season' }, 'legacy');
  }
  {
    const scenario = generateScenario(generalSetup(SEEDS[0], 5));
    const all = scenarioTimes(scenario);
    const window = busiestWindow(all.filter(t => t > 0), 180);
    const game = new Game(scenario);
    driveTo(game, window.from);
    addBatchRun(`batch/general/gen5/solo/${SEEDS[0]}`, game, window.times, { type: 'window', window: [window.from, window.to] });
  }
  {
    const cycle = CycleGame.start(cycleSetup(SEEDS[0]));
    const scenario = cycle.season;
    const all = scenarioTimes(scenario);
    const window = busiestWindow(all.filter(t => t > 0), 180);
    driveTo(cycle.primary, window.from);
    addBatchRun(`batch/cycle/window/${SEEDS[0]}`, cycle.primary, window.times, { type: 'window', window: [window.from, window.to] }, 'cycle');
  }
});

const result = { format: 1, runs };
const totalCheckpoints = Object.values(runs).reduce<number>((total, run: any) => {
  if (run.kind === 'batch') return total + run.count;
  let count = Object.keys(run.clock ?? {}).length;
  if (run.primaryClock) count += Object.keys(run.primaryClock).length + Object.keys(run.generalClock).length + Object.keys(run.stages).length;
  return total + count;
}, 0);

if (process.env.UPDATE_GOLDEN === '1') {
  writeFileSync(GOLDEN_PATH, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(`Wrote golden fixture ${GOLDEN_PATH}`);
} else {
  const expected = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as typeof result;
  assert.equal(result.format, expected.format, 'golden fixture format');
  assert.deepEqual(Object.keys(expected.runs), Object.keys(result.runs), 'golden fixture scenario list changed');
  for (const [name, run] of Object.entries(result.runs)) {
    const wanted = expected.runs[name];
    if (JSON.stringify(run) !== JSON.stringify(wanted)) {
      if (run && wanted && typeof run === 'object' && typeof wanted === 'object') {
        const keys = new Set([...Object.keys(run), ...Object.keys(wanted)]);
        for (const key of keys) {
          if (JSON.stringify((run as Json)[key]) !== JSON.stringify((wanted as Json)[key])) {
            const a = (run as Json)[key], b = (wanted as Json)[key];
            if (a && b && typeof a === 'object' && typeof b === 'object') {
              const subkeys = new Set([...Object.keys(a), ...Object.keys(b)]);
              const changed = [...subkeys].filter(sub => JSON.stringify((a as Json)[sub]) !== JSON.stringify((b as Json)[sub]));
              throw new Error(`Golden state changed in ${name}.${key}: ${changed.slice(0, 8).join(', ')}`);
            }
            throw new Error(`Golden state changed in ${name}.${key}`);
          }
        }
      }
      throw new Error(`Golden state changed in ${name}`);
    }
  }
}

const clockRuns = Object.values(runs).filter((run: any) => run.kind === 'clock').length;
const cycleRuns = Object.values(runs).filter((run: any) => run.kind === 'cycle').length;
const batchRuns = Object.values(runs).filter((run: any) => run.kind === 'batch').length;
const slowest = Object.entries(categoryTimings).sort((a, b) => b[1] - a[1]).map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}s`).join(', ');
console.log(`Primary engine golden parity passed: ${Object.keys(runs).length} scenarios (${clockRuns} clock, ${cycleRuns} cycle, ${batchRuns} batch-time), ${totalCheckpoints} checkpoints; seeds ${SEEDS.join(', ')}; generations 1-5; primary v1-v3 and cycle v5 [${slowest}]`);
if (process.env.DEBUG_GOLDEN === '1') {
  for (const [name, ms] of Object.entries(timings).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${name}: ${(ms / 1000).toFixed(1)}s`);
}
