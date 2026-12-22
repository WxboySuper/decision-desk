import { Game, modelFor } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { generateScenario as generateOriginalScenario } from './fixtures/generation-v1/generate';
import { DEFAULT_ROOM_OPTIONS, MP_PROTOCOL_VERSION, canJoinRoom, generationForRoom } from '../src/shared/protocol';
import type { Contest, Scenario } from '../src/sim/types';

function equal<T>(actual: T, expected: T, message = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function ok(value: unknown, message = 'assertion failed') { if (!value) throw new Error(message); }

{
  const currentRoom = DEFAULT_ROOM_OPTIONS('ROOMVERSION');
  const { generationVersion: _version, houseGeographyVersion: _geography, collectiveReports: _reports, tooCloseProjections: _close, ...originalRoom } = currentRoom;
  equal(generationForRoom(currentRoom), 5, 'new rooms use the v5 generator');
  equal(generationForRoom(originalRoom), 1, 'unversioned persisted rooms keep the original generator');
  equal(canJoinRoom(originalRoom, undefined), true, 'original clients remain compatible with original rooms');
  equal(canJoinRoom(originalRoom, MP_PROTOCOL_VERSION), true, 'new clients can replay original rooms');
  equal(canJoinRoom(currentRoom, MP_PROTOCOL_VERSION), true, 'new clients can join new rooms');
  equal(canJoinRoom(currentRoom, 10), false, 'protocol 10 clients cannot enter a v4 room');
  equal(canJoinRoom(currentRoom, undefined), false, 'original clients cannot silently enter a varied room');
  equal(canJoinRoom(currentRoom, 1), false, 'explicit original clients cannot enter a varied room');
  equal(canJoinRoom(currentRoom, '2'), false, 'malformed protocol versions are rejected');
  equal(canJoinRoom(currentRoom, 2), false, 'clients without shared report acknowledgments cannot join a new report room');
  equal(canJoinRoom(currentRoom, 3), false, 'protocol 3 clients cannot generate v4 rooms');
  equal(canJoinRoom(currentRoom, 4), false, 'new rooms require compatible simulation clients');
  equal(canJoinRoom(currentRoom, 9), false, 'new rooms require compatible simulation clients');
  equal(currentRoom.houseGeographyVersion, 3, 'new rooms use district-based presidential counties');
  equal(canJoinRoom(currentRoom, 12), false, 'older clients cannot generate district-based House counties');
  equal(canJoinRoom(currentRoom, 17), false, 'protocol 17 clients cannot join geography 3 rooms');
  equal(canJoinRoom({ ...currentRoom, houseGeographyVersion: 2 }, 17), true, 'protocol 17 clients still join geography 2 rooms');
  equal(canJoinRoom({ ...currentRoom, houseGeographyVersion: 2 }, 15), true, 'existing geography 2 rooms still join protocol 15 clients');
  const v3Room = { ...currentRoom, generationVersion: 3 as const, houseGeographyVersion: 1 as const };
  equal(canJoinRoom(v3Room, 10), true, 'existing v3 rooms retain protocol 10 support');
  equal(canJoinRoom({ ...v3Room, tooCloseProjections: false }, 5), true, 'older general-election rooms retain calibrated model compatibility');
  for (const generationVersion of [1, 2] as const) {
    equal(canJoinRoom({ ...currentRoom, generationVersion, houseGeographyVersion: 1, tooCloseProjections: false }, 4), true, 'protocol 4 still supports unchanged older room models');
    equal(canJoinRoom({ ...currentRoom, generationVersion, houseGeographyVersion: 1, tooCloseProjections: false }, 5), true, 'new clients still support unchanged older room models');
  }
  equal(canJoinRoom({ ...currentRoom, generationVersion: 2, houseGeographyVersion: 1, collectiveReports: false, tooCloseProjections: false }, 2), true, 'protocol 2 clients can still join legacy corrected rooms');
}

// A wide realignment cannot become a near-certain call before votes arrive, and
// conflicting polls and reported votes must retain uncertainty. These are actual
// version-3 failures; the full 30-seed calibration below keeps its 0.5% limit.
{
  for (const [seed, state, t] of [['SIM-7', 'DC', 5], ['SIM-16', 'WY', 205], ['SIM-19', 'WI', 235]] as const) {
    const scenario = generateScenario({ seed, modes: { pres: true, sen: true, hou: true }, network: 'Regression', assist: 'analyst' });
    const game = new Game(scenario);
    game.jumpTo(t);
    const contest = game.byId.get(`PRES-${state}`)!;
    ok(contest.model!.p < 0.995, `${seed}:${state}: insufficient or conflicting evidence must not announce near-certainty`);
    ok(modelFor(contest, 2).p >= 0.995, `${seed}:${state}: regression must exercise the original overconfidence`);
    equal(modelFor(contest, 1), modelFor(contest, 2), 'legacy versions retain exactly the same forecast');
    equal(modelFor(contest), modelFor(contest, 1), 'unversioned legacy forecasts stay unchanged');
    const before = modelFor(contest, 3);
    const hidden = structuredClone(contest);
    hidden.winner = (hidden.winner + 1) % hidden.cands.length;
    hidden.finalVotes.reverse();
    for (const unit of hidden.units) for (const batch of unit.batches) batch.votes.reverse();
    equal(modelFor(hidden, 3), before, 'confidence uses only observed votes and public estimates, never future returns');
    game.finishAll();
    equal(contest.model!.winner, contest.winner, 'complete returns still identify the actual winner');
    ok(contest.model!.p >= 0.995, 'complete returns regain certainty');
  }
}

function fixture(seed = 'fixture'): Scenario {
  const c: Contest = {
    id: 'PRES-AA', kind: 'PRES', state: 'AA', stateName: 'Alba', label: 'Alba', title: 'Alba - President', ev: 3,
    closeT: 10, cands: [{ name: 'Avery North', last: 'North', party: 'D' }, { name: 'Rowan Vale', last: 'Vale', party: 'R' }],
    units: [
      { name: 'North County', expected: 1000, expShare: [0.4, 0.55, 0.05], prior: [0.49, 0.51], urban: 0.7,
        batches: [{ t: 10, type: 0, votes: [190, 210] }, { t: 12, type: 1, votes: [280, 270] }, { t: 20, type: 2, votes: [25, 25] }],
        rep: [0, 0], repT: [[0, 0], [0, 0], [0, 0]], done: 0, total: 0 },
      { name: 'South County', expected: 1000, expShare: [0.25, 0.7, 0.05], prior: [0.47, 0.53], urban: 0.2,
        batches: [{ t: 11, type: 0, votes: [120, 180] }, { t: 16, type: 1, votes: [260, 260] }, { t: 25, type: 2, votes: [35, 45] }],
        rep: [0, 0], repT: [[0, 0], [0, 0], [0, 0]], done: 0, total: 0 },
    ],
    unitWord: 'County', finalVotes: [910, 990], winner: 1, priorState: [0.48, 0.52], shiftHat: [0.04, -0.03, 0.02],
    preSd: 0.04, polls: [], pollAvg: null, exit: null, rating: 'Toss-up', ratingParty: null, preExpect: [0.49, 0.51],
    weight: 49, open: true, incumbentParty: 'R', votes: [0, 0], total: 0, unitsStarted: 0, unitsDone: 0,
    pctIn: 0, model: null, hist: [], dirty: false, started: false, rivalCalls: [null], rivalPending: [null], readyAlerted: false, firstAlerted: false,
  };
  return { playMode: 'live', turnMinutes: 2, seed, env: { year: 2028, archetype: 'Fixture', headline: '', nat: 0, houseDelta: 0, pollBias: 0, exitBias: 0, earlyShift: 0, approval: 50,
    incumbentParty: 'D', indep: null, topIssues: [], nationalPoll: { d: 48, r: 48, other: 4, generic: 0 } }, contests: [c],
    rivals: [{ name: 'Beacon News', short: 'Beacon', boldness: 0.99, delay: 2 }],
    senBase: { dHold: 0, rHold: 0, iHoldD: 0, iHoldR: 0, up: 0, vpParty: 'D' },
    modes: { pres: true, sen: false, hou: false }, network: 'Beacon', assist: 'analyst', endT: 25 };
}

const g = new Game(fixture());
equal(g.isFinished(), false);
equal(g.contests[0].unitsStarted, 0, 'no counties have reported initially');
equal(g.call('PRES-AA', 0).ok, false, 'calls before close are rejected');
g.skipToNextClose();
equal(g.t, 10);
equal(g.contests[0].unitsStarted, 1, 'the first positive county batch starts one county');
ok(g.alerts.some(a => a.kind === 'close'));
equal(g.call('PRES-AA', 1).ok, true);
equal(g.call('PRES-AA', 0).ok, false, 'only one call per contest');
g.stepNextBatch();
equal(g.t, 11);
equal(g.contests[0].total, 700);
equal(g.contests[0].unitsStarted, 2, 'a second county starts on its first positive batch');
g.finishAll();
equal(g.isFinished(), true);
equal(g.contests[0].votes, g.contests[0].finalVotes);
equal(g.contests[0].pctIn, 1);
equal(g.contests[0].unitsStarted, 2, 'later batches never count the same county twice');
equal(g.calls.get('PRES-AA')?.verdict, 'confirmed');
equal(g.score().correct, 1);
equal(g.tally('PRES').total, 3);
ok(g.contests[0].hist.length > 0);

{
  for (const playMode of ['live', 'turn'] as const) {
    const scenario = fixture(`all-called-${playMode}`);
    scenario.playMode = playMode;
    const second = structuredClone(scenario.contests[0]);
    second.id = 'PRES-BB'; second.state = 'BB'; second.label = 'Beta';
    scenario.contests.push(second);
    const game = new Game(scenario);
    if (playMode === 'turn') while (game.t < 10) game.endTurn();
    else game.jumpTo(10);
    equal(game.finishIfAllCalled(), false, 'an uncalled night must keep counting');
    equal(game.call('PRES-AA', 1).ok, true);
    equal(game.finishIfAllCalled(), false, 'calling only some races must not skip the night');
    equal(game.t, 10, 'partial calls leave the current time unchanged');
    equal(game.call('PRES-BB', 0).ok, true);
    equal(game.isFinished(), false, 'making a call itself leaves practice and other clients in control');
    equal(game.finishIfAllCalled(), true, 'the solo desk finishes after the last active user call');
    equal(game.t, scenario.endT, 'all remaining returns are processed');
    equal(game.isFinished(), true);
    equal(game.score().pending, 0, 'the final reveal settles pending calls');
    equal(game.score().correct, 1);
    equal(game.score().miscalls, 1);
    equal(game.playing, false);
    equal(game.finishIfAllCalled(), false, 'the completion hook is safe to run again');
  }

  const retracted = new Game(fixture('all-called-retracted'));
  retracted.jumpTo(10); retracted.call('PRES-AA', 1); retracted.retract('PRES-AA');
  equal(retracted.finishIfAllCalled(), false, 'a retracted call does not complete the night');
  equal(retracted.t, 10);

  const multiplayer = fixture('all-called-multiplayer');
  multiplayer.rivals[0].human = true;
  const room = new Game(multiplayer);
  room.jumpTo(10); room.call('PRES-AA', 1);
  equal(room.finishIfAllCalled(), false, 'one player cannot end a shared night for other players');
  equal(room.isFinished(), false);
  equal(room.t, 10);
  room.applyRemoteCalls(0, [{ contestId: 'PRES-AA', cand: 0 }]);
  equal(room.finishIfAllCalled(), true, 'once every human has called every race the shared night finishes');
  equal(room.isFinished(), true);

  const disconnected = fixture('all-called-disconnected');
  disconnected.rivals[0].human = true;
  const resumed = new Game(disconnected);
  resumed.jumpTo(10); resumed.call('PRES-AA', 1);
  equal(resumed.finishIfAllCalled([disconnected.rivals[0].name]), false, 'a connected human who has not called still holds auto-finish');
  equal(resumed.finishIfAllCalled([]), true, 'a disconnected human is excluded from auto-finish checks');

  const empty = fixture('all-called-empty'); empty.contests = [];
  equal(new Game(empty).finishIfAllCalled(), false, 'an empty scenario never triggers auto-completion');
}

{
  const scenario = fixture('empty-first-batch');
  scenario.contests[0].units[0].batches[0].votes = [0, 0];
  const game = new Game(scenario);
  game.jumpTo(10);
  equal(game.contests[0].unitsStarted, 0, 'an empty batch does not start a county');
  game.jumpTo(11);
  equal(game.contests[0].unitsStarted, 1);
  game.jumpTo(12);
  equal(game.contests[0].unitsStarted, 2, 'a county can start after an earlier empty batch');
  const c = game.contests[0];
  const reported = c.units.reduce((n, u) => n + (u.done === u.batches.length ? u.expected : Math.min(u.total, 0.99 * u.expected)), 0);
  equal(c.pctIn, Math.min(0.99, reported / c.units.reduce((n, u) => n + u.expected, 0)), 'reporting matches the final batch window totals');
}

{
  const game = new Game(fixture('chart-save'));
  game.jumpTo(10);
  game.jumpTo(20);
  const snapshot = JSON.parse(JSON.stringify(game.snapshot()));
  const copy = Game.restore(fixture('chart-save'), snapshot);
  equal(copy.contests[0].hist, game.contests[0].hist, 'restore decodes saved chart points back to objects');
  snapshot.contests[0][2] = 0;
  equal(Game.restore(fixture('chart-save'), snapshot).contests[0].unitsStarted, 2, 'legacy saves recover the number of counties that have reported');
  game.stepNextBatch(); copy.stepNextBatch();
  equal(copy.contests[0].hist, game.contests[0].hist, 'restored charts continue with the same history');

  game.contests[0].hist = Array.from({ length: 100 }, (_, i) => ({ t: i * 10, m: i - 50, pct: i / 100 }));
  const longCopy = Game.restore(fixture('chart-save'), JSON.parse(JSON.stringify(game.snapshot())));
  const hist = longCopy.contests[0].hist;
  ok(hist.length <= 60, 'long saved charts remain downsampled');
  equal(hist[0], game.contests[0].hist[0], 'downsampling preserves the first chart point');
  equal(hist[hist.length - 1], game.contests[0].hist[99], 'downsampling preserves the latest chart point');
  ok(hist.every(h => Number.isFinite(h.t) && Number.isFinite(h.m) && Number.isFinite(h.pct)), 'restored chart coordinates stay numeric');
}

const wrongCall = new Game(fixture('wrong-call'));
wrongCall.skipToNextClose();
equal(wrongCall.call('PRES-AA', 0).ok, true);
wrongCall.finishAll();
equal(wrongCall.calls.get('PRES-AA')?.verdict, 'miscall');
equal(wrongCall.score().miscalls, 1);
equal(wrongCall.score().points, -(150 + 3 * 49));
const retracted = new Game(fixture('retract'));
retracted.skipToNextClose();
retracted.call('PRES-AA', 0);
retracted.retract('PRES-AA');
equal(retracted.calls.has('PRES-AA'), false);
equal(retracted.score().points, -(30 + 49 / 2));
equal(retracted.score().retracted, 1);
equal(retracted.call('PRES-AA', 1).ok, true, 'a retracted call frees the contest');

const g2 = new Game(fixture('same-seed'));
g2.finishAll();
const g3 = new Game(fixture('same-seed'));
g3.finishAll();
equal(g2.contests[0].votes, g3.contests[0].votes);
equal(g2.contests[0].hist, g3.contests[0].hist);

console.log('Engine fixture tests passed.');

function snapshotState(g: Game) {
  return {
    votes: g.contests.map(c => c.votes),
    rivalCalls: g.contests.map(c => c.rivalCalls),
    calls: [...g.calls],
    alerts: g.alerts.map(a => [a.kind, a.t, a.text]),
    score: g.score(),
  };
}
function restored(g: Game, setup: Parameters<typeof generateScenario>[0]) {
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  return Game.restore(generateScenario(setup), snap);
}

{
  const setup = { seed: 'CHAMBER-CHECK', modes: { pres: true, sen: true, hou: true }, network: 'Desk', assist: 'analyst' as const };
  const legacy = generateScenario({ ...setup, generationVersion: 1 });
  const { generationVersion: _version, ...originalShape } = legacy;
  // Compare against the frozen original implementation in this runtime. A precomputed JSON hash
  // also fingerprints platform-specific last-bit Math results, so it can fail on Linux despite
  // both generators producing exactly the same scenario there. No values are rounded or omitted.
  ok(JSON.stringify(originalShape) === JSON.stringify(generateOriginalScenario(setup)),
    'version 1 preserves the complete original scenario and RNG stream');
  ok(legacy.contests.some(c => c.id === 'SEN-DC'), 'legacy fixture exercises the original DC race layout');
  const current = generateScenario(setup);
  equal(current.generationVersion, 3, 'new games use the varied generator');
  equal(current.senBase.dHold + current.senBase.rHold + current.senBase.iHoldD + current.senBase.iHoldR + current.senBase.up, 100, 'the reported chamber bug has exactly 100 seats');
  ok(!current.contests.some(c => c.kind === 'SEN' && c.state === 'DC'), 'new Senate races exclude DC');

  const oldGame = new Game(legacy);
  oldGame.jumpTo(180);
  const oldRace = oldGame.contests.find(c => c.closeT <= oldGame.t)!;
  oldGame.call(oldRace.id, oldRace.model!.winner);
  const oldExport = JSON.parse(JSON.stringify(oldGame.snapshot()));
  delete oldExport.generationVersion;
  const migrated = Game.restore(current, oldExport);
  equal(migrated.scenario.generationVersion, 1, 'unversioned original exports select the legacy generator');
  equal(migrated.contests.map(c => c.id), oldGame.contests.map(c => c.id), 'original save race indexes map to their original IDs');
  equal(snapshotState(migrated), snapshotState(oldGame), 'legacy restore preserves the saved game');
  for (const t of [240, 600, 1800, 30000]) {
    oldGame.jumpTo(t); migrated.jumpTo(t);
    equal(snapshotState(migrated), snapshotState(oldGame), `legacy save continuation at ${t}`);
  }
  equal(migrated.snapshot().generationVersion, 1, 're-saving a legacy game keeps its generation version');
  const again = Game.restore(generateScenario(setup), JSON.parse(JSON.stringify(migrated.snapshot())));
  equal(snapshotState(again), snapshotState(migrated), 're-saved legacy games stay compatible');
}

{
  const setup = { seed: 'SNAP-LIVE', modes: { pres: true, sen: false, hou: false }, network: 'Desk', assist: 'analyst' as const };
  const original = new Game(generateScenario(setup));
  original.jumpTo(180);
  const firstCall = original.contests.find(c => c.closeT <= original.t)!;
  original.call(firstCall.id, firstCall.model!.winner);
  original.retract(firstCall.id);
  const secondCall = original.contests.find(c => c.closeT <= original.t && c.id !== firstCall.id)!;
  original.call(secondCall.id, secondCall.model!.winner);
  const copy = restored(original, setup);
  for (const at of [240, 480, 900, 1800, 6000, 30000]) {
    original.setPlaying(true); copy.setPlaying(true);
    const dt = (at - original.t) / 2;
    original.tick(dt); copy.tick(dt);
    equal(snapshotState(copy), snapshotState(original), `live snapshot continuation at ${at}`);
  }
}

{
  const setup = { playMode: 'turn' as const, turnMinutes: 5, seed: 'SNAP-TURN', humanRivals: ['Other Desk'], aiRivalCount: 1, modes: { pres: true, sen: true, hou: false }, network: 'You', assist: 'analyst' as const };
  const original = new Game(generateScenario(setup));
  original.endTurn();
  const target = original.contests.find(c => c.closeT <= original.t && c.model)!;
  original.call(target.id, target.model!.winner);
  original.applyRemoteCalls(0, [{ contestId: target.id, cand: target.model!.winner }]);
  const copy = restored(original, setup);
  for (let i = 0; i < 30 && !original.isFinished(); i++) {
    original.endTurn(); copy.endTurn();
    equal(snapshotState(copy), snapshotState(original), `turn snapshot continuation at ${i}`);
  }
}

{
  const setup = { seed: 'SNAP-SIZE', modes: { pres: true, sen: true, hou: true }, network: 'Desk', assist: 'analyst' as const };
  const g = new Game(generateScenario(setup));
  const sizes: number[] = [];
  for (const t of [60, 600, 30000]) {
    g.jumpTo(t);
    const size = new TextEncoder().encode(JSON.stringify(g.snapshot())).length;
    sizes.push(size);
    console.log(`Snapshot JSON at t=${t}: ${(size / 1024 / 1024).toFixed(2)} MB (${size} bytes)`);
  }
  ok(sizes[2] < 2.5 * 1024 * 1024, `end snapshot too large: ${sizes[2]} bytes`);
  const wrong = generateScenario({ ...setup, seed: 'SNAP-WRONG' });
  let threw = false;
  try { Game.restore(wrong, g.snapshot()); } catch (e) { threw = (e as Error).message === 'Save does not match this scenario'; }
  ok(threw, 'restore rejects a save from a different scenario');
}

{
  const names = ['A', 'B', 'C'];
  const clients = names.map((name, i) => new Game(generateScenario({
    playMode: 'turn', turnMinutes: 5, seed: 'MULTI-SIM',
    humanRivals: names.filter((_, j) => j !== i), aiRivalCount: 2,
    modes: { pres: true, sen: true, hou: false }, network: name, assist: 'analyst',
  })));
  const rivalIndex = (game: Game, name: string) => game.scenario.rivals.findIndex(r => r.name === name);
  for (let turn = 0; turn < 120 && !clients[0].isFinished(); turn++) {
    const oldT = clients[0].t;
    const staged = names.map((name, i) => clients[i].contests.filter(c => c.closeT <= oldT && c.model && !clients[i].calls.has(c.id))
      .filter(c => name === 'A' ? c.model!.p >= 0.99 : name === 'B' ? c.model!.p >= 0.9 && turn % 3 === 0 : c.model!.p >= 0.9)
      .map(c => ({ contestId: c.id, cand: name === 'B' && turn % 2 === 0 ? (c.model!.winner + 1) % c.cands.length : c.model!.winner })));
    for (let ci = 0; ci < clients.length; ci++) {
      const game = clients[ci];
      for (let actor = 0; actor < names.length; actor++) {
        if (actor === ci) for (const call of staged[actor]) game.call(call.contestId, call.cand);
        else game.applyRemoteCalls(rivalIndex(game, names[actor]), staged[actor]);
      }
      game.endTurn();
    }
    if ((turn + 1) % 10 === 0) {
      const state = (g: Game) => ({
        contests: g.contests.map(c => ({
          id: c.id, votes: c.votes,
          rivalCalls: c.rivalCalls.slice(2).map(r => r && [r.t, r.cand]),
        })),
        turn: g.turn, t: g.t,
        // Only sim-driven alert kinds must match (newest 40: the log is capped, and perspective-specific alerts shift the cap): call/rival/verdict/chamber alerts are legitimately perspective-dependent (my call vs. theirs).
        alerts: g.alerts.filter(x => ['close', 'first', 'ready', 'flip'].includes(x.kind)).slice(0, 40).map(x => x.kind + x.t + (x.contestId ?? '')).join('|'),
      });
      for (const client of clients.slice(1)) {
        const a = state(clients[0]); const b = state(client);
        equal(a.contests.map(c => c.votes), b.contests.map(c => c.votes), `multiplayer votes at turn ${turn + 1}`);
        equal(a.contests.map(c => c.rivalCalls), b.contests.map(c => c.rivalCalls), `multiplayer AI calls at turn ${turn + 1}`);
        equal([a.turn, a.t, a.alerts], [b.turn, b.t, b.alerts], `multiplayer counters at turn ${turn + 1}`);
      }
    }
  }
  ok(clients.every(g => g.turn > 1), 'multiplayer simulation advanced');
}

{
  const scenario = generateScenario({ playMode: 'turn', turnMinutes: 5, seed: 'STANDINGS', modes: { pres: true, sen: false, hou: false }, network: 'You', assist: 'analyst', humanRivals: ['Tie'], aiRivalCount: 0 });
  const game = new Game(scenario);
  game.finishAll();
  const [correct, wrong] = game.contests.filter(c => c.kind === 'PRES').slice(0, 2);
  game.call(correct.id, correct.winner);
  game.applyRemoteCalls(0, [{ contestId: correct.id, cand: correct.winner }]);
  game.call(wrong.id, (wrong.winner + 1) % wrong.cands.length);
  const you = game.standings().find(s => s.you)!;
  equal(you.points, game.score().points, 'your standing matches score');
  equal(you.miscalls, 1, 'standing counts miscalls');
  equal(you.scoops, 0, 'same-time calls are not scoops');
  equal(game.standings().find(s => s.name === 'Tie')?.scoops, 0, 'same-time rival call is not a scoop');
  equal(game.calls.get(wrong.id)?.points, -(150 + 3 * wrong.weight), 'miscall penalty');
}

const kinds = ['PRES', 'PRES_CD', 'SEN', 'HOU'] as const;
const turnTotals: number[] = [];
const turnCalibration = new Map<string, { samples: number; wrong: number }>(kinds.map(k => [k, { samples: 0, wrong: 0 }]));
for (let seedNo = 0; seedNo < 3; seedNo++) {
  const scenario = generateScenario({ playMode: 'turn', turnMinutes: 2, seed: `TURN-${seedNo}`, modes: { pres: true, sen: true, hou: true }, network: 'Beacon', assist: 'analyst' });
  const game = new Game(scenario);
  equal(game.turn, 1);
  equal(game.turnMinutes, 2);
  equal(game.t, Math.min(...scenario.contests.map(c => c.closeT)), 'turn mode starts at earliest poll close');
  game.setPlaying(true);
  equal(game.playing, false, 'turn mode cannot start the live clock');
  const startT = game.t;
  game.tick(100);
  game.stepNextBatch();
  {
    // Strict turns: a normal turn advances EXACTLY turnMinutes, even when nothing reports in that window.
    const strict = new Game(generateScenario({ seed: "STRICT", playMode: "turn", turnMinutes: 5, modes: { pres: true, sen: true, hou: true }, network: "T", assist: "rookie" }));
    for (let i = 0; i < 40; i++) {
      const from = strict.t;
      const r = strict.endTurn()!;
      equal([r.fromT, r.toT, r.skipped], [from, from + 5, 0], `strict turn ${i + 1} must be exactly 5 minutes`);
    }
    const before = strict.t;
    const quiet = strict.endTurn({ skipQuiet: true })!;
    ok(quiet.toT >= before + 5, "skipQuiet never shortens a turn");
  }
  {
    const setup = { seed: 'SKIP-UNCALLED', playMode: 'turn' as const, turnMinutes: 5, modes: { pres: true, sen: true, hou: true }, network: 'T', assist: 'rookie' as const };
    const regular = new Game(generateScenario(setup));
    const uncalled = new Game(generateScenario(setup));
    const internals = (g: Game) => g as unknown as { events: { t: number; ci: number }[]; eventPtr: number };
    let checked = false;
    for (let turn = 0; turn < 200 && !checked; turn++) {
      for (const c of regular.contests) {
        if (c.closeT <= regular.t && c.model && !regular.calls.has(c.id)) {
          regular.call(c.id, c.model.winner);
          uncalled.call(c.id, c.model.winner);
        }
      }
      const { events, eventPtr } = internals(regular);
      const nextBatch = events[eventPtr];
      const hasCall = (g: Game, ci: number) => g.calls.has(g.contests[ci].id) || g.contests[ci].rivalCalls.some(Boolean);
      const nextUncalledBatch = events.find((event, index) => index >= eventPtr && !hasCall(regular, event.ci));
      if (nextBatch && hasCall(regular, nextBatch.ci) && nextUncalledBatch && Math.ceil(nextUncalledBatch.t / 5) * 5 > Math.ceil(nextBatch.t / 5) * 5) {
        const ordinary = regular.endTurn({ skipQuiet: true })!;
        const filtered = uncalled.endTurn({ skipQuiet: true, skipCalledRaces: true })!;
        equal(ordinary.toT, Math.ceil(nextBatch.t / 5) * 5, 'default skip targets the next vote batch in any race');
        equal(filtered.toT, Math.ceil(nextUncalledBatch.t / 5) * 5, 'uncalled mode targets a batch in a race without our call');
        ok(filtered.toT > ordinary.toT, 'uncalled mode skips vote batches in called races');
        checked = true;
      } else {
        regular.endTurn();
        uncalled.endTurn();
      }
    }
    ok(checked, 'fixture contains a called-race batch before the next uncalled-race batch');
  }
  game.skipToNextClose();
  game.jumpTo(30000);
  equal(game.t, startT, 'live advancement controls are no-ops in turn mode');

  const observedReady = new Set<string>();
  let sameTurnPlayerFirstCalls = 0;
  let turns = 0;
  const guard = 5000;
  while (!game.isFinished() && turns < guard) {
    const fromT = game.t;
    const playerCalls = new Map<string, number>();
    // Take a confidently supported call before the rival phase when one is available.
    const scoopThreshold = Math.min(...scenario.rivals.map(r => r.boldness));
    const scoopTarget = game.contests.find(c => c.closeT <= fromT && c.model && c.model.p >= scoopThreshold && !c.rivalCalls.some(Boolean) && !game.calls.has(c.id));
    if (scoopTarget) {
      const cand = scoopTarget.model!.winner;
      equal(game.call(scoopTarget.id, cand).ok, true);
      playerCalls.set(scoopTarget.id, fromT);
    }
    const report = game.endTurn({ skipQuiet: true });
    if (!report) throw new Error(`seed ${seedNo}: expected another turn`);
    turns++;
    ok(report.batches >= 1, `seed ${seedNo}: turn ${report.turn} processed no batches`);
    ok(report.toT >= fromT + 2, `seed ${seedNo}: turn did not advance by at least turnMinutes`);
    for (const entry of report.rivalCalls) {
      const c = game.byId.get(entry.contestId)!;
      const rivalRecord = c.rivalCalls[entry.rival]!;
      ok(rivalRecord.t > report.fromT, `seed ${seedNo}: rival call was not timestamped after turn start`);
      ok(game.alerts.some(a => a.kind === 'rival' && a.contestId === entry.contestId && a.t === report.toT), 'rival alert must use turn end time');
      if (playerCalls.has(entry.contestId)) {
        ok(playerCalls.get(entry.contestId)! < rivalRecord.t, 'player call should precede rival call in the same turn');
        sameTurnPlayerFirstCalls++;
      }
    }
    for (const c of game.contests) {
      if (!c.model || c.model.p < 0.995 || observedReady.has(c.id)) continue;
      observedReady.add(c.id);
      const bucket = turnCalibration.get(c.kind)!;
      bucket.samples++;
      if (c.model.winner !== c.winner) bucket.wrong++;
    }
  }
  ok(turns < guard, `seed ${seedNo}: exceeded ${guard} turns`);
  ok(sameTurnPlayerFirstCalls > 0, `seed ${seedNo}: did not exercise a player-first same-turn rival call`);
  ok(game.isFinished(), `seed ${seedNo}: turn-driven game did not finish`);
  equal(game.endTurn(), null, 'endTurn returns null after all batches are processed');
  for (const c of game.contests) equal(c.votes, c.finalVotes, `turn seed ${seedNo}: engine totals in ${c.id}`);
  turnTotals.push(turns);
}
{
  // Only 3 turn-mode seeds, so per-kind samples are tiny; assert on the aggregate (the 30-seed live run below checks per kind).
  const all = [...turnCalibration.values()];
  const n = all.reduce((x, i) => x + i.samples, 0);
  const w = all.reduce((x, i) => x + i.wrong, 0);
  ok(!n || w / n <= 0.005, `turn confidence calibration exceeded 0.5% wrong rate (${w}/${n})`);
}
console.log(`Turn mode completion: ${turnTotals.join(', ')} turns for seeds 0-2 (total ${turnTotals.reduce((a, b) => a + b, 0)}).`);
console.log(`Turn mode calibration: ${[...turnCalibration].map(([kind, item]) => `${kind} ${item.wrong}/${item.samples}`).join(', ')}.`);

const calibration = new Map<string, { samples: number; wrong: number; firstPct: number[]; wrongExamples: string[] }>(kinds.map(k => [k, { samples: 0, wrong: 0, firstPct: [], wrongExamples: [] }]));
const archetypes = new Map<string, number>();
const senateWrongParty = new Map<string, number>();
let thirdPartyWins = 0;
const realism = new Map<string, number>();
const seedCount = 30;
let heldSeatsSample = 0;
let independentHoldoversSample = 0;
let maxIndependentHoldovers = 0;
for (let seedNo = 0; seedNo < seedCount; seedNo++) {
  const scenario = generateScenario({ seed: `SIM-${seedNo}`, modes: { pres: true, sen: true, hou: true }, network: 'Beacon', assist: 'analyst' });
  archetypes.set(scenario.env.archetype, (archetypes.get(scenario.env.archetype) ?? 0) + 1);
  const pres = scenario.contests.filter(c => c.kind === 'PRES');
  const cds = scenario.contests.filter(c => c.kind === 'PRES_CD');
  const senate = scenario.contests.filter(c => c.kind === 'SEN');
  const house = scenario.contests.filter(c => c.kind === 'HOU');
  equal(pres.length, 51, `seed ${seedNo}: presidential contest count`);
  equal(cds.length, 5, `seed ${seedNo}: presidential district count`);
  equal(house.length, 435, `seed ${seedNo}: House contest count`);
  ok(senate.length >= 32 && senate.length <= 36, `seed ${seedNo}: Senate contest count`);
  ok(senate.every(c => c.state !== 'DC'), `seed ${seedNo}: no DC Senate contest`);
  equal(new Set(senate.map(c => c.state)).size, senate.length, `seed ${seedNo}: unique Senate state races`);
  equal(scenario.senBase.up, senate.length, `seed ${seedNo}: seats up match Senate contests`);
  equal(scenario.senBase.dHold + scenario.senBase.rHold + scenario.senBase.iHoldD + scenario.senBase.iHoldR + senate.length, 100, `seed ${seedNo}: exactly 100 Senate seats`);
  const held = 100 - senate.length;
  const independentHeld = scenario.senBase.iHoldD + scenario.senBase.iHoldR;
  heldSeatsSample += held;
  independentHoldoversSample += independentHeld;
  maxIndependentHoldovers = Math.max(maxIndependentHoldovers, independentHeld);
  // A broad bound catches the old 50% rate without pinning any seed to an exact random draw.
  ok(independentHeld <= Math.ceil(held * 0.2), `seed ${seedNo}: independent holdovers are a small minority`);
  equal(pres.reduce((n, c) => n + c.ev, 0) + cds.reduce((n, c) => n + c.ev, 0), 538, `seed ${seedNo}: electoral votes`);
  for (const c of scenario.contests) {
    const final = Array(c.cands.length).fill(0) as number[];
    for (const u of c.units) for (const b of u.batches) {
      equal(b.t >= c.closeT && b.t <= 30000, true, `seed ${seedNo}: batch time in ${c.id}`);
      b.votes.forEach((v, i) => { final[i] += v; });
    }
    equal(final, c.finalVotes, `seed ${seedNo}: generated batch sums in ${c.id}`);
    if (c.winner >= 2) thirdPartyWins++;
  }

  const game = new Game(scenario);
  const reached = new Set<string>();
  for (let t = 5; t < scenario.endT + 5; t += 5) {
    game.jumpTo(Math.min(t, scenario.endT));
    for (const c of game.contests) {
      if (seedNo < 3 && c.kind === 'PRES' && ['FL', 'GA', 'PA', 'CA'].includes(c.state)) {
        const offset = game.t - c.closeT;
        if ([60, 180, 600].includes(offset)) realism.set(`${seedNo}:${c.state}:+${offset}`, c.pctIn);
      }
      if (reached.has(c.id) || !c.model || c.model.p < 0.995) continue;
      reached.add(c.id);
      const bucket = calibration.get(c.kind)!;
      bucket.samples++;
      bucket.firstPct.push(c.pctIn);
      if (c.model.winner !== c.winner) {
        bucket.wrong++;
        bucket.wrongExamples.push(`${scenario.env.archetype}:${c.state}`);
        if (c.kind === 'SEN') {
          const party = c.cands[c.winner]?.party ?? '?';
          senateWrongParty.set(party, (senateWrongParty.get(party) ?? 0) + 1);
        }
      }
    }
  }
  game.finishAll();
  equal(game.isFinished(), true, `seed ${seedNo}: all batches processed`);
  for (const c of game.contests) equal(c.votes, c.finalVotes, `seed ${seedNo}: engine totals in ${c.id}`);
}

ok(independentHoldoversSample > 0 && independentHoldoversSample / heldSeatsSample < 0.08, 'independent holdovers remain uncommon across the scenario sample');
console.log(`Independent holdovers: ${independentHoldoversSample}/${heldSeatsSample} (${(100 * independentHoldoversSample / heldSeatsSample).toFixed(1)}%), maximum ${maxIndependentHoldovers} in one Senate.`);
for (const kind of kinds) {
  const item = calibration.get(kind)!;
  item.firstPct.sort((a, b) => a - b);
  const medianPct = item.firstPct.length ? item.firstPct[Math.floor(item.firstPct.length / 2)] : null;
  const wrongRate = item.samples ? item.wrong / item.samples : 0;
  console.log(`${kind} calibration: ${item.wrong}/${item.samples} wrong (${(wrongRate * 100).toFixed(3)}%), median first-call threshold at ${medianPct === null ? 'n/a' : `${(medianPct * 100).toFixed(1)}% counted`}`);
}
console.log(`Ran ${seedCount} generated scenarios. Archetypes: ${[...archetypes].map(([name, n]) => `${name} ${n}`).join(', ')}. Third-party contest wins: ${thirdPartyWins}.`);
console.log(`Senate false calls by actual winner party: ${[...senateWrongParty].map(([party, n]) => `${party} ${n}`).join(', ') || 'none'}.`);
console.log(`Reporting spot checks (seed:state:+minutes pct in): ${[...realism].map(([key, pct]) => `${key} ${(pct * 100).toFixed(1)}%`).join(', ')}.`);
for (const kind of kinds) {
  const item = calibration.get(kind)!;
  ok(!item.samples || item.wrong / item.samples <= 0.005, `${kind} confidence calibration exceeded 0.5% wrong rate (${item.wrongExamples.join(', ')})`);
}
