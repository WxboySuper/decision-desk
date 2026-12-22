import { countyReportingParts, primaryCountProfile } from '../src/sim/reporting';
import { STATE_BY_ABBR } from '../src/sim/data';
import { hashSeed, makeRng } from '../src/sim/rng';
import { generatePrimaryV2 as generatePrimaryV2Fixture, primaryModelV2 as primaryV2ModelFixture } from './fixtures/primary-v2';
import { Game, modelFor } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { allocatePrimaryDelegates, defaultPrimaryOptions, normalizePrimaryOptions, primaryStandings } from '../src/sim/primary';
import { generatePrimaryScenario as generatePrimaryV1Fixture, primaryModelFor as primaryV1ModelFixture } from './fixtures/primary-v1';
import type { Contest, SetupOptions } from '../src/sim/types';

const assert = {
  ok(value: unknown, message = 'expected a truthy value') { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'values must match') { if (!Object.is(actual, expected)) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); },
  deepEqual(actual: unknown, expected: unknown, message = 'structures must match') { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message); },
  throws(fn: () => unknown, message: string) { try { fn(); } catch { return; } throw new Error(message); },
};
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
const rules: NonNullable<Contest['primary']> = { date: '2028-01-10', delegates: 20, allocation: 'proportional', threshold: .15 };
assert.deepEqual(allocatePrimaryDelegates([70, 15, 14, 1], rules), [16, 4, 0, 0], 'threshold is inclusive and excluded votes do not receive delegates');
assert.deepEqual(allocatePrimaryDelegates([25, 25, 25, 25], { ...rules, delegates: 10, threshold: .3 }), [3, 3, 2, 2], 'when nobody qualifies, all candidates share delegates with deterministic remainder ties');
assert.deepEqual(allocatePrimaryDelegates([50, 50, 0], { ...rules, allocation: 'winner-take-all' }), [20, 0, 0], 'exact winner ties use roster order on every client');
assert.deepEqual(allocatePrimaryDelegates([0, 0, 0, 0], rules), [0, 0, 0, 0], 'unreported contests allocate nothing');
for (let delegates = 1; delegates <= 101; delegates += 5) for (const allocation of ['proportional', 'winner-take-all'] as const) {
  const awarded = allocatePrimaryDelegates([19, 27, 38, 16], { ...rules, delegates, allocation });
  assert.equal(total(awarded), delegates, 'allocation conserves every delegate');
  assert.ok(awarded.every(value => Number.isInteger(value) && value >= 0));
}

