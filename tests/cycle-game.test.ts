import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { CycleGame, type CycleSnapshot } from '../src/sim/cycle-game';
import { allocatePrimaryDelegates, primaryStandings } from '../src/sim/primary';
import { generateCycleSeason } from '../src/sim/primary-v5';
import { generateScenario } from '../src/sim/generate';
import type { SetupOptions } from '../src/sim/types';

const makeSetup = (seed: string, parties: ('D' | 'R')[] = ['D', 'R']): SetupOptions => ({
  seed, cycle: { version: 1, parties, newsLevel: 'minimal' },
  modes: { pres: true, sen: false, hou: false }, network: 'Cycle Desk', assist: 'analyst',
  playMode: 'turn', turnMinutes: 10, difficulty: 'normal',
});
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function assertSameContinuation(game: CycleGame, snapshot: CycleSnapshot, action: (cycle: CycleGame) => void): CycleGame {
  const restored = CycleGame.restore(game.setup, snapshot);
  action(game);
  action(restored);
  assert.deepEqual(restored.snapshot(), game.snapshot());
  return restored;
}

const setup = makeSetup('CYCLE-GAME-FULL');
const first = CycleGame.start(setup);
const second = CycleGame.start(setup);
assert.deepEqual(first.season, second.season, 'same setup generates the same cycle season');
assert.deepEqual(first.conventions.map(row => row.party), ['D', 'R'], 'conventions follow D then R display order');
assert.equal(first.primary.tally('PRES').total, first.season.cycleSeason!.pools.D.total, 'cycle tally safely routes the legacy presidential view');

for (const party of ['D', 'R'] as const) {
  const pool = first.season.cycleSeason!.pools[party];
  assert.equal(pool.needed, Math.floor(pool.pledged / 2) + 1, `${party} threshold uses pledged delegates`);
  const standings = primaryStandings(first.primary, party);
  assert.equal(standings.total, pool.total);
  assert.equal(standings.unpledged, pool.unpledged);
  assert.equal(standings.allocated, 0, 'unreported contests do not allocate pledged delegates');
  assert.equal(standings.nominee, null, 'projected delegates cannot clinch a nominee');
  assert.ok(sum(standings.rows.map(row => row.projected)) > 0, 'unreported contests show delegate estimates');
}

first.primary.endTurn({ skipQuiet: true });
const midPrimary = CycleGame.restore(setup, first.snapshot());
first.primary.finishAll();
midPrimary.primary.finishAll();
assert.deepEqual(midPrimary.primary.snapshot(), first.primary.snapshot(), 'primary snapshot resumes deterministically');
assert.equal(first.primaryFinished(), true);
for (const party of ['D', 'R'] as const) {
  const pool = first.season.cycleSeason!.pools[party];
  const projectedContest = first.primary.contests.find(contest => contest.primary?.cycle?.party === party)!;
  projectedContest.model = { ...projectedContest.model!, projectedVotes: projectedContest.cands.map((_, index) => index === 0 ? 1_000_000 : 0) };
  const standings = primaryStandings(first.primary, party);
  assert.equal(standings.complete, true);
  assert.equal(standings.allocated, pool.pledged, `${party} pledged delegates are conserved`);
  assert.equal(standings.rows.reduce((total, row) => total + row.allocated, 0), pool.pledged);
  assert.equal(standings.nominee, standings.rows.find(row => row.allocated >= pool.needed)?.index ?? null);
}

// A player's primary calls score the primary night but do not affect the seeded handoff or November.
const lastPrimary = first.primary.contests[0];
assert.equal(first.primary.call(lastPrimary.id, lastPrimary.winner).ok, true);
const calledSnapshot = first.snapshot();
first.beginConventions();
const atConventions = CycleGame.restore(setup, calledSnapshot);
atConventions.beginConventions();
assert.deepEqual(atConventions.snapshot(), first.snapshot());
assertSameContinuation(first, first.snapshot(), cycle => cycle.nextConvention());
assertSameContinuation(first, first.snapshot(), cycle => cycle.nextConvention());
assert.equal(first.stage, 'recap');

