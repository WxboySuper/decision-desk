import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function loadTypeScript(path, dependencies = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => {
    if (!(name in dependencies)) throw new Error(`Unexpected runtime import ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}
const broadcast = loadTypeScript('../src/shared/broadcast.ts');
const protocol = loadTypeScript('../src/shared/protocol.ts', { './broadcast': broadcast });
const validation = loadTypeScript('../src/worker/broadcast-validation.ts', { '../shared/broadcast': broadcast });
const clockModule = await import('../src/shared/broadcast-clock.ts');
const engineModule = await import('../src/sim/engine.ts');
const scenarioModule = await import('../src/shared/broadcast-scenario.ts');
const broadcastRoom = loadTypeScript('../src/worker/broadcast-room.ts', { '../shared/broadcast': broadcast, '../shared/broadcast-clock': clockModule, '../sim/engine': engineModule });
const watchClock = loadTypeScript('../src/worker/watch-clock.ts', { '../sim/engine': (() => { const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 15, 60, 300]; const SLOW_SPEEDS = [0.05, 0.025, 1 / 60]; return { SPEEDS, SLOW_SPEEDS, speedValue: idx => idx >= 0 ? SPEEDS[idx] : SLOW_SPEEDS[-idx - 1] }; })() });
const { Room } = loadTypeScript('../src/worker/room.ts', { '../shared/broadcast-clock': clockModule, '../shared/broadcast-scenario': scenarioModule, 'cloudflare:workers': { DurableObject: class {} }, './broadcast-room': broadcastRoom, './broadcast-validation': validation, '../shared/protocol': protocol, '../shared/watch': loadTypeScript('../src/shared/watch.ts'), './watch-clock': watchClock });

let now = 1_000_000;
const originalNow = Date.now;
Date.now = () => now;
class Socket {
  readyState = 1;
  messages = [];
  attachment = { playerId: '' };
  constructor(state) { this.state = state; }
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attachment); }
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close() { this.readyState = 3; }
  last(type) { return this.messages.filter(message => message.type === type).at(-1); }
}
function stateFor() {
  const state = { value: null, sockets: [], alarmAt: null };
  state.storage = {
    async get(key) {
      if (Array.isArray(key)) {
        const result = new Map();
        for (const item of key) if (state.value !== undefined && state.value !== null) result.set(item, structuredClone(state.value));
        return result;
      }
      return state.value && structuredClone(state.value);
    },
    async put(_key, value) { state.value = structuredClone(value); },
    async setAlarm(at) { state.alarmAt = at; },
    async deleteAll() { state.value = undefined; },
  };
  state.getWebSockets = () => state.sockets;
  return state;
}
async function fixture({ watch = false, primary = false, cycle = false, protocolVersion = 15 } = {}) {
  const state = stateFor();
  const room = new Room(state, {});
  const options = { ...protocol.DEFAULT_ROOM_OPTIONS('SPECTATE'), generationVersion: 3, houseGeographyVersion: 1, collectiveReports: true, tooCloseProjections: false, ...(watch ? { watch: { observer: {} } } : {}), ...(cycle ? { generationVersion: 5, cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, modes: { pres: true, sen: false, hou: false } } : {}), ...(primary ? { primary: { version: 1, party: 'D', candidates: ['First', 'Second'] }, modes: { pres: true, sen: false, hou: false } } : {}) };
  const response = await room.fetch(new Request('https://room/__create', { method: 'POST', body: JSON.stringify({ code: 'SPECTATE', options }) }));
  assert.equal(response.status, 201);
  const join = async (name, playerId, spectate = false, resumeToken) => {
    const socket = new Socket(state); state.sockets.push(socket);
    await room.webSocketMessage(socket, JSON.stringify({ type: 'join', name, playerId, ...(resumeToken ? { resumeToken } : {}), protocolVersion, ...(spectate ? { spectate: true } : {}) }));
    return socket;
  };
  const a = await join('Player A'), b = await join('Player B');
  const send = (socket, message) => room.webSocketMessage(socket, JSON.stringify(message));
  return { state, room, a, b, join, send };
}
try {
  const f = await fixture();
  const lobbyWatcher = await f.join('Player A', undefined, true);
  const spectatorId = lobbyWatcher.attachment.playerId;
  assert.equal(f.state.value.players.length, 2);
  assert.equal(f.state.value.spectators.length, 1);
  assert.equal(lobbyWatcher.last('lobby').players.length, 2);
  assert.equal(lobbyWatcher.last('lobby').spectators, 1);
  assert.notEqual(f.a.attachment.playerId, spectatorId);
  assert.notEqual(f.state.value.spectators[0].name, 'Player A');
  assert.equal(f.state.value.players[0].host, true);
  await f.send(lobbyWatcher, { type: 'start' });
  assert.equal(lobbyWatcher.last('error').message, 'Spectators cannot send room actions.');
  await f.send(f.a, { type: 'start' });
  assert.equal(lobbyWatcher.last('started').spectators, 1);
  assert.equal(lobbyWatcher.last('started').players.length, 2);

  await f.send(f.a, { type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand: 0 }] });
  assert.equal(lobbyWatcher.messages.some(message => JSON.stringify(message).includes('PRES-OH')), false, 'unresolved calls never reach spectators');
  await f.send(f.b, { type: 'submit', turn: 1, calls: [] });
  assert.equal(f.state.value.history.length, 1, 'spectators do not block turn resolution');
  assert.equal(lobbyWatcher.last('resolved').submissions[f.a.attachment.playerId][0].contestId, 'PRES-OH');
  assert.deepEqual(lobbyWatcher.last('progress').report.ready, [], 'spectators do not join report readiness');
  await f.send(lobbyWatcher, { type: 'report-ready', turn: 1 });
  await f.send(lobbyWatcher, { type: 'submit', turn: 2, calls: [] });
  await f.send(lobbyWatcher, { type: 'advance-vote', turn: 2, skipToNextVote: true });
  await f.send(lobbyWatcher, { type: 'options', options: f.state.value.options });
  for (const message of lobbyWatcher.messages.filter(item => item.type === 'error')) assert.match(message.message, /spectators cannot/i);
  assert.deepEqual(f.state.value.submissions, {});
  assert.deepEqual(f.state.value.report.ready, []);

  const late = await f.join('Late viewer', undefined, true);
  assert.equal(late.last('started').players.length, 2);
  assert.equal(late.last('history').turns.length, 1, 'late spectators receive the whole resolved history');
  assert.equal(late.last('history').turns[0].submissions[f.a.attachment.playerId][0].contestId, 'PRES-OH');
  const reconnected = await f.join('Late viewer', late.attachment.playerId, true, late.last('welcome').resumeToken);
  assert.equal(reconnected.attachment.playerId, late.attachment.playerId);
  assert.equal(f.state.value.spectators.length, 2, 'reconnect does not allocate another spectator');

  for (let index = 2; index < 50; index += 1) await f.join(`Spectator ${index}`, undefined, true);
  const capped = await f.join('Overflow', undefined, true);
  assert.match(capped.last('error').message, /spectator limit/i);
  assert.equal(f.state.value.spectators.length, 50);

  const primaryFixture = await fixture({ primary: true });
  const primaryJoin = await primaryFixture.join('Observer', undefined, true);
  assert.match(primaryJoin.last('error').message, /primary rooms/i);
  assert.equal(primaryJoin.last('welcome'), undefined);
  const watchFixture = await fixture({ watch: true });
  const watchJoin = await watchFixture.join('Observer', undefined, true);
  assert.match(watchJoin.last('error').message, /watch parties/i);
  assert.equal(watchJoin.last('welcome'), undefined);

  const cycleFixture = await fixture({ cycle: true, protocolVersion: 16 });
  const cycleWatcher = await cycleFixture.join('Viewer', undefined, true);
  assert.ok(cycleWatcher.last('welcome'), 'spectators can join cycle rooms');
  await cycleFixture.send(cycleFixture.a, { type: 'start' });
  assert.ok(cycleWatcher.last('started').options.cycle, 'cycle spectators receive the cycle options');
  await cycleFixture.send(cycleFixture.a, { type: 'submit', turn: 1, calls: [] });
  await cycleFixture.send(cycleFixture.b, { type: 'submit', turn: 1, calls: [] });
  assert.equal(cycleFixture.state.value.history.length, 1, 'cycle spectators never hold up a turn');
  assert.equal(cycleWatcher.last('history') !== undefined || cycleWatcher.last('resolved') !== undefined, true, 'cycle spectators receive resolved turns');

  const unchanged = await fixture();
  await unchanged.send(unchanged.a, { type: 'start' });
  await unchanged.send(unchanged.a, { type: 'submit', turn: 1, calls: [] });
  assert.equal(unchanged.state.value.spectators, undefined);
  assert.equal(unchanged.a.last('lobby').spectators, undefined, 'spectator-free broadcasts stay byte-compatible');
  await unchanged.send(unchanged.b, { type: 'submit', turn: 1, calls: [] });
  assert.equal(unchanged.state.value.history.length, 1);
  console.log('Spectator rooms passed: lobby and started joins, private calls, barriers, history, reconnect, cap, refusals, and player-only rooms.');
} finally { Date.now = originalNow; }