assert.deepEqual(normalizePrimaryOptions({ version: 1, party: 'D', candidates: ['  Alex   Morgan  ', 'Jordan Ellis'] }), { version: 1, party: 'D', candidates: ['Alex Morgan', 'Jordan Ellis'] });
for (const candidates of [['Only One'], Array(7).fill('Seven'), ['Alex Morgan', 'alex morgan'], ['A', 'B\nC'], ['A', 'x'.repeat(41)]]) {
  assert.equal(normalizePrimaryOptions({ version: 1, party: 'D', candidates }), undefined, 'malformed shared configurations cannot silently become another roster');
}
const opts: SetupOptions = { seed: 'PRIMARY-SEASON-TEST', network: 'Test Desk', assist: 'rookie', modes: { pres: true, sen: true, hou: true }, playMode: 'turn', turnMinutes: 10, primary: defaultPrimaryOptions() };
const legacyOptions: SetupOptions = { seed: 'PRIMARY-LEGACY-CHECK', network: 'Test Desk', assist: 'rookie', modes: { pres: true, sen: false, hou: false }, playMode: 'turn', turnMinutes: 10, primary: { ...defaultPrimaryOptions(), version: 1 } };
const legacyScenario = generateScenario(legacyOptions);
const legacyReference = generatePrimaryV1Fixture(legacyOptions);
assert.deepEqual(legacyScenario, legacyReference, 'version-1 saved seasons retain exact geography, votes, polling, schedule and random stream from the frozen pre-v2 generator');
const legacyGame = new Game(legacyScenario);
const legacyReferenceGame = new Game(legacyReference);
for (let i = 0; i <= 6; i++) {
  for (const contest of legacyGame.contests) assert.deepEqual(contest.model, primaryV1ModelFixture(contest), 'version-1 forecasts exactly match the frozen pre-v2 model before and during reporting');
  assert.deepEqual(legacyGame.snapshot(), legacyReferenceGame.snapshot(), 'version-1 snapshots and turn replay match the pre-v2 generated season');
  if (i < 6) { legacyGame.endTurn({ skipQuiet: true }); legacyReferenceGame.endTurn({ skipQuiet: true }); }
}
const v2Options: SetupOptions = { ...opts, primary: { ...opts.primary!, version: 2 } };
const v2Scenario = generateScenario(v2Options);
const v2Reference = generatePrimaryV2Fixture(generateScenario({ ...v2Options, primary: { ...v2Options.primary!, version: 1 } }), v2Options.primary!);
assert.deepEqual(v2Scenario, v2Reference, 'version-2 preview saves keep their exact original votes and accelerated schedule');
const v2Game = new Game(v2Scenario);
for (let i = 0; i < 6; i++) {
  v2Game.endTurn({ skipQuiet: true });
  for (const contest of v2Game.contests) assert.deepEqual(contest.model, primaryV2ModelFixture(contest), 'version-2 forecasts remain unchanged');
}
const scenario = generateScenario(opts);
assert.equal(scenario.primary!.config.version, 3, 'new seasons use the shared main-election reporting schedule');
assert.ok(scenario.contests.every(contest => contest.primary?.version === 3 && contest.units.every(unit => unit.primary?.version === 3)));
assert.equal(scenario.contests.length, 51, '50 states plus DC');
assert.equal(new Set(scenario.contests.map(contest => contest.state)).size, 51);
assert.ok(scenario.contests.every(contest => contest.primary && contest.kind === 'PRES' && contest.ev === 0));
assert.equal(total(scenario.contests.map(contest => contest.primary!.delegates)), scenario.primary!.totalDelegates);
assert.equal(scenario.primary!.needed, Math.floor(scenario.primary!.totalDelegates / 2) + 1);
assert.ok(scenario.contests[0].primary!.date.startsWith('2028-01'));
assert.ok(scenario.contests.at(-1)!.primary!.date.startsWith('2028-06'));
assert.ok(scenario.endT > 30000, 'season extends beyond the general-election timeline limit');
assert.ok(scenario.contests.every(contest => contest.units.every(unit => unit.batches.every(batch => batch.t >= contest.closeT))), 'no votes arrive before their contest closes');
for (const contest of scenario.contests) {
  const state = STATE_BY_ABBR[contest.state], profile = primaryCountProfile(state.count);
  for (let countyIndex = 0; countyIndex < contest.units.length; countyIndex++) {
    const unit = contest.units[countyIndex];
    const r = makeRng(hashSeed(`primary-count:3:${scenario.seed}:${state.abbr}:${countyIndex}`));
    const expected = countyReportingParts(profile, unit.urban, state.central, countyIndex, r)
      .filter(part => part.fraction > 0)
      .map(part => ({ t: contest.closeT + Math.round(part.time), type: part.type }))
      .sort((a, b) => a.t - b.t);
    assert.deepEqual(unit.batches.map(({ t, type }) => ({ t, type })), expected, 'every primary county uses the main-election reporting schedule without accelerated delays');
    assert.ok(unit.expShare.every(share => share >= 0) && Math.abs(total(unit.expShare) - 1) < 1e-12, 'early/day/late shares are disjoint and conserve the electorate');
    assert.ok(unit.batches.every(batch => batch.votes.every(votes => Number.isInteger(votes) && votes >= 0)), 'every returned ballot count is a nonnegative integer');
  }
}