const recapRestore = CycleGame.restore(setup, first.snapshot());
const generalA = first.startGeneral();
const generalB = recapRestore.startGeneral();
assert.deepEqual(generalA.scenario, generalB.scenario, 'restored recap creates the identical general');
assert.equal(generalA.scenario.generationVersion, 5);
for (const party of ['D', 'R'] as const) {
  const nominee = first.nominees()[party]!;
  assert.equal(generalA.scenario.cycle?.nominees[party].name, nominee.candidate.name, `${party} nominee reaches the general`);
  assert.equal(generalA.scenario.contests.find(contest => contest.kind === 'PRES')!.cands.find(candidate => candidate.party === party)!.name, nominee.candidate.name);
}
second.primary.finishAll();
second.beginConventions();
second.nextConvention();
second.nextConvention();
assert.deepEqual(generalA.scenario, second.startGeneral().scenario, 'primary calls do not change the general scenario');

generalA.endTurn({ skipQuiet: true });
const generalRestore = CycleGame.restore(setup, first.snapshot());
generalA.finishAll();
generalRestore.general!.finishAll();
assert.deepEqual(generalRestore.general!.snapshot(), generalA.snapshot(), 'general snapshot resumes deterministically');
first.finish();
generalRestore.finish();
assert.deepEqual(generalRestore.snapshot(), first.snapshot(), 'done-stage restore preserves final cycle state');
assert.equal(first.stage, 'done');
assert.equal(first.score().total, first.score().primary.points + first.score().general!.points);

for (const party of ['D', 'R'] as const) {
  const soloSetup = makeSetup(`CYCLE-GAME-${party}-ONLY`, [party]);
  const solo = CycleGame.start(soloSetup);
  assert.deepEqual(solo.season.cycleSeason!.parties, [party]);
  assert.ok(solo.nominees().D && solo.nominees().R, 'both nominees exist for a one-party cycle general');
  assert.deepEqual(solo.conventions.map(row => row.party), [party]);
  solo.primary.finishAll();
  solo.beginConventions();
  solo.nextConvention();
  assert.equal(solo.stage, 'recap');
  const soloGeneral = solo.startGeneral();
  assert.equal(soloGeneral.scenario.cycle?.nominees.D.name, solo.season.cycleSeason!.handoff.nominees.D.name);
  assert.equal(soloGeneral.scenario.cycle?.nominees.R.name, solo.season.cycleSeason!.handoff.nominees.R.name);
}

// Legacy one-party standings keep the v4 call signature's results.
const legacySetup: SetupOptions = { seed: 'CYCLE-LEGACY-PRIMARY', modes: { pres: true, sen: false, hou: false }, network: 'Legacy', assist: 'analyst', playMode: 'turn', turnMinutes: 10, primary: { version: 3, party: 'D', candidates: ['Alex Morgan', 'Jordan Ellis', 'Morgan Rivera', 'Taylor Brooks'] } };
const legacyScenario = generateScenario({ ...legacySetup, generationVersion: 4 });
const legacyGame = new Game(legacyScenario);
const legacy = primaryStandings(legacyGame);
const contests = legacyGame.contests.filter(contest => contest.primary);
const expectedRows = (contests[0]?.cands ?? []).map((candidate, index) => ({ index, candidate, allocated: 0, projected: 0, votes: 0, wins: 0 }));
for (const contest of contests) {
  const complete = contest.unitsDone === contest.units.length;
  const estimates = !complete && contest.total > 0 && (contest.primary?.version ?? 1) >= 2 ? contest.model?.projectedVotes : undefined;
  const delegates = allocatePrimaryDelegates(estimates ?? contest.votes, contest.primary!);
  expectedRows.forEach((row, index) => { row.votes += contest.votes[index] ?? 0; row[complete ? 'allocated' : 'projected'] += delegates[index] ?? 0; });
  if (complete && contest.total > 0) expectedRows[contest.votes.indexOf(Math.max(...contest.votes))].wins++;
}
assert.deepEqual(legacy, {
  rows: expectedRows, total: legacyScenario.primary!.totalDelegates, needed: legacyScenario.primary!.needed,
  allocated: 0, remaining: legacyScenario.primary!.totalDelegates, nominee: null, complete: false,
});

// The generator always creates both convention handoffs, including for D-only and R-only play.
for (const party of ['D', 'R'] as const) {
  const season = generateCycleSeason({ seed: `CYCLE-HANDOFF-${party}`, parties: [party], network: 'Desk', assist: 'analyst' });
  assert.ok(season.cycleSeason!.handoff.nominees.D.name && season.cycleSeason!.handoff.nominees.R.name);
}

console.log('Cycle game stages, standings, handoff, restore, and legacy primary regression passed.');
