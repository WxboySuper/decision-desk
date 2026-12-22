/// <reference types="node" />

import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { TELEMETRY_SCHEMA_VERSION, TelemetryRecorder, type TelemetryReport } from '../src/sim/telemetry';

function equal<T>(actual: T, expected: T, message = ''): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function ok(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const fixed = { timestamp: '2026-01-01T00:00:00.000Z', buildLabel: 'test' };
const samplePath = 'tests/fixtures/telemetry-sample.json';

function setup(seed: string) {
  return generateScenario({
    seed,
    modes: { pres: true, sen: false, hou: false, gov: false },
    network: 'Lab',
    assist: 'rookie',
    playMode: 'live',
    generationVersion: 3,
  });
}

function play(seed: string, observe = false) {
  const game = new Game(setup(seed));
  const recorder = observe ? new TelemetryRecorder(game, fixed) : undefined;
  recorder?.attach();

  while (!game.isFinished()) {
    game.stepNextBatch();
    for (const contest of game.contests) {
      const ready = contest.model && contest.model.p >= 0.99;
      if (!game.calls.has(contest.id) && game.t >= contest.closeT && ready && contest.total > 0) {
        game.call(contest.id, contest.model!.winner);
      }
    }
  }
  return { game, recorder };
}

function tracked(game: Game) {
  return game.contests.filter(contest =>
    contest.kind === 'PRES' || contest.kind === 'PRES_CD');
}

function flatten(report: TelemetryReport) {
  return report.snapshots.flatMap(snapshot => snapshot.contests.map(contest => ({
    ...contest,
    t: snapshot.t,
  })));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function assertResolution(report: TelemetryReport): number {
  const counts = new Map<string, number[]>();
  for (const snapshot of report.snapshots) {
    for (const contest of snapshot.contests) {
      const times = counts.get(contest.id) ?? [];
      times.push(snapshot.t);
      counts.set(contest.id, times);
    }
  }

  for (const times of counts.values()) {
    for (let index = 1; index < times.length; index++) {
      ok(times[index] >= times[index - 1], 'race readings must have non-decreasing sim time');
    }
  }

  const races = Object.keys(report.reveal!.contests);
  for (const race of races) {
    const readings = flatten(report).filter(reading => reading.id === race);
    equal(readings.at(-1)?.pctIn, 1, `${race} has a final counted reading`);
  }

  const readingCounts = races.map(race => counts.get(race)?.length ?? 0);
  const middle = median(readingCounts);
  ok(middle >= 15, `median race readings should be at least 15, got ${middle}`);

  const shares = flatten(report).map(reading => reading.pctIn);
  ok(shares.some(share => share < 0.05), 'recording includes a first-five-percent reading');
  const buckets = [
    [0, 0.05], [0.05, 0.1], [0.1, 0.25],
    [0.25, 0.5], [0.5, 0.75], [0.75, 1.001],
  ];
  for (const [minimum, maximum] of buckets) {
    ok(shares.some(share => share >= minimum && share < maximum),
      `recording includes a reading in ${minimum}-${maximum}`);
  }
  return middle;
}

function findComputedBucket(report: TelemetryReport): string {
  const readings = flatten(report);
  const selected = readings.filter(reading => reading.pctIn >= 0.75 && reading.pctIn < 1.001);
  const confidence = (reading: typeof selected[number]) =>
    reading.model?.callConfidence ?? reading.model?.p ?? 0;
  const share = (count: number) => selected.length
    ? `${(100 * count / selected.length).toFixed(1)}%` : '0.0%';
  return `| 75-100% | ${share(selected.filter(row => confidence(row) < 0.2).length)}` +
    ` | ${share(selected.filter(row => confidence(row) < 0.5).length)}` +
    ` | ${share(selected.filter(row => confidence(row) >= 0.9).length)}` +
    ` | ${selected.length} |`;
}

function findNinetyPercentSummary(report: TelemetryReport): string {
  const races = new Map<string, ReturnType<typeof flatten>>();
  for (const reading of flatten(report)) {
    const values = races.get(reading.id) ?? [];
    values.push(reading);
    races.set(reading.id, values);
  }

  let wrong = 0;
  let total = 0;
  for (const [id, values] of races) {
    const first = values.find(reading =>
      (reading.model?.callConfidence ?? reading.model?.p ?? 0) >= 0.9);
    if (!first) continue;
    total++;
    if (first.leader !== report.reveal?.contests[id]?.winner) wrong++;
  }
  const share = total ? `${(100 * wrong / total).toFixed(1)}%` : '0.0%';
  return `At the first 90% reading, ${wrong}/${total} races were led by the wrong candidate (${share}).`;
}

function assertNoRevealLeak(report: TelemetryReport): void {
  const forbidden = new Set([
    'finalVotes', 'winner', 'nat', 'pollBias', 'exitBias',
    'earlyShift', 'archetype', 'headline',
  ]);
  const scanKeys = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(scanKeys);
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        ok(!forbidden.has(key), `hidden key ${key} leaked`);
        scanKeys(child);
      }
    }
  };

  scanKeys(report.snapshots);
  scanKeys(report.events);
  const history = JSON.stringify({ snapshots: report.snapshots, events: report.events });
  ok(!history.includes('finalVotes'), 'final vote key leaked into pre-reveal history');
  for (const result of Object.values(report.reveal!.contests)) {
    ok(!history.includes(JSON.stringify(result.finalVotes)), 'final vote array leaked into history');
  }
}