const california = scenario.contests.find(contest => contest.state === 'CA')!, florida = scenario.contests.find(contest => contest.state === 'FL')!;
const finalDelay = (contest: Contest) => Math.max(...contest.units.flatMap(unit => unit.batches.map(batch => batch.t))) - contest.closeT;
assert.ok(finalDelay(california) > finalDelay(florida) * 3, 'state-specific counting profiles produce a long California count and a faster Florida count');
assert.ok(new Set(california.units.map(unit => unit.batches.length)).size > 1, 'counties have different numbers and timing of vote drops');
assert.ok(california.units.some(unit => unit.primary!.electorate.partyShare < .45) && california.units.some(unit => unit.primary!.electorate.partyShare > .65), 'county electorate composition follows available local voting history');
assert.ok(scenario.contests[0].cands.every(candidate => candidate.primaryProfile?.homeState && candidate.primaryProfile.coalition), 'contenders have stable geographic homes and simulated coalitions');
assert.ok(scenario.contests.some(contest => {
  const byType = [Array(contest.cands.length).fill(0), Array(contest.cands.length).fill(0)];
  for (const unit of contest.units) for (const batch of unit.batches) if (batch.type < 2) batch.votes.forEach((votes, index) => byType[batch.type][index] += votes);
  return byType[0].some((votes, index) => Math.abs(votes / total(byType[0]) - byType[1][index] / total(byType[1])) > .04);
}), 'mail and election-day voters have meaningfully different candidate preferences');
assert.deepEqual(generateScenario(opts), scenario, 'same seed/config gives the same full campaign, geography, polls, and returns');
const renamed = generateScenario({ ...opts, primary: { ...opts.primary!, candidates: ['One', 'Two', 'Three', 'Four'] } });
assert.deepEqual(renamed.contests.map(contest => contest.finalVotes), scenario.contests.map(contest => contest.finalVotes), 'display names do not consume random draws');
for (const party of ['D', 'R'] as const) {
  const generated = generateScenario({ ...opts, primary: defaultPrimaryOptions(party) });
  for (const contest of generated.contests) {
    assert.equal(total(allocatePrimaryDelegates(contest.finalVotes, contest.primary!)), contest.primary!.delegates);
    assert.ok(contest.cands.every(candidate => candidate.party === party && candidate.id && candidate.color));
  }
  assert.equal(generated.contests.some(contest => contest.primary!.allocation === 'winner-take-all'), party === 'R');
}
for (const count of [2, 6]) {
  const generated = generateScenario({ ...opts, primary: { version: 2, party: 'R', candidates: Array.from({ length: count }, (_, index) => `Candidate ${index}`) } });
  assert.ok(generated.contests.every(contest => contest.votes.length === count && contest.units.every(unit => unit.rep.length === count)));
}

const game = new Game(scenario);
assert.equal(primaryStandings(game).allocated, 0);
assert.equal(primaryStandings(game).nominee, null);
assert.ok(!game.call(game.contests.at(-1)!.id, 0).ok, 'future states cannot be called early');
game.endTurn({ skipQuiet: true });
const first = game.contests[0];
assert.ok(first.total > 0);
const reporting = primaryStandings(game);
assert.equal(reporting.allocated, 0, 'partial returns never become committed delegates');
assert.equal(total(reporting.rows.map(row => row.projected)), first.primary!.delegates);
const beforeCall = primaryStandings(game);
assert.ok(game.call(first.id, (first.model!.winner + 1) % first.cands.length).ok);
assert.deepEqual(primaryStandings(game), beforeCall, 'a network call cannot alter delegate totals or campaign outcomes');
assert.equal(game.tally('PRES').needed, scenario.primary!.needed);
assert.deepEqual(game.tally('PRES').called, [0, 0, 0], 'primary delegates never fall into a D/R electoral tally');

const snapshot = JSON.parse(JSON.stringify(game.snapshot()));
const restored = Game.restore(generateScenario(opts), snapshot);
assert.deepEqual(restored.snapshot(), game.snapshot(), 'mid-count save restoration is exact');
assert.throws(() => Game.restore(renamed, snapshot), 'same-size but different candidate rosters must be rejected');
assert.throws(() => Game.restore(generateScenario({ ...opts, primary: undefined, modes: { pres: true, sen: false, hou: false } }), snapshot), 'primary save cannot load against general election geography');
for (let i = 0; i < 50; i++) {
  assert.deepEqual(restored.endTurn({ skipQuiet: true }), game.endTurn({ skipQuiet: true }), 'save restores deterministic turn reporting');
}
assert.deepEqual(restored.snapshot(), game.snapshot(), 'restored rival decisions/random stream remain identical');
game.finishAll();
restored.finishAll();
assert.deepEqual(restored.snapshot(), game.snapshot());
const finished = primaryStandings(game);
assert.ok(finished.complete && game.isFinished());
assert.equal(finished.allocated, finished.total);
assert.equal(finished.remaining, 0);
assert.equal(total(finished.rows.map(row => row.projected)), 0);
assert.equal(total(finished.rows.map(row => row.wins)), 51);
assert.equal(total(finished.rows.map(row => row.votes)), total(game.contests.map(contest => contest.total)));
assert.ok(game.alerts.every(alert => !alert.text.includes('270') && !/^PRES: [DR]/.test(alert.text)), 'only nomination notifications occur in primary mode');
if (finished.nominee !== null) assert.ok(finished.rows[finished.nominee].allocated >= finished.needed, 'nomination requires allocated majority');

