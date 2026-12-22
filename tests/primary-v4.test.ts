import { Game, modelFor } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { allocatePrimaryDelegates, defaultPrimaryOptions } from '../src/sim/primary';
import type { Contest, Scenario, SetupOptions } from '../src/sim/types';

const assert = {
  ok(value: unknown, message: string) { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message: string) {
    if (!Object.is(actual, expected)) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  },
  deepEqual(actual: unknown, expected: unknown, message: string) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message);
  },
};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const options = (seed: string, generationVersion: 3 | 4, candidates = 4, party: 'D' | 'R' = 'D'): SetupOptions => ({
  seed, generationVersion, network: 'Primary V4 Desk', assist: 'rookie', playMode: 'turn', turnMinutes: 60,
  modes: { pres: true, sen: false, hou: false },
  primary: { version: 3, party, candidates: Array.from({ length: candidates }, (_, index) => `Contender ${index + 1}`) },
});

function deskSignature(scenario: Scenario) {
  return {
    generationVersion: scenario.generationVersion,
    primary: scenario.primary,
    env: scenario.env,
    endT: scenario.endT,
    rivals: scenario.rivals,
    contests: scenario.contests.map(contest => ({
      id: contest.id, state: contest.state, closeT: contest.closeT, title: contest.title,
      primary: contest.primary, cands: contest.cands.map(({ id, name, last, party, color }) => ({ id, name, last, party, color })),
      priorState: contest.priorState, preExpect: contest.preExpect, preSd: contest.preSd,
      polls: contest.polls, pollAvg: contest.pollAvg, rating: contest.rating, ratingParty: contest.ratingParty,
      units: contest.units.map(unit => ({
        name: unit.name, fips: unit.fips, expected: unit.expected, plannedBatchCount: unit.plannedBatchCount,
        expShare: unit.expShare, prior: unit.prior, urban: unit.urban, primary: unit.primary,
      })),
    })),
  };
}