function assertAnalyzer(report: TelemetryReport, text: string): void {
  const headings = [
    '## 1. Setup summary',
    '## 2. Confidence vs counted share',
    '## 3. Confidence crossings',
    '## 4. Player calls',
    '## 5. Leader changes',
    '## 6. Calibration',
    '## 7. Your marks and notes vs the model',
  ];
  for (const heading of headings) ok(text.includes(heading), `missing section ${heading}`);
  ok(text.includes(String(report.setup.seed)), 'analysis includes sample seed');
  ok(text.includes(findComputedBucket(report)), 'analysis includes fixture-derived bucket values');
  ok(text.includes(findNinetyPercentSummary(report)), 'analysis includes fixture-derived 90% error rate');
  ok(text.includes('| almost (on) | 1 | 0.89 | minutes to call 1 min; call correct 1/1;'),
    'almost summary includes fixture count, confidence, elapsed call time and outcome');
  ok(text.includes('| long (on) | 1 | 1.00 | final margin 43.91 pts; count finished 2079 min after polls opened (1863 min after you marked it) |'),
    'long summary includes fixture count, margin and finish time');
  ok(text.includes('| doubt (on) | 2 | 0.95 | confirmed 1, unconfirmed 1, other or unknown 0 |'),
    'doubt summary distinguishes confirmed and unconfirmed doubts');
  ok(text.includes('| close (on) | 2 | 0.74 | counted margin -4.00 pts; leader changes after mark: total 3 (avg 1.5 per race); final margin 4.96 pts; stayed close 1, pulled away 1; called 2/2, minutes after mark 1229, call correct 2/2 |'),
    'close summary includes count, confidence, counted and final margins, leader changes, and later calls');
  ok(text.includes('| PRES-WI | -6.57 pts | 2 | 0.20 pts | stayed close | 2374 min | yes |'),
    'close detail reports the close finish and leader changes after its mark');
  ok(text.includes('| PRES_CD-ME-2 | -1.44 pts | 1 | 9.73 pts | pulled away | 83 min | yes |'),
    'close detail reports a race that pulled away');
  const decisionSection = text.slice(text.indexOf('## 7. Your marks and notes vs the model'));
  ok(decisionSection.includes('Check whether the late county batch is still outstanding.'),
    'note text is present in the decision section');
  ok(decisionSection.includes('note deleted: Compare the next update with the current county split.'),
    'deleted note row shows the deleted note text');
  ok(decisionSection.includes('+3h19m (Tue 9:19 PM)'), 'timeline includes elapsed and election clock time');
  ok(!text.slice(0, text.indexOf('## 7. Your marks and notes vs the model'))
    .includes('Check whether the late county batch is still outstanding.'),
  'note text does not appear before section 7');
}

