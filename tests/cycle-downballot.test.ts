import assert from 'node:assert/strict';
import { downBallotScoreWeight, generateDownBallotPrimaries, listDownBallotPrimaries, resolveDownBallotNominees, seededDownBallotFieldSize } from '../src/sim/cycle-downballot';
import { generateCycleCalendar } from '../src/sim/cycle-calendar';
import { CycleGame } from '../src/sim/cycle-game';
import { applyCycleHandoff } from '../src/sim/cycle-handoff';
import { generateScenario } from '../src/sim/generate';
import { generateCycleSeason } from '../src/sim/primary-v5';
import type { SetupOptions } from '../src/sim/types';

const setup: SetupOptions = {
  seed: 'downballot-test', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, generationVersion: 5,
  houseGeographyVersion: 2, difficulty: 'normal', network: 'Test Desk', assist: 'analyst', playMode: 'turn', turnMinutes: 10,
  modes: { pres: true, sen: true, hou: true, gov: true },
};

const cycle = generateCycleSeason({ seed: setup.seed, parties: ['D', 'R'], network: setup.network, assist: setup.assist, playMode: setup.playMode, turnMinutes: setup.turnMinutes, setup });
const db = cycle.cycleSeason!.downBallot!;
assert.ok(db.contests.length > 0, 'enabled chambers generate primary contests');
assert.deepEqual(listDownBallotPrimaries(cycle, { party: 'D', kind: 'SEN' }), db.contests.filter(contest => contest.primary?.downBallotParty === 'D' && contest.kind === 'SEN'));
assert.equal(seededDownBallotFieldSize('repeatable', 'HOU', 'CA', 'R', false), seededDownBallotFieldSize('repeatable', 'HOU', 'CA', 'R', false));

const incumbentFields = Array.from({ length: 200 }, (_, i) => seededDownBallotFieldSize(`incumbent-${i}`, 'SEN', 'TX', 'D', true));
const unopposedShare = incumbentFields.filter(size => size === 1).length / incumbentFields.length;
assert.ok(unopposedShare >= .75 && unopposedShare <= .95, `85% incumbent share is plausible across 200 seeds, got ${unopposedShare}`);
for (let i = 0; i < 200; i++) assert.ok(seededDownBallotFieldSize(`open-${i}`, 'HOU', 'CA', 'R', false) >= 2 && seededDownBallotFieldSize(`open-${i}`, 'HOU', 'CA', 'R', false) <= 5);

for (const contest of db.contests) {
  assert.ok(contest.primary?.downBallot);
  assert.equal(contest.primary.date, cycle.cycleSeason!.calendar.slots.find(slot => slot.state === contest.state)?.date);
  const presidentialSlot = cycle.contests.find(candidate => candidate.kind === 'PRES' && candidate.state === contest.state && candidate.primary?.cycle?.party === contest.primary?.downBallotParty);
  assert.equal(contest.closeT, presidentialSlot?.closeT, 'down-ballot races close with the same state slot');
  assert.ok(contest.cands.length >= 1 && contest.cands.length <= 5);
  if (contest.open) assert.ok(contest.cands.length >= 2);
  if (!contest.open && contest.cands.some(candidate => candidate.incumbent)) assert.ok(contest.cands.length === 1 || contest.cands.length === 2);
  assert.equal(new Set(contest.cands.map(candidate => candidate.name.toLowerCase())).size, contest.cands.length);
  assert.ok(contest.cands.every(candidate => candidate.party === contest.primary!.downBallotParty));
  assert.ok(contest.priorState.every(value => Number.isFinite(value)));
}
assert.ok(db.contests.some(contest => contest.cands.some(candidate => candidate.incumbent) && !contest.cands[contest.winner].incumbent), 'some incumbents lose their primary');
assert.equal(downBallotScoreWeight({ kind: 'SEN', primary: { downBallot: true, date: '', delegates: 0, allocation: 'proportional', threshold: 0 } }), .5);
assert.equal(downBallotScoreWeight({ kind: 'GOV', primary: { downBallot: true, date: '', delegates: 0, allocation: 'proportional', threshold: 0 } }), .5);
assert.equal(downBallotScoreWeight({ kind: 'HOU', primary: { downBallot: true, date: '', delegates: 0, allocation: 'proportional', threshold: 0 } }), .25);
assert.equal(resolveDownBallotNominees(db.contests, db.autoNominees)[Object.keys(db.nominees)[0]]?.D !== undefined, true);