// The count can reach June through both solo live controls and deterministic quiet-turn skipping.
const live = new Game(generateScenario({ ...opts, playMode: 'live' }));
live.jumpTo(live.scenario.endT);
assert.ok(live.isFinished() && live.t > 30000, 'live jump does not stop in January');
const turns = new Game(generateScenario({ ...opts, turnMinutes: 60 }));
let steps = 0, skippedDays = false;
while (!turns.isFinished() && steps++ < 2000) {
  const report = turns.endTurn({ skipQuiet: true })!;
  if (report.skipped > 1440) skippedDays = true;
}
assert.ok(turns.isFinished() && skippedDays, 'a complete season advances over off-days in a finite number of turns');
assert.deepEqual(primaryStandings(turns).rows.map(row => row.allocated), finished.rows.map(row => row.allocated), 'turn size never changes final delegates');

// Probability must account for the whole field and use only desk-visible evidence.
const multi = structuredClone(generateScenario(opts).contests[0]);
const model = modelFor(multi);
assert.ok(model.p <= .5, 'no pre-election certainty from a multi-candidate polling lead');
multi.finalVotes = [999999999, 0, 0, 0]; multi.winner = 0;
assert.deepEqual(modelFor(multi), model, 'hidden truth cannot leak into the primary model');
multi.units = [{ ...multi.units[0], batches: [{ t: 0, type: 1, votes: [100, 100, 100, 100] }], done: 1, rep: [100, 100, 100, 100], repT: [[0, 0, 0, 0], [100, 100, 100, 100], [0, 0, 0, 0]], total: 400 }];
multi.votes = [100, 100, 100, 100]; multi.total = 400; multi.unitsDone = 1;
assert.equal(modelFor(multi).p, .25, 'a completed four-way exact tie is not reported as certain');
multi.votes = [100, 110, 120, 150]; multi.total = 480;
assert.equal(modelFor(multi).winner, 3, 'any roster position can win');
assert.equal(modelFor(multi).p, 1);

// A mail-heavy first drop must not be naively extrapolated to the election-day electorate.
const typeMix = structuredClone(scenario.contests[0]);
typeMix.cands = typeMix.cands.slice(0, 2);
typeMix.votes = [1600, 400]; typeMix.total = 2000; typeMix.unitsDone = 0; typeMix.priorState = [.32, .68]; typeMix.preExpect = [.32, .68]; typeMix.exit = null;
typeMix.units = [{ ...typeMix.units[0], expected: 10000, prior: [.32, .68], expShare: [.2, .8, 0], primary: { version: 2, electorate: { urban: .5, partyShare: .5 }, priorByType: [[.8, .2], [.2, .8], [.5, .5]] }, rep: [1600, 400], repT: [[1600, 400], [0, 0], [0, 0]], done: 1, total: 2000, batches: [{ t: 10, type: 0, votes: [1600, 400] }, { t: 100, type: 1, votes: [1600, 6400] }] }];
const mixForecast = modelFor(typeMix);
assert.equal(mixForecast.winner, 1, 'the current vote leader can differ from the projected winner when outstanding voting methods differ');
assert.ok(Math.abs(total(mixForecast.projectedVotes!) - mixForecast.projTotal) < .001, 'estimated candidate votes conserve the projected turnout');
typeMix.finalVotes = [999999, 0]; typeMix.winner = 0;
typeMix.units[0].batches[1] = { t: 999999, type: 2, votes: [999999, 0] };
assert.deepEqual(modelFor(typeMix), mixForecast, 'changing unreleased vote totals, types, times and hidden winner cannot change the forecast');
const heterogeneous = structuredClone(typeMix);
heterogeneous.priorState = [.5, .5]; heterogeneous.preExpect = [.5, .5]; heterogeneous.votes = [2000, 2000]; heterogeneous.total = 4000;
heterogeneous.units = [0, 1].map(index => ({ ...structuredClone(typeMix.units[0]), expected: 5000, expShare: [0, 1, 0], prior: [.5, .5], primary: { version: 2, electorate: { urban: .5, partyShare: .5 }, priorByType: [[.5, .5], [.5, .5], [.5, .5]] }, rep: index ? [200, 1800] : [1800, 200], repT: [[0, 0], index ? [200, 1800] : [1800, 200], [0, 0]] }));
const heterogeneousSd = modelFor(heterogeneous).sd;
for (const unit of heterogeneous.units) { unit.rep = [1000, 1000]; unit.repT[1] = [1000, 1000]; }
assert.ok(heterogeneousSd > modelFor(heterogeneous).sd, 'conflicting county returns increase uncertainty even when statewide totals match');