function assertExactEvents(game: Game, report: TelemetryReport, calls: number, retractions: number) {
  const trackedRivalCalls = tracked(game).reduce((total, contest) =>
    total + contest.rivalCalls.filter(Boolean).length, 0);
  const count = (kind: string) => report.events.filter(event => event.kind === kind).length;
  equal(count('playerCall'), calls, 'exact player-call event count');
  equal(count('retract'), retractions, 'exact retraction event count');
  equal(count('rivalCall'), trackedRivalCalls, 'exact rival-call event count');

  const playerEvents = report.events.filter(event => event.kind === 'playerCall');
  const rivalEvents = report.events.filter(event => event.kind === 'rivalCall');
  ok(playerEvents.every(event => typeof event.model === 'object' && typeof event.pctIn === 'number'),
    'player calls include model values and counted share');
  ok(rivalEvents.every(event => typeof event.model === 'object' &&
    typeof event.confidenceAtCall === 'number'), 'rival calls include call-time model values');
}

const plain = play('telemetry-observer-seed');
const observed = play('telemetry-observer-seed', true);
equal(observed.game.snapshot(), plain.game.snapshot(), 'recorder observer purity');

const first = play('telemetry-determinism-seed', true).recorder!.finalize();
const second = play('telemetry-determinism-seed', true).recorder!.finalize();
equal(JSON.stringify(first), JSON.stringify(second), 'fixed-time telemetry determinism');

const isolated = play('telemetry-isolation-seed', true).recorder!.finalize();
assertNoRevealLeak(isolated);
ok(Object.values(isolated.reveal!.contests).every(contest =>
  Array.isArray(contest.finalVotes)), 'finalize includes final vote totals');

const full = play('telemetry-resolution-seed', true);
const fullReport = full.recorder!.finalize();
const fullSize = new TextEncoder().encode(JSON.stringify(fullReport)).length;
ok(fullSize < 2.5 * 1024 * 1024, `president report exceeds size cap: ${fullSize}`);
const medianReadings = assertResolution(fullReport);
console.log(`president-only report size: ${fullSize} bytes`);
console.log(`median readings per tracked race: ${medianReadings}`);

const sampleText = await readFile(samplePath, 'utf8');
const sample = JSON.parse(sampleText) as TelemetryReport;
equal(sample.schema, TELEMETRY_SCHEMA_VERSION, 'fixture schema version');
ok(sample.snapshots.length > 0, 'fixture contains readings');
ok(sample.reveal, 'fixture contains its reveal');