const off = generateDownBallotPrimaries({ seed: setup.seed, parties: ['D', 'R'], modes: { pres: true, sen: false, hou: false, gov: false }, setup, calendar: cycle.cycleSeason!.calendar });
assert.equal(off.contests.length, 0);
const senateSetup = { ...setup, modes: { pres: true, sen: true, hou: false, gov: false } };
const truthA = generateDownBallotPrimaries({ seed: setup.seed, truthSalt: 'truth-a', parties: ['D', 'R'], modes: senateSetup.modes, setup: senateSetup });
const truthB = generateDownBallotPrimaries({ seed: setup.seed, truthSalt: 'truth-b', parties: ['D', 'R'], modes: senateSetup.modes, setup: senateSetup });
const publicFields = (contests: typeof truthA.contests) => contests.map(contest => ({ cands: contest.cands, priorState: contest.priorState, polls: contest.polls, pollAvg: contest.pollAvg, preExpect: contest.preExpect, units: contest.units.map(unit => ({ expected: unit.expected, prior: unit.prior, expShare: unit.expShare })) }));
assert.deepEqual(publicFields(truthA.contests), publicFields(truthB.contests), 'public polling and priors stay fixed when hidden down-ballot truth changes');
assert.ok(truthA.contests.some((contest, index) => JSON.stringify(contest.finalVotes) !== JSON.stringify(truthB.contests[index]?.finalVotes)), 'truth salt changes down-ballot results');
const setupOff = { ...setup, modes: { pres: true, sen: false, hou: false, gov: false } };
const noDownBallot = generateCycleSeason({ seed: setup.seed, parties: ['D', 'R'], network: setup.network, assist: setup.assist, playMode: setup.playMode, turnMinutes: setup.turnMinutes, setup: setupOff });
assert.deepEqual(noDownBallot.contests.filter(contest => contest.kind === 'PRES'), cycle.contests.filter(contest => contest.kind === 'PRES'));

const general = generateScenario({ ...setup, cycle: undefined, primary: undefined, seed: `${setup.seed}::general`, generationVersion: 5 });
const housePrimaries = db.contests.filter(contest => contest.kind === 'HOU');
for (const party of ['D', 'R'] as const) {
  const byState = new Map<string, typeof housePrimaries>();
  for (const contest of housePrimaries.filter(row => row.primary?.downBallotParty === party)) {
    byState.set(contest.state, [...(byState.get(contest.state) ?? []), contest]);
  }
  for (const contests of byState.values()) {
    if (contests.length < 2) continue;
    assert.equal(new Set(contests.map(contest => contest.cands.map(candidate => candidate.name).join('|'))).size, contests.length, 'same-party House districts have different candidate fields');
    assert.equal(new Set(contests.map(contest => contest.units.map(unit => `${unit.name}:${unit.fips ?? ''}:${unit.expected}`).join('|'))).size, contests.length, 'same-party House districts have different reporting units and expected totals');
  }
}
for (const primaryContest of housePrimaries) {
  const source = general.contests.find(contest => contest.id === primaryContest.primary?.downBallotContestId);
  assert.ok(source, 'House primary refers to a general-election district');
  const sourceUnits = new Set(source.units.map(unit => `${unit.name}:${unit.fips ?? ''}`));
  assert.ok(primaryContest.units.every(unit => sourceUnits.has(`${unit.name}:${unit.fips ?? ''}`)), 'House primary units belong to its matching district');
}
const handed = applyCycleHandoff(general, cycle.cycleSeason!.handoff);
for (const primaryContest of db.contests) {
  const id = primaryContest.primary!.downBallotContestId!;
  const before = general.contests.find(contest => contest.id === id)!;
  const after = handed.contests.find(contest => contest.id === id)!;
  assert.deepEqual(after.finalVotes, before.finalVotes, `${id} general votes remain unchanged`);
  assert.deepEqual(after.units.map(unit => unit.batches.map(batch => batch.votes)), before.units.map(unit => unit.batches.map(batch => batch.votes)));
  const expectedName = db.nominees[id]?.[primaryContest.primary!.downBallotParty!];
  if (expectedName) assert.ok(after.cands.some(candidate => candidate.name === expectedName));
}
assert.deepEqual(generateCycleCalendar(setup.seed), generateCycleCalendar(setup.seed));

const game = CycleGame.start(setupOff);
const snap = game.snapshot();
const restored = CycleGame.restore(setupOff, snap);
assert.deepEqual(restored.snapshot(), snap);
console.log(`cycle down-ballot: ${db.contests.length} contests, deterministic handoff and restore`);
