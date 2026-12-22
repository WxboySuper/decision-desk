import assert from 'node:assert/strict';
import { CycleGame } from '../src/sim/cycle-game';
import { Game } from '../src/sim/engine';
import type { SetupOptions } from '../src/sim/types';

const setup: SetupOptions = {
  seed: 'CYCLE-OBSERVER-E3',
  cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'minimal' },
  modes: { pres: true, sen: false, hou: false },
  network: 'Cycle Desk', assist: 'analyst', playMode: 'live',
};
const observedSetup: SetupOptions = { ...setup, observer: { reckless: false } };

function finishPrimary(cycle: CycleGame, fromIndex?: number) {
  cycle.primary.finishAll();
  assert.equal(cycle.primaryFinished(), true);
  return cycle.primary.observerEvents(fromIndex).events;
}

const ordinary = CycleGame.start(setup);
const observed = CycleGame.start(observedSetup);
const { observer: _observer, ...observedSeason } = structuredClone(observed.season);
assert.deepEqual(observedSeason, ordinary.season, 'observer setup changes only the cycle season observer field');
assert.equal(observed.primary.scenario.playMode, 'live', 'observer cycle uses the live clock');
assert.ok(observed.season.observer?.station.name, 'cycle season gets a seeded observer station');

const runToScenario = structuredClone(observed.season);
const runToContest = runToScenario.contests.find(contest => contest.primary?.cycle?.party === 'D')!;
runToScenario.contests = [runToContest];
runToScenario.endT = Math.max(...runToContest.units.flatMap(unit => unit.batches.map(batch => batch.t)));
const runToGame = new Game(runToScenario);
let runToSteps = 0;
while (!runToGame.isFinished() && runToSteps++ < 10_000) {
  const before = runToGame.t;
  runToGame.runTo(Number.MAX_SAFE_INTEGER);
  assert.ok(runToGame.t > before || runToGame.isFinished(), 'observer runTo advances through pending calls');
}
assert.equal(runToGame.isFinished(), true, 'observer runTo finishes a primary contest after desk calls');
assert.ok(runToGame.deskCallFor(runToContest.id), 'runTo records the final primary desk call');

const initialEvents = observed.primary.observerEvents();
assert.equal(initialEvents.events.length, 0);
observed.primary.runTo(1800);
const prefix = observed.primary.observerEvents();
const midPrimarySave = observed.snapshot();
const resumed = CycleGame.restore(observedSetup, midPrimarySave);
const remaining = finishPrimary(observed);
const firstEvents = [...prefix.events, ...remaining];
const cycleContests = observed.primary.contests;
const deskCalls = cycleContests.map(contest => observed.primary.deskCallFor(contest.id));
assert.ok(deskCalls.every(Boolean), 'the desk calls every primary contest');
for (const party of ['D', 'R'] as const) {
  const partyContests = cycleContests.filter(contest => contest.primary?.cycle?.party === party);
  const partyCalls = firstEvents.filter(event => event.kind === 'deskCall' && partyContests.some(contest => contest.id === event.contestId));
  assert.equal(partyCalls.length, partyContests.length, `${party} has a desk call for every contest`);
  assert.ok(partyContests.length > 0, `${party} has primary contests`);
}
const completedCalls = cycleContests.map(contest => observed.primary.deskCallFor(contest.id)!);
const correctCalls = completedCalls.filter((call, index) => call.cand === cycleContests[index].winner).length;
assert.ok(correctCalls >= Math.ceil(cycleContests.length * 0.6), `desk is right on most primary contests (${correctCalls}/${cycleContests.length})`);
assert.equal(firstEvents.filter(event => event.kind === 'pollsClosing').every(event => event.weight > 0), true, 'primary polls-closing events use delegate weight');
const announced = (observed.primary.snapshot() as unknown as { cycleNomineesAnnounced: Partial<Record<'D' | 'R', number>> }).cycleNomineesAnnounced;
for (const party of ['D', 'R'] as const) assert.ok(Number.isInteger(announced[party]), `${party} nominee announcement is recorded`);

const restoredRemaining = finishPrimary(resumed);
assert.deepEqual(restoredRemaining, remaining, 'restoring mid-primary reproduces the remaining observer log');
const repeated = CycleGame.start(observedSetup);
const repeatedEvents = finishPrimary(repeated, 0);
assert.deepEqual(firstEvents, repeatedEvents, 'same cycle seed repeats all observer events');

observed.beginConventions();
observed.nextConvention();
observed.nextConvention();
assert.equal(observed.stage, 'recap');
const general = observed.startGeneral();
assert.equal(general.scenario.observer?.station.name, observed.season.observer?.station.name, 'general keeps the primary station');
general.finishAll();
assert.ok(general.observerEvents(0).events.some(event => event.kind === 'deskCall'), 'the desk calls contests on general election night');
assert.equal(observed.score().observer, true, 'cycle score identifies observer mode');
assert.equal(observed.score().total, 0, 'observer cycle scores no points');
observed.finish();

console.log('Cycle observer primary, restore, conventions, and general tests passed.');