const tempDirectory = await mkdtemp(join(tmpdir(), 'telemetry-test-'));
try {
  const markdownPath = join(tempDirectory, 'report.md');
  const jsonPath = join(tempDirectory, 'report.json');
  const htmlPath = join(tempDirectory, 'report.html');
  const output = execFileSync(process.execPath, [
    'node_modules/tsx/dist/cli.mjs',
    'scripts/analyze-telemetry.ts',
    samplePath,
    '--out', markdownPath,
    '--json', jsonPath,
    '--html', htmlPath,
  ], { encoding: 'utf8' });
  assertAnalyzer(sample, output);
  ok((await readFile(markdownPath, 'utf8')).includes('## 6. Calibration'),
    'Markdown output is written');
  const jsonOutput = JSON.parse(await readFile(jsonPath, 'utf8')) as Array<TelemetryReport & {
    analysis: { decisionSection: {
      almost: unknown[];
      long: unknown[];
      doubt: unknown[];
      close: Array<{
        race: string;
        countedMarginPts: number | null;
        leaderChanges: number;
        finalMarginPts: number | null;
        finalStatus: string | null;
        minutesToCall: number | null;
        callCorrect: boolean | null;
      }>;
      otherMarks: Array<{ mark: string }>;
      waiting: Array<{ nextChangeMinutes: number | null }>;
      races: Array<{ id: string; timeline: Array<Record<string, unknown>> }>;
    } };
  }>;
  equal(jsonOutput[0].schema, 1, 'JSON output retains its report array');
  equal(jsonOutput[0].analysis.decisionSection.almost.length, 1, 'JSON includes decision section analysis');
  equal(jsonOutput[0].analysis.decisionSection.long.length, 1, 'JSON includes long mark analysis');
  equal(jsonOutput[0].analysis.decisionSection.doubt.length, 2, 'JSON includes doubt analysis');
  equal(jsonOutput[0].analysis.decisionSection.close.length, 2, 'JSON includes two active close marks');
  const stayedClose = jsonOutput[0].analysis.decisionSection.close.find(row => row.finalStatus === 'stayed close')!;
  equal(stayedClose.race, 'PRES-WI', 'fixture includes a close finish with a later counted-leader change');
  equal(stayedClose.countedMarginPts, -6.5651, 'close counted margin comes from the mark-time snapshot');
  equal(stayedClose.leaderChanges, 2, 'close mark counts only leader changes after the mark until finish');
  equal(stayedClose.finalMarginPts, 0.19576034839786455, 'close analysis includes the final margin');
  equal(stayedClose.minutesToCall, 2374, 'close analysis reports minutes from mark to player call');
  equal(stayedClose.callCorrect, true, 'close analysis reports player-call correctness');
  const pulledAway = jsonOutput[0].analysis.decisionSection.close.find(row => row.finalStatus === 'pulled away')!;
  equal(pulledAway.race, 'PRES_CD-ME-2', 'fixture includes a close race that pulled away');
  equal(pulledAway.countedMarginPts, -1.443, 'pulled-away mark uses its nearest prior counted margin');
  equal(pulledAway.leaderChanges, 1, 'pulled-away close row counts later leader changes');
  equal(pulledAway.finalMarginPts, 9.728461264336328, 'pulled-away close row reports final margin');
  equal(pulledAway.minutesToCall, 83, 'pulled-away close row reports call timing');
  equal(pulledAway.callCorrect, true, 'pulled-away close row reports call correctness');
  const waitingEvent = sample.events.find(event => event.kind === 'ui' && event.name === 'mark' &&
    (event as unknown as { data?: { mark?: string } }).data?.mark === 'waiting') as unknown as
    { t: number; data: { contestId: string; confidence: number; leader: string } };
  const earlierSnapshots = sample.snapshots.filter(snapshot => snapshot.t < waitingEvent.t);
  const insertedBoundary = earlierSnapshots.at(-1)!;
  ok(sample.snapshots.some(snapshot => snapshot.t > earlierSnapshots.at(-2)!.t &&
    snapshot.t === insertedBoundary.t && snapshot.t < waitingEvent.t),
  'fixture has a snapshot between the previous snapshot and the waiting mark');
  const waitingRows = flatten(sample).filter(row => row.id === waitingEvent.data.contestId)
    .sort((a, b) => a.t - b.t);
  const waitingParty = waitingEvent.data.leader.match(/\(([A-Z])\)\s*$/)?.[1];
  const trueNextChange = waitingRows.find(row => row.t > waitingEvent.t && (
    row.leaderParty !== waitingParty || Math.abs(
      (row.model?.callConfidence ?? row.model?.p ?? 0) - waitingEvent.data.confidence,
    ) >= 0.15
  ));
  ok(trueNextChange, 'fixture waiting mark has a later counted change');
  const expectedWaitingMinutes = Math.max(0, Math.ceil(trueNextChange.t - waitingEvent.t));
  equal(jsonOutput[0].analysis.decisionSection.waiting[0].nextChangeMinutes, expectedWaitingMinutes,
    'waiting time uses the first change strictly after the mark');
  ok(expectedWaitingMinutes > 0, 'waiting time does not count a snapshot at or before the mark');

  const decisionRaces = jsonOutput[0].analysis.decisionSection.races;
  const timelineRows = decisionRaces.flatMap(race => race.timeline)
    .filter(line => typeof line.event === 'string');
  ok(timelineRows.every(line => typeof line.leader !== 'string' || !/^\d+$/.test(line.leader)),
    'timeline leader labels never print a bare candidate index');

  const namedPath = join(tempDirectory, 'named-sample.json');
  const namedJsonPath = join(tempDirectory, 'named-output.json');
  await writeFile(namedPath, JSON.stringify({
    ...sample,
    setup: { ...sample.setup, presidentialCandidates: { D: 'Dana Silva', R: 'Riley Chen' } },
  }));
  execFileSync(process.execPath, [
    'node_modules/tsx/dist/cli.mjs', 'scripts/analyze-telemetry.ts', namedPath,
    '--json', namedJsonPath,
  ], { encoding: 'utf8' });
  const namedJson = JSON.parse(await readFile(namedJsonPath, 'utf8')) as Array<TelemetryReport & {
    analysis: { decisionSection: { races: Array<{ timeline: Array<Record<string, unknown>> }> } };
  }>;
  const namedLeaders = namedJson[0].analysis.decisionSection.races.flatMap(race => race.timeline)
    .map(line => line.leader).filter((leader): leader is string => typeof leader === 'string' && leader !== 'n/a');
  ok(namedLeaders.length > 0 && namedLeaders.every(leader => /^([DR]) (Silva|Chen)$/.test(leader)),
    'named reports use party plus last name for mark, call and final leader rows');
  ok((await readFile(htmlPath, 'utf8')).includes('<svg'), 'HTML contains inline charts');
  console.log(output.slice(0, 1200));

  const uiEvents = sample.events.filter(event => event.kind === 'ui') as Array<{
    name?: string;
    data?: { mark?: string; on?: boolean; noteId?: string };
  }>;
  equal(uiEvents.filter(event => event.name === 'mark' && event.data?.on !== false).length, 7,
    'fixture has seven active mark actions, including two close marks');
  equal(uiEvents.filter(event => event.name === 'mark' && event.data?.on === false).length, 2,
    'fixture has long and close off toggles');
  ok(timelineRows.some(line => line.event === 'close off'), 'timeline shows the close off toggle');
  equal(uiEvents.filter(event => event.name === 'note').length, 2, 'fixture has two note additions');
  equal(uiEvents.filter(event => event.name === 'note-delete').length, 1, 'fixture has a note deletion');
  const almostEvent = uiEvents.find(event => event.name === 'mark' && event.data?.mark === 'almost')!;
  const almostCall = sample.reveal!.playerCalls.find(call => call.contestId === 'PRES-IN')!;
  equal(almostCall.t - (sample.events.find(event => event === almostEvent)?.t ?? 0), 1,
    'fixture almost mark is one minute before the player call');

  const markOnlyPath = join(tempDirectory, 'mark-only.json');
  const emptyPath = join(tempDirectory, 'no-ui.json');
  const futurePath = join(tempDirectory, 'future-mark.json');
  const futureJsonPath = join(tempDirectory, 'future-mark-output.json');
  const markOnly = { ...sample, events: sample.events.filter(event => event === almostEvent) };
  const futureMark = { ...sample, events: sample.events.map(event => event === almostEvent
    ? { ...event, data: { ...almostEvent.data, mark: 'future-kind' } } : event) };
  const noUi = { ...sample, events: sample.events.filter(event => event.kind !== 'ui') };
  await writeFile(markOnlyPath, JSON.stringify(markOnly));
  await writeFile(futurePath, JSON.stringify(futureMark));
  await writeFile(emptyPath, JSON.stringify(noUi));
  const markOnlyOutput = execFileSync(process.execPath, [
    'node_modules/tsx/dist/cli.mjs', 'scripts/analyze-telemetry.ts', markOnlyPath,
  ], { encoding: 'utf8' });
  ok(markOnlyOutput.includes('| long (on) | 0 | n/a | final margin n/a pts; count finished n/a min after polls opened (n/a min after you marked it) |'),
    'empty mark categories show zero n and n/a instead of dividing by zero');
  ok(markOnlyOutput.includes('leader changes after mark: n/a (avg n/a per race)'),
    'empty close category keeps leader-change total and average at n/a');
  const futureOutput = execFileSync(process.execPath, [
    'node_modules/tsx/dist/cli.mjs', 'scripts/analyze-telemetry.ts', futurePath, '--json', futureJsonPath,
  ], { encoding: 'utf8' });
  ok(futureOutput.includes('future-kind on'), 'unknown future mark kind appears in the timeline');
  const futureJson = JSON.parse(await readFile(futureJsonPath, 'utf8')) as Array<{
    analysis: { decisionSection: { otherMarks: Array<{ mark: string }> } };
  }>;
  equal(futureJson[0].analysis.decisionSection.otherMarks.length, 1,
    'unknown future mark kind is counted without crashing');
  equal(futureJson[0].analysis.decisionSection.otherMarks[0].mark, 'future-kind',
    'other marks analysis retains the future kind label');
  const noUiOutput = execFileSync(process.execPath, [
    'node_modules/tsx/dist/cli.mjs', 'scripts/analyze-telemetry.ts', emptyPath,
  ], { encoding: 'utf8' });
  ok(noUiOutput.includes('No marks or notes were recorded.'), 'report without UI events has the empty section line');
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}

