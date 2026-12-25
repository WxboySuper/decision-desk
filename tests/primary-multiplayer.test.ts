import { DEFAULT_ROOM_OPTIONS, MP_PROTOCOL_VERSION, canJoinRoom, generationForRoom, readPrimaryOptions, type PlayerInfo, type RoomOptions, type TurnResolution } from '../src/shared/protocol';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { primaryStandings } from '../src/sim/primary';
import { buildMpGame, replayLog } from '../src/ui/mp/replay';
import { buildSharedTurnReport } from '../src/ui/mp/shared-report';
import { makeRecord, setupOf } from '../src/ui/saves';
import { MpClient } from '../src/ui/mp/client';
import type { ClientMsg } from '../src/shared/protocol';

const assert = {
  ok(value: unknown, message: string) { if (!value) throw new Error(message); },
  equal(a: unknown, b: unknown, message: string) { if (a !== b) throw new Error(`${message}: ${a} !== ${b}`); },
  deepEqual(a: unknown, b: unknown, message: string) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(message); },
};
const players: PlayerInfo[] = [{ id: 'host', name: 'Capitol News', host: true, connected: true }, { id: 'guest', name: 'Election Desk', host: false, connected: true }];

function primaryObservation(game: Game) {
  return {
    t: game.t,
    turn: game.turn,
    contests: game.contests.map(contest => ({
      id: contest.id,
      votes: contest.votes,
      pctIn: contest.pctIn,
      unitsDone: contest.unitsDone,
      model: contest.model,
      ai: contest.rivalCalls.slice(1),
    })),
    delegates: primaryStandings(game),
    standings: game.standings().map(({ you: _you, ...standing }) => standing).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

for (const version of [1, 2, 3] as const) {
  const primary = readPrimaryOptions({ version, party: 'R', candidates: [' Riley  Monroe ', 'Alex Chen', 'Taylor Evans', 'Morgan Blake', 'Jamie Flores', 'Chris Quinn'] })!;
  assert.ok(primary, 'six customized contenders are valid');
  assert.equal(primary.candidates[0], 'Riley Monroe', 'normalize whitespace at the boundary');
  const options: RoomOptions = { ...DEFAULT_ROOM_OPTIONS('PRIMARYMP'), generationVersion: 3, houseGeographyVersion: 1, primary, modes: { pres: true, sen: false, hou: false }, turnMinutes: 10 };
  assert.ok(canJoinRoom(options, MP_PROTOCOL_VERSION), 'current clients support primaries');
  assert.equal(canJoinRoom(options, 5), false, 'old clients cannot enter primaries');
  assert.equal(canJoinRoom(options, 6), version === 1, 'v1 rooms retain protocol 6');
  assert.equal(canJoinRoom(options, 7), version <= 2, 'v2 rooms retain protocol 7 while shared schedules require protocol 8');
  assert.equal(canJoinRoom(options, 8), true, 'current clients can replay every primary counting version');
  assert.ok(canJoinRoom({ ...DEFAULT_ROOM_OPTIONS('GENERAL'), generationVersion: 3, houseGeographyVersion: 1, tooCloseProjections: false }, 5), 'the release does not exclude existing v3 general clients');
  const timerClient = new MpClient('TEST', 'Timer Desk');
  let submitted: ClientMsg | undefined;
  timerClient.send = message => { submitted = message; };
  timerClient.submitTimedTurn(1, [], version);
  assert.ok(submitted?.type === 'submit', 'the timeout uses the normal submission path');
  assert.equal(submitted?.type === 'submit' && submitted.skipToNextVote, version >= 2, 'v2 and newer primary rooms automatically skip quiet time on timeout');

  function gameFor(index: number) { return buildMpGame(JSON.parse(JSON.stringify(options)), players[index], [players[1 - index]]); }
  const host = gameFor(0), guest = gameFor(1);
  assert.deepEqual(host.scenario.primary?.config, primary, 'host builds exact room config');
  assert.deepEqual(guest.scenario.primary, host.scenario.primary, 'both clients have identical season metadata');
  assert.deepEqual(host.contests.map(c => ({ id: c.id, cands: c.cands, primary: c.primary, units: c.units })), guest.contests.map(c => ({ id: c.id, cands: c.cands, primary: c.primary, units: c.units })), 'every candidate, county, batch and delegate rule matches');

  const log: TurnResolution[] = [];
  const called = new Set<string>();
  let lastFrom = host.t;
  for (let turn = 1; turn <= 100 && !host.isFinished(); turn++) {
    const available = host.contests.filter(c => c.closeT <= host.t && c.total > 0 && !called.has(c.id));
    const picks = available.map(c => { called.add(c.id); return { contestId: c.id, cand: c.model!.winner }; });
    // Different networks can disagree without changing any votes/delegate allocations.
    const entry: TurnResolution = { turn, submissions: { host: picks, guest: picks.map(c => ({ ...c, cand: (c.cand + 1) % primary.candidates.length })) }, skipToNextVote: true };
    log.push(entry);
    lastFrom = host.t;
    assert.equal(replayLog(host, [entry], turn - 1, 'host', [players[1]]), turn, 'host resolves each turn once');
    assert.equal(replayLog(guest, [entry], turn - 1, 'guest', [players[0]]), turn, 'guest resolves each turn once');
    const report = buildSharedTurnReport(host, entry, lastFrom, 'host', players);
    assert.deepEqual(report, buildSharedTurnReport(guest, entry, lastFrom, 'guest', players), 'all viewers receive the same multi-candidate call report');
    for (const call of report.calls) assert.equal(call.candidate.name, primary.candidates[call.candidateIndex], 'same-party contenders retain their own names in shared reports');
    assert.equal(report.presidential.length, 0, 'primary state calls never trigger a 270 projection');
  }
  assert.deepEqual(primaryObservation(host), primaryObservation(guest), 'opposing callers still see identical returns, AI calls and delegates');
  const rejoined = gameFor(1);
  assert.equal(replayLog(rejoined, log, 0, 'guest', [players[0]]), log.length, 'a rejoining player restores every resolved turn');
  assert.deepEqual(primaryObservation(rejoined), primaryObservation(guest), 'rejoin reconstructs the complete primary season position');
  const unchanged = JSON.stringify(primaryObservation(rejoined));
  replayLog(rejoined, log, log.length, 'guest', [players[0]]);
  assert.equal(JSON.stringify(primaryObservation(rejoined)), unchanged, 'duplicate history cannot advance the season');
  assert.ok(called.size > 0, 'test includes real multi-candidate state calls');

  const record = JSON.parse(JSON.stringify(makeRecord(host, 'Primary season')));
  assert.deepEqual(record.setup.primary, primary, 'save retains exact roster, party and primary version');
  assert.equal(record.snapshot.primary.version, version, 'snapshot also retains simulation version');
  assert.ok(/Jan|Feb|Mar|Apr|May|Jun/.test(record.clock), 'save label uses the primary date, not November');
  const restored = Game.restore(generateScenario(record.setup), record.snapshot);
  assert.deepEqual(primaryObservation(restored), primaryObservation(host), 'save/load retains counties and delegates');
  let rejectedMismatch = false;
  try { Game.restore(generateScenario({ ...record.setup, primary: { ...primary, version: version === 1 ? 2 : 1 } }), record.snapshot); } catch { rejectedMismatch = true; }
  assert.ok(rejectedMismatch, 'a snapshot cannot silently restore against different primary counting rules');
  const detached = setupOf(host);
  detached.primary!.candidates[0] = 'Changed elsewhere';
  assert.equal(host.scenario.primary!.config.candidates[0], primary.candidates[0], 'save setup cannot mutate the active roster');
}

const legacyPrimaryOptions = {
  seed: 'PRIMARYV3STORED',
  modes: { pres: true, sen: false, hou: false },
  assist: 'rookie' as const,
  turnMinutes: 5,
  turnSeconds: 0,
  collectiveReports: true,
  tooCloseProjections: true,
  primary: { version: 3 as const, party: 'R' as const, candidates: ['Riley Monroe', 'Alex Chen', 'Taylor Evans', 'Morgan Blake'] },
};
const storedV3Options: RoomOptions = { ...legacyPrimaryOptions, generationVersion: 3 };
const missingGenerationOptions: RoomOptions = { ...legacyPrimaryOptions };
assert.equal(generationForRoom(storedV3Options), 3, 'stored primary rooms retain their explicit generation 3');
assert.equal(generationForRoom(missingGenerationOptions), 3, 'legacy primary rooms without a generation retain generation 3');
const storedV3 = buildMpGame(storedV3Options, players[0], [players[1]]);
const missingV3 = buildMpGame(missingGenerationOptions, players[0], [players[1]]);
assert.equal(JSON.stringify(missingV3.scenario), JSON.stringify(storedV3.scenario), 'missing-version primary rooms reproduce the stored v3 season byte-for-byte');
const v3Log: TurnResolution[] = [];
const v3Called = new Set<string>();
const missingV3Rejoin = buildMpGame(missingGenerationOptions, players[1], [players[0]]);
let missingV3Applied = 0;
for (let turn = 1; turn <= 6 && !storedV3.isFinished(); turn++) {
  const race = storedV3.contests.find(contest => contest.closeT <= storedV3.t && contest.total > 0 && !!contest.model && !v3Called.has(contest.id));
  const hostCalls = race ? [{ contestId: race.id, cand: race.model!.winner }] : [];
  const guestCalls = race ? [{ contestId: race.id, cand: (race.model!.winner + 1) % race.cands.length }] : [];
  if (race) v3Called.add(race.id);
  const entry: TurnResolution = { turn, submissions: { host: hostCalls, guest: guestCalls }, skipToNextVote: true };
  v3Log.push(entry);
  replayLog(storedV3, [entry], turn - 1, players[0].id, [players[1]]);
  replayLog(missingV3, [entry], turn - 1, players[0].id, [players[1]]);
  missingV3Applied = replayLog(missingV3Rejoin, v3Log, missingV3Applied, players[1].id, [players[0]]);
  assert.deepEqual(primaryObservation(missingV3), primaryObservation(storedV3), `stored v3 primary stays identical after turn ${turn}`);
  assert.deepEqual(primaryObservation(missingV3Rejoin), primaryObservation(storedV3), `missing-version primary rejoin stays identical after turn ${turn}`);
}

const v4PrimaryOptions: RoomOptions = {
  ...DEFAULT_ROOM_OPTIONS('PRIMARYV4MP'),
  generationVersion: 4,
  primary: { ...legacyPrimaryOptions.primary },
  modes: { pres: true, sen: false, hou: false },
  turnMinutes: 10,
};
assert.equal(MP_PROTOCOL_VERSION, 21, 'protocol 21 adds v6 counting variation after protocol 20 added random races in the auto feed');
assert.ok(canJoinRoom(v4PrimaryOptions, MP_PROTOCOL_VERSION), 'current clients can join new v4 primary rooms');
assert.equal(canJoinRoom(v4PrimaryOptions, 11), false, 'protocol 11 clients must refresh before joining v4 primary rooms');
assert.equal(canJoinRoom(v4PrimaryOptions, 12), false, 'new rooms require the current geography protocol');
assert.equal(canJoinRoom({ ...v4PrimaryOptions, houseGeographyVersion: 1 }, 12), true, 'existing v4 primary rooms retain protocol 12 support');
assert.equal(canJoinRoom({ ...v4PrimaryOptions, collectiveReports: false }, MP_PROTOCOL_VERSION), false, 'primary rooms require shared reports');
assert.equal(canJoinRoom({ ...v4PrimaryOptions, generationVersion: 2 }, MP_PROTOCOL_VERSION), false, 'primary rooms reject incompatible generation versions');
assert.equal(canJoinRoom({ ...DEFAULT_ROOM_OPTIONS('V4GENERAL11'), generationVersion: 4, houseGeographyVersion: 1 }, 11), true, 'protocol 11 remains compatible with existing v4 general rooms');

const v4Host = buildMpGame(v4PrimaryOptions, players[0], [players[1]]);
const v4Guest = buildMpGame(v4PrimaryOptions, players[1], [players[0]]);
assert.equal(v4Host.scenario.generationVersion, 4, 'primary room uses generation 4');
assert.equal(v4Host.scenario.primary?.config.version, 3, 'primary settings version stays at the solo v4 default');
assert.equal(v4Host.contests[0].primary?.version, 4, 'v4 generation applies the v4 contest rules');
assert.deepEqual(
  v4Host.contests.map(contest => ({ id: contest.id, cands: contest.cands, primary: contest.primary, units: contest.units })),
  v4Guest.contests.map(contest => ({ id: contest.id, cands: contest.cands, primary: contest.primary, units: contest.units })),
  'both v4 clients generate identical candidates, counties, batches and delegate rules',
);
const v4Log: TurnResolution[] = [];
const v4Called = new Set<string>();
const v4Rejoined = buildMpGame(v4PrimaryOptions, players[1], [players[0]]);
let v4RejoinedApplied = 0;
let v4Checkpoints = 0;
for (let turn = 1; turn <= 14 && !v4Host.isFinished(); turn++) {
  const race = v4Host.contests.find(contest => contest.closeT <= v4Host.t && contest.total > 0 && !!contest.model && !v4Called.has(contest.id));
  const hostCalls = race ? [{ contestId: race.id, cand: race.model!.winner }] : [];
  const guestCalls = race ? [{ contestId: race.id, cand: (race.model!.winner + 1) % race.cands.length }] : [];
  if (race) v4Called.add(race.id);
  const entry: TurnResolution = { turn, submissions: { host: hostCalls, guest: guestCalls }, skipToNextVote: true };
  v4Log.push(entry);
  assert.equal(replayLog(v4Host, [entry], turn - 1, players[0].id, [players[1]]), turn, `v4 host applies turn ${turn}`);
  assert.equal(replayLog(v4Guest, [entry], turn - 1, players[1].id, [players[0]]), turn, `v4 guest applies turn ${turn}`);
  v4RejoinedApplied = replayLog(v4Rejoined, v4Log, v4RejoinedApplied, players[1].id, [players[0]]);
  if ([1, 3, 6, 10, 14].includes(turn)) {
    assert.deepEqual(primaryObservation(v4Host), primaryObservation(v4Guest), `v4 clients agree on contest models and rival standings after turn ${turn}`);
    assert.deepEqual(primaryObservation(v4Rejoined), primaryObservation(v4Guest), `v4 rejoin restores contest models and rival standings after turn ${turn}`);
    v4Checkpoints++;
  }
}
assert.ok(v4Checkpoints >= 4, 'v4 replay checks several turns');

// A timed v2 submission uses the ordinary safe quiet-skip logic: an uncalled,
// polls-closed state awaiting its first returns cannot be bypassed by other calls.
const timed = generateScenario({ seed: 'TIMEDPRIMARY', network: players[0].name, humanRivals: [players[1].name], aiRivalCount: 0, modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: 'turn', turnMinutes: 10, primary: { version: 2, party: 'D', candidates: ['Alex North', 'Jordan South'] } });
timed.contests = timed.contests.slice(0, 3).map((contest, index) => {
  const unit = { ...contest.units[0], expected: 140, batches: index === 0 ? [{ t: 1, type: 0 as const, votes: [40, 30] }, { t: 50, type: 1 as const, votes: [40, 30] }] : [{ t: index === 1 ? 30 : 1001, type: 0 as const, votes: [80, 60] }] };
  return { ...contest, closeT: index < 2 ? 0 : 1000, units: [unit], finalVotes: [80, 60], winner: 0 };
});
timed.endT = 1002;
const timedHost = new Game(timed);
replayLog(timedHost, [{ turn: 1, submissions: { host: [], guest: [] }, skipToNextVote: true }], 0, 'host', [players[1]]);
assert.equal(timedHost.t, 10, 'first timeout gets the first returns');
const timer = new MpClient('TEST', 'Timer Desk');
const messages: ClientMsg[] = [];
timer.send = message => { messages.push(message); };
timer.submitTimedTurn(2, [{ contestId: timedHost.contests[0].id, cand: 0 }], 2);
const message = messages[0];
if (message.type !== 'submit') throw new Error('Expected timed submission');
replayLog(timedHost, [{ turn: message.turn, submissions: { host: message.calls, guest: message.calls }, skipToNextVote: message.skipToNextVote }], 1, 'host', [players[1]]);
assert.equal(timedHost.t, 30, 'timeout cannot jump over an uncalled open contest to the next contest date');
assert.ok(timedHost.contests[1].total > 0, 'the waiting state receives its first returns');
assert.equal(timedHost.contests[2].total, 0, 'future state stays unopened');

for (const generationVersion of [1, 2, 3] as const) {
  const general = buildMpGame({ ...DEFAULT_ROOM_OPTIONS('LEGACYMP'), generationVersion, houseGeographyVersion: 1 }, players[0], [players[1]]);
  assert.equal(general.scenario.primary, undefined, `general generation ${generationVersion} does not become a primary`);
  assert.equal(setupOf(general).primary, undefined, `general generation ${generationVersion} saves keep their original shape`);
}
console.log('Primary multiplayer passed: v3 compatibility, v4 deterministic turns, model and rival replay, protocol gates, primary saves and general-room compatibility.');
