import { createTutorialGame, advanceTutorialEvidence } from '../src/ui/Tutorial';

function ok(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function equal<T>(actual: T, expected: T, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const practice = createTutorialGame();
const untouched = createTutorialGame();
const untouchedSnapshot = JSON.stringify(untouched.snapshot());
const race = practice.byId.get('PRES-OH');
ok(race, 'practice includes the Ohio presidential race');
equal(practice.contests.map(c => c.id), ['PRES-OH'], 'practice is isolated to one race');
equal(practice.scenario.playMode, 'turn', 'practice waits for the learner to advance');
equal(practice.playing, false, 'the tutorial does not start a live clock');
equal(race.total, 0, 'practice begins before any votes arrive');
equal(race.votes, race.cands.map(() => 0), 'all candidates start without reported votes');
equal(practice.calls.size, 0, 'practice starts without user calls');
equal(race.units.length, 88, 'Ohio practice retains the real county reporting units');
ok(!practice.isFinished(), 'the initial practice count is incomplete');

const initialTime = practice.t;
const report = practice.endTurn();
ok(report, 'Next turn produces a real turn report');
ok(practice.t > initialTime, 'Next turn advances the clock');
let quietTurns = 0;
while (!race.total && !practice.isFinished() && quietTurns++ < 30) practice.endTurn({ skipQuiet: true });
ok(race.total > 0, 'advancing the practice receives actual vote batches');
ok(race.units.some(unit => unit.total > 0), 'reported votes belong to county reporting units');
equal(race.votes.reduce((sum, votes) => sum + votes, 0), race.total, 'candidate totals reconcile with reported votes');
equal(practice.calls.size, 0, 'receiving returns does not make a call for the learner');

const firstReturns = race.total;
advanceTutorialEvidence(practice);
ok(race.total >= firstReturns, 'waiting for evidence retains earlier returns');
ok(race.pctIn >= .35, 'strong evidence includes a meaningful share of votes');
ok(race.model && race.model.p >= .995, 'strong evidence uses the public desk model');
ok(race.pctIn < 1 && !practice.isFinished(), 'the evidence step stops before the final result');
equal(practice.calls.size, 0, 'the evidence helper never calls the race');

const chosenCandidate = race.model.winner;
const result = practice.call(race.id, chosenCandidate);
ok(result.ok, 'the learner can explicitly call a candidate after reviewing evidence');
equal(practice.calls.get(race.id)?.cand, chosenCandidate, 'the learner’s chosen candidate is recorded');
equal(practice.calls.get(race.id)?.verdict, 'pending', 'the call remains pending before all votes arrive');
equal(practice.score().pending, 1, 'the score shows a pending call');
practice.finishAll();
ok(practice.isFinished(), 'Finish count processes the remaining vote batches');
equal(race.votes, race.finalVotes, 'the count reaches the simulated final vote totals');
equal(race.pctIn, 1, 'the completed practice displays all votes counted');
equal(practice.calls.get(race.id)?.verdict, 'confirmed', 'the evidence-led call is resolved correctly');
equal(practice.score().correct, 1, 'the confirmed call appears in the score');
equal(practice.score().pending, 0, 'a settled call is no longer pending');
ok(practice.score().points > 0, 'a correct practice call earns points');
equal(JSON.stringify(untouched.snapshot()), untouchedSnapshot, 'playing a tutorial cannot mutate another game instance');

// The lesson must respect a learner’s choice rather than silently force the winner.
advanceTutorialEvidence(untouched);
const otherRace = untouched.contests[0];
ok(otherRace.model, 'second practice has a public projection');
const otherCandidate = (otherRace.model.winner + 1) % otherRace.cands.length;
ok(untouched.call(otherRace.id, otherCandidate).ok, 'a different manual candidate choice is accepted');
equal(untouched.calls.get(otherRace.id)?.verdict, 'pending', 'a different choice also starts pending');
untouched.finishAll();
equal(untouched.calls.get(otherRace.id)?.verdict, 'miscall', 'a wrong practice call resolves as a miscall');
equal(untouched.score().miscalls, 1, 'the miscall is counted');
ok(untouched.score().points < 0, 'a wrong practice call loses points');

const restarted = createTutorialGame();
equal(restarted.contests[0].total, 0, 'restarting practice resets reported votes');
equal(restarted.calls.size, 0, 'restarting practice clears all practice calls');
console.log('Tutorial practice flow passed: real returns, evidence, manual calls, verdicts, score, and isolation.');