// A decided primary night skips its outstanding count, but stops at the next unopened contest.
const agreedSolo = new Game(generateScenario(opts));
agreedSolo.endTurn({ skipQuiet: true });
const soloRace = agreedSolo.contests[0];
const nextPrimaryClose = agreedSolo.nextCloseT()!;
assert.ok(agreedSolo.call(soloRace.id, soloRace.model!.winner).ok);
const beforeSkip = agreedSolo.t;
const soloSkip = agreedSolo.endTurn({ skipQuiet: true })!;
assert.equal(soloSkip.toT, nextPrimaryClose, 'all active solo calls advance exactly to the next primary');
assert.equal(soloSkip.skipped, nextPrimaryClose - beforeSkip - agreedSolo.turnMinutes);
assert.equal(soloRace.pctIn, 1, 'the previous primary finishes counting during the jump');
assert.ok(!agreedSolo.isFinished(), 'calling one night cannot finish an unopened season');
assert.equal(agreedSolo.contests[1].total, 0, 'the next state has only just closed');
const afterOpening = agreedSolo.endTurn({ skipQuiet: true })!;
assert.ok(afterOpening.toT < agreedSolo.nextCloseT()!, 'an empty currently-counting set does not skip a new primary');

const roomOpts = { ...opts, humanRivals: ['Desk B', 'Desk C'] };
const agreedRoom = new Game(generateScenario(roomOpts));
agreedRoom.endTurn({ skipQuiet: true });
const roomRace = agreedRoom.contests[0], roomNextClose = agreedRoom.nextCloseT()!;
agreedRoom.call(roomRace.id, 0);
agreedRoom.applyRemoteCalls(0, [{ contestId: roomRace.id, cand: 1 }]);
assert.ok(agreedRoom.endTurn({ skipQuiet: true })!.toT < roomNextClose, 'one missing human call preserves normal vote-by-vote progression');
agreedRoom.applyRemoteCalls(1, [{ contestId: roomRace.id, cand: 2 }]);
assert.equal(agreedRoom.endTurn({ skipQuiet: true })!.toT, roomNextClose, 'all humans may disagree on winners and still finish the night together');

const noLocalCall = new Game(generateScenario(roomOpts));
noLocalCall.endTurn({ skipQuiet: true });
const uncalledRace = noLocalCall.contests[0];
for (let i = 0; i < 2; i++) noLocalCall.applyRemoteCalls(i, [{ contestId: uncalledRace.id, cand: i }]);
assert.ok(noLocalCall.endTurn({ skipQuiet: true })!.toT < noLocalCall.nextCloseT()!, 'remote agreement cannot skip a race the local player has not called');

const manualStep = new Game(generateScenario(opts));
manualStep.endTurn({ skipQuiet: true });
manualStep.call(manualStep.contests[0].id, 0);
assert.ok(manualStep.endTurn()!.toT < manualStep.nextCloseT()!, 'explicit fixed turns do not fast-forward');

const sameDayScenario = generateScenario(opts);
sameDayScenario.contests = sameDayScenario.contests.slice(0, 2);
const laterState = sameDayScenario.contests[1];
const shiftedClose = sameDayScenario.contests[0].closeT + 120;
const shift = shiftedClose - laterState.closeT;
laterState.closeT = shiftedClose;
laterState.primary!.date = sameDayScenario.contests[0].primary!.date;
for (const unit of laterState.units) for (const batch of unit.batches) batch.t += shift;
sameDayScenario.endT = Math.max(...sameDayScenario.contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))));
const sameDay = new Game(sameDayScenario);
sameDay.endTurn({ skipQuiet: true });
assert.ok(sameDay.t < shiftedClose, 'the first return must arrive before the second contest closes');
sameDay.call(sameDay.contests[0].id, 0);
assert.equal(sameDay.endTurn({ skipQuiet: true })!.toT, shiftedClose, 'the jump stops at another same-night time-zone closing');
assert.equal(laterState.total, 0, 'unopened same-day returns are not skipped');
assert.ok(!sameDay.isFinished());

