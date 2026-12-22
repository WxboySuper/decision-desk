import { generateScenario } from '../src/sim/generate';
import { Game, modelFor } from '../src/sim/engine';
import { GOVERNOR_STATES_2028 } from '../src/sim/data';
import type { SetupOptions } from '../src/sim/types';
import { DEFAULT_ROOM_OPTIONS, MP_PROTOCOL_VERSION, canJoinRoom, type PlayerInfo, type TurnResolution } from '../src/shared/protocol';
import { buildMpGame, replayLog } from '../src/ui/mp/replay';
import { makeRecord } from '../src/ui/saves';

const assert = {
  ok(value: unknown, message = 'expected truthy value') { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'values must match') { if (!Object.is(actual, expected)) throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`); },
  deepEqual(actual: unknown, expected: unknown, message = 'structures must match') { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message); },
};

const base: SetupOptions = { seed: 'GOVERNOR2028', network: 'Election Desk', assist: 'rookie', modes: { pres: true, sen: true, hou: true }, playMode: 'turn', turnMinutes: 5 };
const federal = generateScenario(base);
const expanded = generateScenario({ ...base, modes: { ...base.modes, gov: true } });
assert.deepEqual(expanded.contests.filter(c => c.kind !== 'GOV'), federal.contests, 'adding governors preserves the entire federal generation and random stream');
assert.deepEqual(expanded.senBase, federal.senBase, 'adding governors does not alter Senate holdovers');
assert.deepEqual(expanded.env, federal.env, 'adding governors does not redraw the environment');
assert.deepEqual(generateScenario({ ...base, modes: { ...base.modes, gov: true } }), expanded, 'governor nights are deterministic');
const governors = expanded.contests.filter(c => c.kind === 'GOV');
assert.deepEqual(governors.map(c => c.state).sort(), [...GOVERNOR_STATES_2028].sort());
assert.equal(governors.length, 11);
assert.equal(governors.some(c => c.state === 'DC'), false);
for (const c of governors) {
  assert.equal(c.title, `${c.stateName} — Governor`);
  assert.equal(c.ev, 0);
  assert.equal(c.weight, 150);
  assert.equal(c.unitWord, 'counties');
  assert.ok(c.units.every(u => /^\d{5}$/.test(u.fips ?? '')), `${c.state} every county is mapped`);
  assert.equal(new Set(c.units.map(u => u.fips)).size, c.units.length);
  assert.ok(c.units.every(u => u.batches.every(b => b.t >= c.closeT)), `${c.state} has no returns before polls close`);
  assert.ok(c.units.every(u => new Set(u.batches.map(b => b.type)).size === 3), `${c.state} includes early, election-day and late returns`);
  assert.ok(c.units.some(u => u.batches.length > 3), `${c.state} uses county-level batch timing`);
  assert.ok(c.units.every(u => u.batches.every(b => b.votes.every(v => Number.isInteger(v) && v >= 0))), `${c.state} has valid conserved vote counts`);
  const totals = c.cands.map((_, i) => c.units.reduce((sum, u) => sum + u.batches.reduce((n, b) => n + b.votes[i], 0), 0));
  assert.deepEqual(c.finalVotes, totals);
  const incumbent = c.cands.find(candidate => candidate.incumbent);
  assert.equal(incumbent?.party ?? null, c.incumbentParty, 'incumbent marker matches hold/flip baseline');
}
const game = new Game(expanded);
assert.deepEqual(game.tally('GOV'), { called: [0, 0, 0], leading: [0, 0, 0], needed: 0, total: 11 }, 'governors have no national majority or holdover tally');
while (game.t < 180) game.endTurn();
const nc = game.byId.get('GOV-NC')!;
assert.ok(nc.total > 0 && nc.pctIn < 1, 'governor returns arrive gradually');
const observedModel = modelFor(nc, 3);
const hiddenChanged = structuredClone(nc);
hiddenChanged.winner = (hiddenChanged.winner + 1) % hiddenChanged.cands.length;
hiddenChanged.finalVotes.reverse();
for (const u of hiddenChanged.units) for (const batch of u.batches) batch.votes.reverse();
assert.deepEqual(modelFor(hiddenChanged, 3), observedModel, 'governor model never reads hidden final counts or unreported votes');
assert.ok(game.call(nc.id, 0).ok);
assert.equal(game.tally('GOV').called[0], 1);
assert.equal(game.tally('GOV').called.reduce((a, b) => a + b, 0), 1);
assert.ok(!game.alerts.some(a => a.kind === 'chamber' && a.text.includes('GOV')), 'governorships never trigger a fake control/majority announcement');
const saved = JSON.parse(JSON.stringify(makeRecord(game, 'Governor race')));
assert.equal(saved.setup.modes.gov, true, 'save metadata retains governor coverage');
const restored = Game.restore(generateScenario(saved.setup), saved.snapshot);
assert.deepEqual(restored.snapshot(), game.snapshot(), 'restoring preserves every return, model and call');
restored.finishAll();
for (const c of restored.contests.filter(c => c.kind === 'GOV')) {
  assert.deepEqual(c.votes, c.finalVotes);
  assert.equal(c.model!.winner, c.winner);
  assert.equal(c.unitsDone, c.units.length);
  assert.equal(c.model!.remaining, 0);
}
const solo = new Game(generateScenario({ ...base, modes: { pres: false, sen: false, hou: false, gov: true } }));
assert.equal(solo.contests.length, 11, 'governor-only nights are supported');
solo.finishAll();
for (const c of solo.contests) assert.ok(solo.call(c.id, c.winner).ok);
assert.equal(solo.score().correct, 11);
assert.equal(solo.tally('GOV').called.reduce((a, b) => a + b, 0), 11);
assert.equal(solo.alerts.some(a => a.kind === 'chamber' && a.text.includes('GOV')), false);

const old = new Game(generateScenario(base));
old.endTurn();
const oldRecord = JSON.parse(JSON.stringify(makeRecord(old, 'Existing night')));
assert.equal(oldRecord.setup.modes.gov, undefined, 'old nights do not silently gain governors');
assert.deepEqual(Game.restore(generateScenario(oldRecord.setup), oldRecord.snapshot).snapshot(), old.snapshot());

const players: PlayerInfo[] = [{ id: 'a', name: 'Desk A', host: true, connected: true }, { id: 'b', name: 'Desk B', host: false, connected: true }];
const options = { ...DEFAULT_ROOM_OPTIONS('GOVERNOR2028'), modes: { pres: false, sen: false, hou: false, gov: true } };
assert.ok(canJoinRoom(options, MP_PROTOCOL_VERSION));
assert.equal(canJoinRoom(options, 8), false, 'old clients cannot silently omit governor contests');
assert.ok(canJoinRoom({ ...DEFAULT_ROOM_OPTIONS('OLD'), generationVersion: 3, houseGeographyVersion: 1, tooCloseProjections: false }, 5), 'old v3 general-election rooms keep their existing protocol support');
const host = buildMpGame(options, players[0], [players[1]]);
const guest = buildMpGame(JSON.parse(JSON.stringify(options)), players[1], [players[0]]);
assert.deepEqual(host.contests, guest.contests, 'every multiplayer client builds identical governor geography and votes');
const log: TurnResolution[] = [{ turn: 1, submissions: { a: [{ contestId: 'GOV-IN', cand: 0 }], b: [{ contestId: 'GOV-IN', cand: 1 }] } }];
replayLog(host, log, 0, 'a', [players[1]]);
replayLog(guest, log, 0, 'b', [players[0]]);
assert.equal(host.calls.get('GOV-IN')?.cand, 0);
assert.equal(guest.byId.get('GOV-IN')!.rivalCalls[0]?.cand, 0);
assert.equal(guest.calls.get('GOV-IN')?.cand, 1);
assert.deepEqual(host.contests.map(c => c.votes), guest.contests.map(c => c.votes), 'networks see the same reported governor results');
const rejoined = buildMpGame(options, players[0], [players[1]]);
replayLog(rejoined, log, 0, 'a', [players[1]]);
assert.deepEqual(rejoined.snapshot(), host.snapshot(), 'rejoin reproduces governor calls and vote progression exactly');
console.log('Governor coverage passed: 11 state races, county batches/model, independent generation, tally/scoring, saves and multiplayer replay.');