function checkFinite(value: unknown, path = 'model'): void {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} must be finite`);
  else if (Array.isArray(value)) value.forEach((entry, index) => checkFinite(entry, `${path}[${index}]`));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([key, entry]) => checkFinite(entry, `${path}.${key}`));
}

const saltedOptions = { ...options('PRIMARY-V4-FIREWALL', 4), labTruthSalt: 'first' };
const first = generateScenario(saltedOptions);
const second = generateScenario({ ...saltedOptions, labTruthSalt: 'second' });
assert.equal(first.generationVersion, 4, 'generation version four selects the primary v4 generator');
assert.ok(first.contests.every(contest => contest.primary?.version === 4 && contest.units.every(unit => unit.primary?.version === 4)), 'all primary contests and counties carry v4 metadata');
assert.deepEqual(deskSignature(first), deskSignature(second), 'truth salts leave every desk-visible primary field unchanged');
assert.ok(first.contests.some((contest, index) => JSON.stringify(contest.finalVotes) !== JSON.stringify(second.contests[index].finalVotes)), 'truth salts change realized primary vote totals');
assert.ok(first.contests.some((contest, index) => JSON.stringify(contest.units.map(unit => unit.batches.map(batch => [batch.t, batch.type]))) !== JSON.stringify(second.contests[index].units.map(unit => unit.batches.map(batch => [batch.t, batch.type])))), 'truth salts change reporting schedules');
assert.ok(first.contests.every(contest => contest.units.every(unit => Math.abs(sum(unit.expShare) - 1) < 1e-12 && unit.expShare[1] > .05)), 'prior vote-type expectations retain a meaningful election-day share');
assert.ok(first.contests.every(contest => contest.exit === null), 'primary v4 does not expose an exit poll generated from realized results');

const candidateModelContest = structuredClone(first.contests[0]);
const before = modelFor(candidateModelContest, 4);
assert.equal(before.p, .3, 'the no-vote decision score starts at the 0.30 floor');
assert.equal(before.reasons?.primary?.projectedDelegates.reduce((total, value) => total + value, 0), candidateModelContest.primary!.delegates, 'initial delegate projections apply the contest allocation rule');
assert.ok(before.reasons?.primary?.delegateViability.every(value => value >= 0 && value <= 1), 'delegate threshold viability is bounded');
candidateModelContest.finalVotes = candidateModelContest.finalVotes.map((_, index) => index === 2 ? 999999999 : 0);
candidateModelContest.winner = 2;
assert.deepEqual(modelFor(candidateModelContest, 4), before, 'primary v4 model never reads final votes or the hidden winner');

const noEarlyCalls = first.contests[0];
assert.ok(noEarlyCalls.primary!.threshold > 0, 'calibration fixture includes delegate thresholds');
const firstBatch = noEarlyCalls.units[0].batches[0];
const visibleContest: Contest = structuredClone(noEarlyCalls);
const visibleUnit = visibleContest.units[0];
visibleUnit.done = 1;
visibleUnit.total = sum(firstBatch.votes);
visibleUnit.rep = [...firstBatch.votes];
visibleUnit.repT[firstBatch.type] = [...firstBatch.votes];
visibleContest.votes = [...firstBatch.votes];
visibleContest.total = visibleUnit.total;
visibleContest.pctIn = visibleContest.total / visibleContest.units.reduce((total, unit) => total + unit.expected, 0);
visibleContest.unitsStarted = 1;
const partial = modelFor(visibleContest, 4);
assert.ok(partial.p < .9, 'the first counted batch cannot immediately produce a high-confidence call');
checkFinite(partial);
for (const unit of visibleContest.units) {
  for (let index = unit.done; index < unit.batches.length; index++) {
    unit.batches[index] = { ...unit.batches[index], t: unit.batches[index].t + 123456, type: ((unit.batches[index].type + 1) % 3) as 0 | 1 | 2, votes: unit.batches[index].votes.map(() => 999999) };
  }
}
assert.deepEqual(modelFor(visibleContest, 4), partial, 'unreleased batch types, times, and votes cannot change a primary v4 forecast');

const earlyContest = structuredClone(first.contests.find(contest => contest.units.some(unit => unit.batches.some(batch => batch.type === 0)))!);
const earlyUnit = earlyContest.units.find(unit => unit.batches.some(batch => batch.type === 0))!;
const earlyBatch = earlyUnit.batches.find(batch => batch.type === 0)!;
earlyUnit.done = 1;
earlyUnit.total = sum(earlyBatch.votes);
earlyUnit.rep = [...earlyBatch.votes];
earlyUnit.repT[0] = [...earlyBatch.votes];
earlyContest.votes = [...earlyBatch.votes];
earlyContest.total = earlyUnit.total;
earlyContest.pctIn = earlyContest.total / earlyContest.units.reduce((total, unit) => total + unit.expected, 0);
earlyContest.unitsStarted = 1;
const earlyModel = modelFor(earlyContest, 4);
assert.ok((earlyModel.reasons?.readingBWeight ?? 0) > 0 && (earlyModel.reasons?.electionDayNeed ?? 0) > 0, 'early-vote readings keep election-day uncertainty active');
assert.ok((earlyModel.reasons?.earlyVoteRisk ?? 0) > 0, 'early-only returns widen uncertainty while election-day reporting is sparse');
checkFinite(earlyModel);

const v4SaveOptions = options('PRIMARY-V4-RESTORE', 4, 4, 'R');
const savedGame = new Game(generateScenario(v4SaveOptions));
savedGame.endTurn({ skipQuiet: true });
const snapshot = JSON.parse(JSON.stringify(savedGame.snapshot()));
const restored = Game.restore(generateScenario({ ...v4SaveOptions, generationVersion: 3 }), snapshot);
assert.deepEqual(restored.snapshot(), savedGame.snapshot(), 'a v4 primary snapshot restores from a v3 setup seed');
const legacyOptions = options('PRIMARY-V3-RESTORE', 3, 4, 'R');
const legacyGame = new Game(generateScenario(legacyOptions));
legacyGame.endTurn({ skipQuiet: true });
assert.deepEqual(Game.restore(generateScenario(legacyOptions), JSON.parse(JSON.stringify(legacyGame.snapshot()))).snapshot(), legacyGame.snapshot(), 'v3 primary snapshots still restore exactly');

type BucketName = '<3' | '3-8' | '8-15' | '15-30' | '30+';
interface CalibrationRace { bucket: BucketName; firstHighPct: number; everCalled: boolean; wrongHigh: boolean; }
const bucketFor = (marginPct: number): BucketName => marginPct < 3 ? '<3' : marginPct < 8 ? '3-8' : marginPct < 15 ? '8-15' : marginPct < 30 ? '15-30' : '30+';
const median = (values: number[]) => {
  if (!values.length) return 1;
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
};
const calibrationRaces: CalibrationRace[] = [];
let seedCount = 0;
let seasonCount = 0;
let readings = 0;
let lowCountCalls = 0;
let dropoutRaces = 0;
for (let seedIndex = 0; seedIndex < 16; seedIndex++) {
  seedCount++;
  for (const party of ['D', 'R'] as const) {
    seasonCount++;
    const scenario = generateScenario({ ...options(`PRIMARY-V4-LIVE-CAL-${seedIndex}`, 4, 4, party), playMode: 'live' });
    const game = new Game(scenario);
    const firstHigh = Array<number>(scenario.contests.length).fill(Number.POSITIVE_INFINITY);
    const wrongHigh = Array<boolean>(scenario.contests.length).fill(false);
    for (let step = 1; step <= 500; step++) {
      game.jumpTo(scenario.endT * step / 500);
      for (let contestIndex = 0; contestIndex < scenario.contests.length; contestIndex++) {
        const contest = scenario.contests[contestIndex];
        const model = contest.model!;
        readings++;
        checkFinite(model);
        const confidence = model.callConfidence ?? model.p;
        if (confidence >= .9) {
          if (contest.pctIn < .1) lowCountCalls++;
          firstHigh[contestIndex] = Math.min(firstHigh[contestIndex], contest.pctIn);
          if (model.winner !== contest.winner) wrongHigh[contestIndex] = true;
        }
      }
    }
    for (let contestIndex = 0; contestIndex < scenario.contests.length; contestIndex++) {
      const contest = scenario.contests[contestIndex];
      assert.equal(contest.unitsDone, contest.units.length, 'every live-mode calibration contest processes its whole reporting schedule');
      const finalTotal = sum(contest.finalVotes);
      const finalOrder = contest.finalVotes.map((_, index) => index).sort((a, b) => contest.finalVotes[b] - contest.finalVotes[a]);
      const marginPct = 100 * (contest.finalVotes[finalOrder[0]] - contest.finalVotes[finalOrder[1]]) / Math.max(1, finalTotal);
      calibrationRaces.push({
        bucket: bucketFor(marginPct), firstHighPct: Number.isFinite(firstHigh[contestIndex]) ? firstHigh[contestIndex] : 1,
        everCalled: Number.isFinite(firstHigh[contestIndex]), wrongHigh: wrongHigh[contestIndex],
      });
      if (contest.finalVotes.filter(value => value === 0).length > 0) dropoutRaces++;
    }
  }
}

const bucketStats = Object.fromEntries((['<3', '3-8', '8-15', '15-30', '30+'] as const).map(bucket => {
  const rows = calibrationRaces.filter(race => race.bucket === bucket);
  const called = rows.filter(race => race.everCalled);
  const wrong = called.filter(race => race.wrongHigh).length;
  return [bucket, {
    contests: rows.length,
    medianFirstPct: Number((100 * median(rows.map(race => race.firstHighPct))).toFixed(1)),
    callableBy50Pct: Number((100 * rows.filter(race => race.firstHighPct <= .5).length / Math.max(1, rows.length)).toFixed(1)),
    wrongLeader: `${wrong}/${called.length}`,
  }];
}));
const wrongHighTotal = calibrationRaces.filter(race => race.everCalled && race.wrongHigh).length;
const reachedHighTotal = calibrationRaces.filter(race => race.everCalled).length;
const closeRaces = calibrationRaces.filter(race => race.bucket === '<3');
const calibrationSummary = { seeds: seedCount, seasons: seasonCount, races: calibrationRaces.length, readings, lowCountCalls, wrongLeader: `${wrongHighTotal}/${reachedHighTotal}`, buckets: bucketStats, dropoutRaces };
console.log(`Primary v4 firewall passed across 2 salts. Live calibration (${seasonCount} four-candidate D/R seasons, 500 readings per season): ${JSON.stringify(calibrationSummary)}`);

assert.equal(seedCount, 16, 'the live calibration scans at least sixteen seeds');
assert.equal(seasonCount, 32, 'the live calibration scans 16 Democratic and 16 Republican four-candidate seasons');
assert.equal(calibrationRaces.length, 1632, 'the live calibration scans every contest in all 32 calendars');
assert.equal(lowCountCalls, 0, 'no live primary reading reaches 0.90 below 10% counted');
assert.ok(wrongHighTotal / Math.max(1, reachedHighTotal) < .02, 'fewer than 2% of live contests reaching 0.90 have the wrong leader');
assert.ok(closeRaces.every(race => race.firstHighPct >= .9), 'contests under a 3 point final margin are not called before 90% counted');
assert.ok(bucketStats['30+'].medianFirstPct <= 35, '30+ point blowouts have median first-call progress at or below 35%');
assert.ok(bucketStats['30+'].callableBy50Pct >= 70, 'at least 70% of 30+ point blowouts are callable by 50% counted');
assert.ok(bucketStats['15-30'].medianFirstPct <= 55, '15-30 point races have median first-call progress at or below 55%');
assert.ok(bucketStats['8-15'].medianFirstPct <= 75, '8-15 point races have median first-call progress at or below 75%');
assert.ok(dropoutRaces > 0, 'truth generation includes late campaign field dropouts');