const finalNightScenario = generateScenario(opts);
finalNightScenario.contests = [finalNightScenario.contests[0]];
finalNightScenario.endT = Math.max(...finalNightScenario.contests[0].units.flatMap(unit => unit.batches.map(batch => batch.t)));
const finalNight = new Game(finalNightScenario);
finalNight.endTurn({ skipQuiet: true });
finalNight.call(finalNight.contests[0].id, 0);
assert.equal(finalNight.endTurn({ skipQuiet: true })!.toT, finalNight.scenario.endT, 'after the last primary closes, agreed calls finish its remaining count');
assert.ok(finalNight.isFinished());

// Polls closing together does not guarantee that both states begin reporting together.
// A zero-return state must remain playable even when every reporting state is already called.
for (const hasFuturePrimary of [true, false]) {
  const staggeredScenario = generateScenario(opts);
  staggeredScenario.contests = staggeredScenario.contests.slice(0, hasFuturePrimary ? 3 : 2);
  const [earlyReporting, lateReporting] = staggeredScenario.contests;
  lateReporting.closeT = earlyReporting.closeT;
  lateReporting.primary!.date = earlyReporting.primary!.date;
  const firstLateBatch = earlyReporting.closeT + 240;
  const lateShift = firstLateBatch - Math.min(...lateReporting.units.flatMap(unit => unit.batches.map(batch => batch.t)));
  for (const unit of lateReporting.units) for (const batch of unit.batches) batch.t += lateShift;
  staggeredScenario.endT = Math.max(...staggeredScenario.contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))));
  const staggered = new Game(staggeredScenario);
  staggered.endTurn({ skipQuiet: true });
  assert.ok(earlyReporting.total > 0 && lateReporting.total === 0 && staggered.t >= lateReporting.closeT);
  staggered.call(earlyReporting.id, 0);
  const guardedTurn = staggered.endTurn({ skipQuiet: true })!;
  assert.ok(guardedTurn.toT < firstLateBatch, 'a closed state waiting for first returns blocks the agreed-call leap');
  assert.ok(!staggered.isFinished(), 'the final night cannot end while a closed zero-return state is uncalled');
  let waited = 0;
  while (lateReporting.total === 0 && waited++ < 100) staggered.endTurn({ skipQuiet: true });
  assert.ok(lateReporting.total > 0 && lateReporting.pctIn < 1, 'delayed first returns appear while the state remains callable');
  assert.ok(!staggered.calls.has(lateReporting.id));
  staggered.call(lateReporting.id, 1);
  const expectedStop = staggered.nextCloseT() ?? staggered.scenario.endT;
  assert.equal(staggered.endTurn({ skipQuiet: true })!.toT, expectedStop, 'the leap becomes available after both open states have calls');
  assert.equal(staggered.isFinished(), !hasFuturePrimary, 'only the actual final night can finish the season');
}

// Fixed seeded calibration exercises two-, four-, and six-candidate fields through a whole season.
let modelCalls = 0, modelErrors = 0;
for (let seed = 0; seed < 3; seed++) {
  const calibration = new Game(generateScenario({ ...opts, seed: `PRIMARY-FIELD-${seed}`, turnMinutes: 60, primary: { version: 3, party: seed % 2 ? 'R' : 'D', candidates: Array.from({ length: 2 + seed * 2 }, (_, index) => `Contender ${index}`) } }));
  const seen = new Set<string>();
  let turns = 0;
  while (!calibration.isFinished() && turns++ < 2000) {
    calibration.endTurn({ skipQuiet: true });
    for (const contest of calibration.contests) if (contest.total > 0 && contest.model!.p >= .995 && !seen.has(contest.id)) {
      seen.add(contest.id); modelCalls++;
      if (contest.model!.winner !== contest.winner) modelErrors++;
    }
  }
  assert.ok(calibration.isFinished(), 'multi-candidate calibration seasons finish');
}
assert.equal(modelCalls, 153, 'all 153 state contests eventually become conclusive');
assert.equal(modelErrors, 0, 'county/type estimates do not make false 99.5% calls in the fixed multi-field calibration fixtures');

console.log('Primary season passed: exact v1 compatibility; v1/v2 save compatibility; v3 shared reporting schedule, geographic coalitions, no-leak forecasts, uncertainty, 153-race calibration; delegate allocation; saves/replay; complete seasons; and safe solo/multiplayer night skipping.');
