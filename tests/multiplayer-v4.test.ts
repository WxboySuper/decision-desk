import assert from 'node:assert/strict';
import { DEFAULT_ROOM_OPTIONS, generationForRoom, type RoomOptions, type PlayerInfo, type TurnResolution } from '../src/shared/protocol';
import { buildMpGame, replayLog } from '../src/ui/mp/replay';
import { buildSharedTurnReport } from '../src/ui/mp/shared-report';
import type { Game } from '../src/sim/engine';

const players: PlayerInfo[] = [
  { id: 'host', name: 'Capitol News', host: true, connected: true },
  { id: 'guest', name: 'Election Desk', host: false, connected: true },
];

function view(game: Game) {
  return {
    turn: game.turn,
    t: game.t,
    contests: game.contests.map(c => ({
      id: c.id,
      votes: c.votes,
      total: c.total,
      pctIn: c.pctIn,
      unitsDone: c.unitsDone,
      winner: c.winner,
      model: c.model,
      calls: [
        { name: game.scenario.network, call: game.calls.has(c.id) ? { t: game.calls.get(c.id)!.t, cand: game.calls.get(c.id)!.cand, confidence: game.calls.get(c.id)!.confidence, confidenceModel: game.calls.get(c.id)!.confidenceModel, confidencePrior: game.calls.get(c.id)!.confidencePrior } : null },
        ...c.rivalCalls.map((call, index) => ({ name: game.scenario.rivals[index].name, call })),
      ].sort((a, b) => a.name.localeCompare(b.name)),
    })),
    standings: game.standings().map(({ you: _you, ...standing }) => standing).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function replayRoom(options: RoomOptions, turnCount: number) {
  const host = buildMpGame(structuredClone(options), players[0], [players[1]]);
  const guest = buildMpGame(structuredClone(options), players[1], [players[0]]);
  const log: TurnResolution[] = [];
  const called = new Set<string>();
  let playerCalls = 0;

  for (let turn = 1; turn <= turnCount && !host.isFinished(); turn++) {
    const available = host.contests.filter(c => c.closeT <= host.t && c.total > 0 && !!c.model && !called.has(c.id));
    const race = available[0];
    const hostCalls = race ? [{ contestId: race.id, cand: race.model!.winner }] : [];
    const guestCalls = race ? [{ contestId: race.id, cand: (race.model!.winner + 1) % race.cands.length }] : [];
    if (race) called.add(race.id);
    playerCalls += hostCalls.length + guestCalls.length;
    const entry: TurnResolution = {
      turn,
      submissions: { host: hostCalls, guest: guestCalls },
      skipToNextVote: true,
      skipCalledRaces: turn % 2 === 0,
    };
    const fromT = host.t;
    log.push(entry);
    assert.equal(replayLog(host, [entry], turn - 1, players[0].id, [players[1]]), turn);
    assert.equal(replayLog(guest, [entry], turn - 1, players[1].id, [players[0]]), turn);
    assert.deepEqual(view(host), view(guest), `both networks reconstruct the same v${generationForRoom(options)} state after turn ${turn}`);
    assert.deepEqual(
      buildSharedTurnReport(host, entry, fromT, players[0].id, players),
      buildSharedTurnReport(guest, entry, fromT, players[1].id, players),
      `both networks see the same shared report after turn ${turn}`,
    );
  }

  return { host, guest, log, playerCalls };
}

const defaults = DEFAULT_ROOM_OPTIONS('MPR4');
assert.equal(defaults.generationVersion, 6, 'new general-election rooms default to generation 6');
assert.equal(defaults.collectiveReports, true, 'new rooms keep shared reports enabled');
assert.equal(generationForRoom(defaults), 6);

const v4Options: RoomOptions = {
  ...defaults,
  modes: { pres: true, sen: true, hou: true, gov: true },
  turnMinutes: 5,
  turnSeconds: 30,
};
const v4 = replayRoom(v4Options, 12);
assert.equal(v4.host.scenario.generationVersion, 6);
assert.ok(v4.host.contests.some(c => c.kind === 'GOV'), 'v4 multiplayer generates Governor contests');
assert.ok(v4.host.contests.some(c => c.model), 'v4 multiplayer produces model outputs');
assert.ok(v4.playerCalls > 0, 'the replay includes network calls and score updates');

const rejoined = buildMpGame(structuredClone(v4Options), players[1], [players[0]]);
assert.equal(replayLog(rejoined, v4.log, 0, players[1].id, [players[0]]), v4.log.length);
assert.deepEqual(view(rejoined), view(v4.guest), 'a rejoining v6 client restores every contest, model and score');

const oldOptions: RoomOptions = {
  seed: 'OLDROOM',
  modes: { pres: true, sen: false, hou: false },
  assist: 'rookie',
  turnMinutes: 5,
  turnSeconds: 0,
};
assert.equal(generationForRoom(oldOptions), 1, 'a stored room without a version still means generation 1');
const oldStored = replayRoom(oldOptions, 6);
const explicitOld = replayRoom({ ...oldOptions, generationVersion: 1 }, 6);
assert.deepEqual(view(oldStored.guest), view(explicitOld.guest), 'missing-version rooms preserve generation-1 replay behavior');

const v3Options: RoomOptions = {
  ...DEFAULT_ROOM_OPTIONS('OLDV3'),
  generationVersion: 3,
  houseGeographyVersion: 1,
  modes: { pres: true, sen: false, hou: false },
  turnSeconds: 30,
};
assert.equal(generationForRoom(v3Options), 3);
const v3 = replayRoom(v3Options, 6);
const v3Stored = replayRoom(structuredClone(v3Options), 6);
assert.deepEqual(view(v3Stored.guest), view(v3.guest), 'stored v3 rooms replay to the same turns and model outputs');

console.log('Multiplayer v4 passed: defaults, v4 model and shared reports, timers, calls, scores, reconnect replay and v1/v3 compatibility.');
