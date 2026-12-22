import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { canModelProjectTooClose } from '../src/sim/desk-status';
import { TOO_CLOSE_CALL, type Contest, type SetupOptions } from '../src/sim/types';

let checks = 0;
const serialized = (value: unknown) => JSON.stringify(value, (_, item) => item instanceof Map ? [...item] : item);
const assert = {
  ok(value: unknown, message = 'Expected a truthy value') { checks++; if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'Values differ') { checks++; if (!Object.is(actual, expected)) throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`); },
  notEqual(actual: unknown, expected: unknown, message = 'Values must differ') { checks++; if (Object.is(actual, expected)) throw new Error(message); },
  deepEqual(actual: unknown, expected: unknown, message = 'Structures differ') { checks++; if (serialized(actual) !== serialized(expected)) throw new Error(message); },
};

const setup: SetupOptions = { seed: 'EXPLICIT-CLOSE-DESK', assist: 'rookie', network: 'My desk', playMode: 'turn', turnMinutes: 5, humanRivals: ['Other desk'], modes: { pres: false, sen: false, hou: false, gov: true } };
const make = (playMode: 'live' | 'turn' = 'turn') => new Game(generateScenario({ ...setup, playMode }));
function evidence(c: Contest, gap = 500) {
  c.total = 100_000; c.pctIn = .5; c.unitsDone = 0;
  c.votes = c.cands.map((_, i) => i === 0 ? 50_000 + gap / 2 : i === 1 ? 50_000 - gap / 2 : 0);
  c.model = { a: 0, b: 1, winner: 0, p: .6, projMargin: gap, projTotal: 200_000, sd: 20_000, remaining: 100_000, needs: .51 };
}
function countingGame() {
  const game = make();
  while (game.t < 180) game.endTurn();
  const race = game.byId.get('GOV-NC')!;
  evidence(race);
  // We are testing a fresh desk decision at the current reporting moment.
  game.rivalTooCloseCalls.forEach(map => map.delete(race.id));
  race.rivalCalls.fill(null); race.rivalPending.fill(null);
  return { game, race };
}

const unopened = make();
const unopenedRace = unopened.byId.get('GOV-WA')!;
assert.equal(unopened.projectTooClose('missing').ok, false);
assert.equal(unopened.projectTooClose(unopenedRace.id).ok, false, 'No status projection before polls close');
unopened.t = unopenedRace.closeT;
assert.equal(unopened.projectTooClose(unopenedRace.id).ok, false, 'No status projection before reported votes');

const { game, race } = countingGame();
assert.equal(game.tooCloseCalls.has(race.id), false, 'Close evidence does not project a status on the player’s behalf');
assert.equal(canModelProjectTooClose(race, game.t), true);
const scoreBefore = game.score();
const tallyBefore = game.tally('GOV');
const standingsBefore = game.standings();
assert.equal(game.call(race.id, TOO_CLOSE_CALL).ok, true, 'A player explicitly records too close to call');
const record = game.tooCloseCalls.get(race.id)!;
assert.deepEqual(record, { contestId: race.id, t: game.t, pctIn: .5, total: 100_000, votes: [...race.votes] });
assert.equal(game.calls.has(race.id), false, 'A status must not enter the winner-call ledger');
assert.deepEqual(game.score(), scoreBefore, 'Declaring uncertainty awards no points and keeps the race uncalled');
assert.deepEqual(game.tally('GOV'), tallyBefore, 'Declaring uncertainty awards no seats');
assert.deepEqual(game.standings(), standingsBefore, 'Declaring uncertainty changes no network’s scored standings');
assert.equal(game.finishIfAllCalled(), false, 'A status does not trigger finishing the election');
assert.equal(game.projectTooClose(race.id).ok, false, 'Duplicate status submissions are rejected');
const frozen = JSON.stringify(record);
evidence(race, 20_000);
race.model!.p = .9999;
assert.equal(canModelProjectTooClose(race, game.t), false);
assert.equal(JSON.stringify(game.tooCloseCalls.get(race.id)), frozen, 'The stored status persists with the original reporting snapshot');
assert.equal(game.call(race.id, 0).ok, true, 'A subsequent winner projection is allowed');
assert.equal(game.calls.get(race.id)?.cand, 0);
assert.equal(game.projectTooClose(race.id).ok, false, 'A status cannot override an existing winner call');
assert.equal(JSON.stringify(game.tooCloseCalls.get(race.id)), frozen, 'Winner projection preserves status history');
assert.equal(game.call('GOV-ND', NaN).ok, false, 'Invalid candidate inputs cannot become winner calls');

const { game: savedGame, race: savedRace } = countingGame();
savedGame.projectTooClose(savedRace.id);
savedGame.applyRemoteCalls(0, [{ contestId: savedRace.id, cand: TOO_CLOSE_CALL }]);
assert.equal(savedRace.rivalCalls[0], null, 'Another player’s status remains separate from a winner projection');
assert.deepEqual(savedGame.rivalTooCloseCalls[0].get(savedRace.id), savedGame.tooCloseCalls.get(savedRace.id));
const snap = savedGame.snapshot();
const restored = Game.restore(generateScenario(setup), JSON.parse(JSON.stringify(snap)));
assert.deepEqual(restored.tooCloseCalls, savedGame.tooCloseCalls);
assert.deepEqual(restored.rivalTooCloseCalls, savedGame.rivalTooCloseCalls);
assert.deepEqual(restored.score(), savedGame.score());
const oldSnapshot = structuredClone(snap);
delete oldSnapshot.tooCloseCalls; delete oldSnapshot.rivalTooCloseCalls; delete oldSnapshot.pendingRemoteTooClose;
const oldRestore = Game.restore(generateScenario(setup), oldSnapshot);
assert.equal(oldRestore.tooCloseCalls.size, 0, 'Old saves load without inventing player status projections');
assert.ok(oldRestore.rivalTooCloseCalls.every(map => map.size === 0), 'Old saves load without inventing network status projections');
const restoredRecord = restored.tooCloseCalls.get(savedRace.id)!;
restoredRecord.votes[0]++;
assert.notEqual(restoredRecord.votes[0], savedGame.tooCloseCalls.get(savedRace.id)!.votes[0], 'Restored snapshot vectors are independent');
savedGame.applyRemoteCalls(0, [{ contestId: savedRace.id, cand: TOO_CLOSE_CALL }]);
const turn = savedGame.endTurn()!;
assert.equal(turn.rivalTooClose!.filter(entry => entry.rival === 0 && entry.contestId === savedRace.id).length, 1, 'Duplicate remote statuses appear only once in the recap');
assert.equal(turn.rivalCalls.some(entry => entry.rival === 0 && entry.contestId === savedRace.id), false, 'A remote status never enters the winner report');
savedGame.applyRemoteCalls(0, [{ contestId: savedRace.id, cand: 1 }]);
assert.equal(savedRace.rivalCalls[0]?.cand, 1, 'A rival can later project a winner');

const { game: modelGame, race: modelRace } = countingGame();
const randomBefore = modelGame.snapshot().rngDraws;
const modelTurn = modelGame.endTurn()!;
assert.equal(modelGame.tooCloseCalls.size, 0, 'The model never makes a status declaration for the human desk');
assert.equal(modelGame.rivalTooCloseCalls[0].has(modelRace.id), false, 'The model never acts for another human network');
for (let i = 1; i < modelGame.scenario.rivals.length; i++) {
  assert.ok(modelGame.rivalTooCloseCalls[i].has(modelRace.id), 'AI decision desks can explicitly project too close to call');
  assert.equal(modelRace.rivalCalls[i], null, 'AI status does not award the race');
  assert.ok(modelTurn.rivalTooClose?.some(item => item.contestId === modelRace.id && item.rival === i));
}
assert.equal(modelGame.snapshot().rngDraws, randomBefore, 'Model status decisions consume no random draws');
evidence(modelRace);
const repeatedTurn = modelGame.endTurn()!;
assert.ok(!repeatedTurn.rivalTooClose?.some(item => item.contestId === modelRace.id), 'A still-close race does not repeat the model announcement');
evidence(modelRace, 30_000); modelRace.model!.p = 1;
modelGame.endTurn();
assert.ok(modelRace.rivalCalls.slice(1).every(Boolean), 'AI networks remain able to project a winner after uncertainty clears');

const { game: rules, race: criteria } = countingGame();
const hiddenChanged = structuredClone(criteria);
hiddenChanged.finalVotes.reverse(); hiddenChanged.winner = 1;
hiddenChanged.units.forEach(u => u.batches.forEach(batch => batch.votes.reverse()));
assert.equal(canModelProjectTooClose(hiddenChanged, rules.t), canModelProjectTooClose(criteria, rules.t), 'Model status guidance ignores hidden final votes');
criteria.pctIn = .01;
assert.equal(canModelProjectTooClose(criteria, rules.t), false, 'Early close batches are insufficient for model projection');
criteria.pctIn = .5;
assert.equal(canModelProjectTooClose(criteria, criteria.closeT - 1), false);
evidence(criteria, 3_000);
assert.equal(canModelProjectTooClose(criteria, rules.t), false, 'A wide margin is not model-projected too close');
evidence(criteria);
criteria.unitsDone = criteria.units.length;
assert.equal(canModelProjectTooClose(criteria, rules.t), false);
assert.equal(rules.projectTooClose(criteria.id).ok, false, 'A completed count cannot be declared unresolved');

const primary = new Game(generateScenario({ ...setup, primary: { party: 'D', version: 3, candidates: ['One Person', 'Two Person'] } }));
const primaryRace = primary.contests[0]; primary.t = primaryRace.closeT;
evidence(primaryRace);
assert.equal(primary.projectTooClose(primaryRace.id).ok, false, 'General-election status calls do not leak into primary nominations');
assert.equal(canModelProjectTooClose(primaryRace, primary.t), false);

const live = make('live'), sameWinnerFlow = make('live');
// Pre-existing status history suppresses new declarations, without changing the
// vote model. It must not change the live winner calls or their random delays.
sameWinnerFlow.rivalTooCloseCalls.forEach(map => sameWinnerFlow.contests.forEach(c => map.set(c.id, { contestId: c.id, t: 0, pctIn: 0, total: 0, votes: [...c.votes] })));
for (let t = 60; t <= 600; t += 5) { live.jumpTo(t); sameWinnerFlow.jumpTo(t); }
assert.ok(live.rivalTooCloseCalls.slice(1).some(map => map.size > 0), 'AI desks can issue a status during live counting');
assert.equal(live.tooCloseCalls.size, 0, 'Live model decisions do not record human projections');
assert.equal(live.rivalTooCloseCalls[0].size, 0, 'Live model decisions do not act for human rivals');
assert.deepEqual(live.contests.map(c => c.rivalCalls), sameWinnerFlow.contests.map(c => c.rivalCalls), 'Status declarations never alter winner timing or choices');
assert.deepEqual(live.contests.map(c => c.votes), sameWinnerFlow.contests.map(c => c.votes), 'Status declarations never alter counting');
assert.equal(live.snapshot().rngDraws, sameWinnerFlow.snapshot().rngDraws, 'Live status declarations preserve the winner-delay random stream');
console.log(`Too-close projection engine tests passed (${checks} checks).`);
