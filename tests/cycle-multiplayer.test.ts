import assert from 'node:assert/strict';
import { DEFAULT_ROOM_OPTIONS, MP_PROTOCOL_VERSION, canJoinRoom, generationForRoom, readCycleOptions, type PlayerInfo, type RoomOptions, type TurnResolution } from '../src/shared/protocol';
import { applyCycleResolution, buildMpCycle, currentCycleGame, replayCycleLog } from '../src/ui/mp/replay';
import { replaySharedCycleReports } from '../src/ui/mp/shared-report';

const cycleOptions = { version: 1 as const, parties: ['D'] as ('D' | 'R')[], newsLevel: 'minimal' as const };
const players: PlayerInfo[] = [
  { id: 'a', name: 'Desk A', host: true, connected: true },
  { id: 'b', name: 'Desk B', host: false, connected: true },
];
const options: RoomOptions = { ...DEFAULT_ROOM_OPTIONS('CYCLEMP'), generationVersion: 5, cycle: cycleOptions, modes: { pres: true, sen: false, hou: false } };
const normalizePlayer = (value: unknown): unknown => {
  if (typeof value === 'string') return value === 'Desk A' || value === 'Desk B' ? 'Network' : value;
  if (Array.isArray(value)) return value.map(normalizePlayer);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizePlayer(item)]));
  return value;
};

assert.deepEqual(readCycleOptions(cycleOptions), cycleOptions);
for (const invalid of [null, {}, { ...cycleOptions, version: 2 }, { ...cycleOptions, parties: [] }, { ...cycleOptions, parties: ['D', 'D'] }, { ...cycleOptions, parties: ['I'] }, { ...cycleOptions, newsLevel: 'loud' }]) assert.equal(readCycleOptions(invalid), null);
assert.equal(generationForRoom(options), 5);
assert.ok(canJoinRoom(options, MP_PROTOCOL_VERSION));
for (const version of [undefined, 1, 5, 14, 15]) assert.equal(canJoinRoom(options, version), false, `protocol ${version} cannot join cycle rooms`);
assert.equal(canJoinRoom({ ...options, collectiveReports: false }, 16), false);
assert.equal(canJoinRoom({ ...options, primary: { version: 1, party: 'D', candidates: ['A', 'B'] } }, 16), false);
assert.equal(canJoinRoom({ ...options, houseGeographyVersion: 2, watch: { observer: {} as never } }, 16), true, 'an existing geography 2 cycle can be watched as a party');
assert.equal(canJoinRoom({ ...options, watch: { observer: {} as never } }, MP_PROTOCOL_VERSION), true, 'a new geography 3 cycle can be watched as a party');
assert.equal(canJoinRoom({ ...options, watch: { observer: {} as never } }, 17), false, 'protocol 17 clients cannot watch geography 3 cycles');

const a = buildMpCycle(options, players[0], [players[1]]);
const b = buildMpCycle(options, players[1], [players[0]]);
assert.deepEqual(a.primary.contests.map(c => ({ id: c.id, cands: c.cands, units: c.units })), b.primary.contests.map(c => ({ id: c.id, cands: c.cands, units: c.units })));
const primaryEntry: TurnResolution = { turn: 1, submissions: { a: [], b: [] }, skipToNextVote: true };
const log: TurnResolution[] = [primaryEntry];
replayCycleLog(a, [primaryEntry], 0, 'a', [players[1]]);
replayCycleLog(b, [primaryEntry], 0, 'b', [players[0]]);
// Force the expensive primary season to its finished state in this focused protocol test.
a.primary.finishAll();
b.primary.finishAll();
assert.equal(a.stage, 'primaries', 'the server log does not advance conventions');
const primaryBoundary = log.length;
// The next logged turn advances the clients locally through convention and recap.
const generalEntry: TurnResolution = { turn: primaryBoundary + 1, submissions: { a: [], b: [] }, skipToNextVote: true };
log.push(generalEntry);
replayCycleLog(a, [generalEntry], primaryBoundary, 'a', [players[1]]);
replayCycleLog(b, [generalEntry], primaryBoundary, 'b', [players[0]]);
assert.equal(a.stage, 'general');
assert.deepEqual(normalizePlayer(currentCycleGame(a).scenario), normalizePlayer(currentCycleGame(b).scenario));
assert.deepEqual(normalizePlayer(a.snapshot()), normalizePlayer(b.snapshot()));
const late = buildMpCycle(options, players[0], [players[1]]);
assert.equal(replayCycleLog(late, [primaryEntry], 0, 'a', [players[1]]), 1);
late.primary.finishAll();
assert.equal(replayCycleLog(late, [generalEntry], 1, 'a', [players[1]]), 2);
assert.deepEqual(normalizePlayer(late.snapshot()), normalizePlayer(a.snapshot()), 'late replay reconstructs the live cycle');
const reportCycle = buildMpCycle(options, players[0], [players[1]]);
const reports = replaySharedCycleReports(reportCycle, [primaryEntry], 0, 'a', players, new Set());
assert.equal(reports.applied, 1);
assert.equal(reports.snapshots.length, 1);
const callCycle = buildMpCycle(options, players[0], [players[1]]);
const primaryRace = callCycle.primary.contests[0];
applyCycleResolution(callCycle, { turn: 1, submissions: { a: [{ contestId: primaryRace.id, cand: primaryRace.winner }] } }, 'a', [players[1]]);
assert.equal(callCycle.primary.calls.has(primaryRace.id), true, 'primary calls apply in cycle rooms');
callCycle.primary.finishAll();
callCycle.beginConventions();
while (callCycle.stage === 'convention') callCycle.nextConvention();
const general = callCycle.startGeneral();
const generalRace = general.contests[0];
applyCycleResolution(callCycle, { turn: 2, submissions: { a: [{ contestId: generalRace.id, cand: generalRace.winner }] } }, 'a', [players[1]]);
assert.equal(general.calls.has(generalRace.id), true, 'general calls apply after the cycle boundary');