const eventGame = new Game(setup('telemetry-events-seed'));
const eventRecorder = new TelemetryRecorder(eventGame, fixed);
eventRecorder.attach();
let successfulCalls = 0;
let successfulRetractions = 0;
let retractedOnce = false;

while (!eventGame.isFinished()) {
  eventGame.stepNextBatch();
  for (const contest of eventGame.contests) {
    if (eventGame.calls.has(contest.id) || eventGame.t < contest.closeT || !contest.total) continue;
    const result = eventGame.call(contest.id, contest.model?.winner ?? 0);
    if (!result.ok) continue;
    successfulCalls++;
    if (!retractedOnce) {
      retractedOnce = true;
      eventGame.retract(contest.id);
      successfulRetractions++;
    }
  }
}

const eventReport = eventRecorder.finalize();
assertExactEvents(eventGame, eventReport, successfulCalls, successfulRetractions);
eventRecorder.detach();

const modifierScenario = generateScenario({
  seed: 'telemetry-modifiers', generationVersion: 4, difficulty: 'chaos',
  modes: { pres: true, sen: false, hou: false, gov: false },
  network: 'Lab', assist: 'rookie', playMode: 'live',
});
const modifierReport = new TelemetryRecorder(new Game(modifierScenario), fixed).finalize();
const activeModifierCount = modifierScenario.modifiers?.length ?? 0;
equal(modifierReport.setup.difficulty, 'chaos', 'telemetry records v4 difficulty');
equal(modifierReport.reveal?.scenario.modifiers.night.length, activeModifierCount, 'post-night summary includes all active nightly modifiers');
equal(Object.keys(modifierReport.reveal?.scenario.modifiers.contests ?? {}).length, activeModifierCount,
  'post-night report includes modifiers by contest');
console.log('telemetry tests passed');
