import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { TelemetryRecorder } from '../src/sim/telemetry';

const defaultOutput = resolve(
  fileURLToPath(new URL('../tests/fixtures/telemetry-sample.json', import.meta.url)),
);
const outputPath = process.argv[2] ? resolve(process.argv[2]) : defaultOutput;
const scenario = generateScenario({
  seed: 'telemetry-sample-seed',
  modes: { pres: true, sen: false, hou: false, gov: false },
  network: 'Lab',
  assist: 'rookie',
  playMode: 'live',
  generationVersion: 3,
});
const game = new Game(scenario);
const recorder = new TelemetryRecorder(game, {
  buildLabel: 'sample',
  timestamp: '2026-01-01T00:00:00.000Z',
});
recorder.attach();

while (!game.isFinished()) {
  game.stepNextBatch();
  for (const contest of game.contests) {
    if (game.calls.has(contest.id) || game.t < contest.closeT || !contest.total) continue;
    if ((contest.model?.p ?? 0) >= 0.99) game.call(contest.id, contest.model!.winner);
  }
}

const report = recorder.finalize();
const readings = report.snapshots.flatMap(snapshot => snapshot.contests.map(contest => ({
  ...contest,
  t: snapshot.t,
})));
const byRace = new Map<string, typeof readings>();
for (const reading of readings) {
  const rows = byRace.get(reading.id) ?? [];
  rows.push(reading);
  byRace.set(reading.id, rows);
}
const contests = new Map(game.contests.map(contest => [contest.id, contest]));
const events: Array<{ t: number; kind: 'ui'; name: string; data: Record<string, unknown> }> = [];

function chooseReading(predicate: (reading: typeof readings[number]) => boolean) {
  const candidates = readings.filter(predicate);
  if (!candidates.length) throw new Error('Sample seed did not produce a required telemetry reading');
  return candidates[Math.floor(candidates.length / 2)];
}

function eventData(reading: typeof readings[number]) {
  const contest = contests.get(reading.id)!;
  const candidate = reading.leader === null ? null : contest.cands[reading.leader];
  return {
    contestId: reading.id,
    pctIn: reading.pctIn,
    confidence: reading.model?.callConfidence ?? reading.model?.p ?? null,
    leader: candidate ? `${candidate.name} (${candidate.party})` : null,
  };
}

function mark(reading: typeof readings[number], kind: string, on: boolean, t = reading.t) {
  events.push({ t, kind: 'ui', name: 'mark', data: { ...eventData(reading), mark: kind, on } });
}

const calledRace = report.reveal!.playerCalls.find(call => !call.retracted &&
  (byRace.get(call.contestId)?.some(reading => reading.t < call.t)));
if (!calledRace) throw new Error('Sample seed did not produce a player call for almost mark');
const almostReading = [...byRace.get(calledRace.contestId)!]
  .filter(reading => reading.t < calledRace.t).at(-1)!;
mark(almostReading, 'almost', true);

const longReading = chooseReading(reading => reading.pctIn >= 0.25 && reading.pctIn < 0.75);
mark(longReading, 'long', true);
const longFinal = byRace.get(longReading.id)!.find(reading => reading.pctIn === 1)!;
mark(longFinal, 'long', false, longFinal.t);

const waitingReading = chooseReading(reading => reading.pctIn >= 0.05 && reading.pctIn < 0.4 &&
  (byRace.get(reading.id)?.some(next => next.t > reading.t)));
const waitingMarkTime = waitingReading.t + 0.5;
const betweenTime = waitingReading.t + 0.25;
const waitingContestReading = {
  id: waitingReading.id,
  total: waitingReading.total,
  pctIn: waitingReading.pctIn,
  countedMarginPts: waitingReading.countedMarginPts,
  leader: waitingReading.leader,
  leaderParty: waitingReading.leaderParty,
  model: waitingReading.model,
};
const betweenSnapshot = { t: betweenTime, contests: [waitingContestReading] };
const insertionIndex = report.snapshots.findIndex(snapshot => snapshot.t > betweenTime);
if (insertionIndex < 0) report.snapshots.push(betweenSnapshot);
else report.snapshots.splice(insertionIndex, 0, betweenSnapshot);
mark(waitingReading, 'waiting', true, waitingMarkTime);

const unconfirmedReading = chooseReading(reading => reading.model !== null &&
  (reading.model.callConfidence ?? reading.model.p) >= 0.9 &&
  reading.leader === report.reveal!.contests[reading.id]?.winner);
mark(unconfirmedReading, 'doubt', true);
const confirmedReading = chooseReading(reading => reading.leader !== null &&
  reading.leader !== report.reveal!.contests[reading.id]?.winner);
mark(confirmedReading, 'doubt', true);

const closeStayedReading = chooseReading(reading => {
  const truth = report.reveal!.contests[reading.id];
  if (!truth || Math.abs(truth.finalMarginPts) > 2 || reading.leader === null) return false;
  return (byRace.get(reading.id) ?? []).some(next => next.t > reading.t &&
    next.pctIn <= 1 && next.leader !== null && next.leader !== reading.leader);
});
mark(closeStayedReading, 'close', true);
const closePulledReading = chooseReading(reading => {
  const truth = report.reveal!.contests[reading.id];
  return truth !== undefined && Math.abs(truth.finalMarginPts) > 2 && reading.id !== closeStayedReading.id &&
    reading.pctIn >= 0.05 && reading.pctIn < 0.4 && reading.leader !== null;
});
mark(closePulledReading, 'close', true);
const closeStayedFinish = byRace.get(closeStayedReading.id)!.find(reading => reading.pctIn === 1)!;
mark(closeStayedFinish, 'close', false, closeStayedFinish.t);

const noteReading = waitingReading;
const noteBase = eventData(noteReading);
events.push({ t: noteReading.t, kind: 'ui', name: 'note', data: {
  ...noteBase, noteId: 'sample-note-kept', text: 'Check whether the late county batch is still outstanding.',
} });
events.push({ t: noteReading.t + 1, kind: 'ui', name: 'note', data: {
  ...noteBase, noteId: 'sample-note-deleted', text: 'Compare the next update with the current county split.',
} });
events.push({ t: noteReading.t + 2, kind: 'ui', name: 'note-delete', data: {
  contestId: noteReading.id, noteId: 'sample-note-deleted',
} });

report.events.push(...events);
report.events.sort((a, b) => a.t - b.t);
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Wrote ${outputPath}`);
