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
const { Room } = loadTypeScript('../src/worker/room.ts', { '../shared/broadcast-clock': clockModule, '../shared/broadcast-scenario': scenarioModule,
  'cloudflare:workers': { DurableObject: class {} }, './broadcast-room': broadcastRoom, './broadcast-validation': validation,
  '../shared/protocol': protocol,
  '../shared/watch': { WATCH_CYCLE_END_MINUTES: 1_000_000 },
  './watch-clock': loadTypeScript('../src/worker/watch-clock.ts', { '../sim/engine': (() => { const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 15, 60, 300]; const SLOW_SPEEDS = [0.05, 0.025, 1 / 60]; return { SPEEDS, SLOW_SPEEDS, speedValue: idx => idx >= 0 ? SPEEDS[idx] : SLOW_SPEEDS[-idx - 1] }; })() }),
});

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
    async put(_key, room) { state.value = structuredClone(room); },
    async setAlarm(at) { state.alarmAt = at; },
    async deleteAll() { state.value = undefined; },
  };
  state.getWebSockets = () => state.sockets;
  return state;
}

async function fixture({ viewers = 1, watch = true, cycle = false } = {}) {
  const state = stateFor();
  const room = new Room(state, {});
  const options = {
    ...protocol.DEFAULT_ROOM_OPTIONS('WATCH'),
    generationVersion: cycle ? 5 : 3,
    houseGeographyVersion: cycle ? 2 : 1,
    collectiveReports: cycle,
    tooCloseProjections: false,
    modes: { pres: true, sen: true, hou: true },
    ...(watch ? { watch: { observer: {} } } : {}),
    ...(cycle ? { cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'minimal' } } : {}),
  };
  const response = await room.fetch(new Request('https://room/__create', { method: 'POST', body: JSON.stringify({ code: 'WATCH', options }) }));
  assert.equal(response.status, 201);
  async function join(name, playerId) {
    const socket = new Socket(state);
    state.sockets.push(socket);
    await room.webSocketMessage(socket, JSON.stringify({ type: 'join', name, playerId, protocolVersion: cycle ? 16 : 14 }));
    return socket;
  }
  const players = [];
  for (let i = 0; i < viewers + 1; i++) players.push(await join(i === 0 ? 'Host' : `Viewer ${i}`));
  const send = (socket, message) => room.webSocketMessage(socket, JSON.stringify(message));
  await send(players[0], { type: 'start' });
  return { state, room, players, join, send };
}

try {
  const majority = await fixture({ viewers: 3 });
  assert.deepEqual(majority.state.value.watchClock, {
    t: 0, playing: false, speedIdx: 3, endT: 30_000, at: now,
    holds: [], connected: majority.players.map(player => player.attachment.playerId), votes: [], hostId: majority.players[0].attachment.playerId,
  }, 'host start creates a persisted paused clock at the default speed');
  await majority.send(majority.players[0], { type: 'watch-play', playing: true });
  assert.equal(majority.players[1].last('watch-state').state.playing, true);
  now += 1000;
  await majority.room.alarm();
  assert.equal(majority.players[0].last('watch-state').state.t, 1, 'the playing clock advances at one sim-minute per second');

  await majority.send(majority.players[1], { type: 'watch-play', playing: false });
  assert.equal(majority.state.value.watchClock.playing, true, 'one of three viewer votes does not pass');
  await majority.send(majority.players[2], { type: 'watch-play', playing: false });
  assert.equal(majority.state.value.watchClock.playing, false, 'two of three viewer votes pass');

  await majority.send(majority.players[0], { type: 'watch-play', playing: true });
  now += 2000;
  await majority.send(majority.players[0], { type: 'watch-hold', t: 2 });
  const heldAt = majority.players[0].last('watch-state').state.t;
  now += 4000;
  await majority.room.alarm();
  assert.equal(majority.players[0].last('watch-state').state.t, heldAt, 'a viewer hold freezes the clock');
  assert.equal(majority.players[0].last('watch-state').state.hold, true);
  await majority.send(majority.players[0], { type: 'watch-release', t: heldAt });
  now += 1000;
  await majority.room.alarm();
  assert.equal(majority.players[0].last('watch-state').state.t, heldAt + 1, 'release resumes the clock');

  await majority.send(majority.players[1], { type: 'submit', turn: 1, calls: [] });
  assert.match(majority.players[1].last('error').message, /watch party/i);
  assert.deepEqual(majority.state.value.submissions, {});

  const disconnect = await fixture({ viewers: 1 });
  await disconnect.send(disconnect.players[0], { type: 'watch-play', playing: true });
  await disconnect.send(disconnect.players[1], { type: 'watch-hold', t: 0 });
  disconnect.players[1].close();
  await disconnect.room.webSocketClose(disconnect.players[1]);
  assert.equal(disconnect.players[0].last('watch-state').state.hold, false, 'disconnect drops the viewer hold');
  assert.equal(disconnect.state.value.watchClock.connected.includes(disconnect.players[1].attachment.playerId), false);

  const late = await fixture({ viewers: 1 });
  const lateJoiner = await late.join('Late viewer');
  assert.ok(lateJoiner.last('watch-state'), 'late joiner gets watch state immediately');
  assert.ok(lateJoiner.last('started'));

  const normal = await fixture({ viewers: 1, watch: false });
  await normal.send(normal.players[0], { type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand: 0 }] });
  assert.equal(normal.state.value.submissions[normal.players[0].attachment.playerId][0].contestId, 'PRES-OH', 'normal turn rooms retain existing submit behavior');
  await normal.send(normal.players[0], { type: 'watch-play', playing: true });
  assert.match(normal.players[0].last('error').message, /only available in Observer watch parties/i);

  const cycle = await fixture({ viewers: 1, cycle: true });
  assert.equal(cycle.state.value.watchClock.endT, 1_000_000, 'cycle room clock uses the cycle end cap');
  await cycle.send(cycle.players[0], { type: 'watch-play', playing: true });
  await cycle.send(cycle.players[0], { type: 'watch-speed', speedIdx: 4 });
  await cycle.send(cycle.players[1], { type: 'watch-hold', t: 0 });
  assert.equal(cycle.state.value.watchClock.speedIdx, 4, 'host can change cycle watch speed');
  assert.equal(cycle.players[0].last('watch-state').state.hold, true, 'cycle viewers can hold the shared clock');
  await cycle.send(cycle.players[1], { type: 'submit', turn: 1, calls: [] });
  assert.match(cycle.players[1].last('error').message, /watch party/i);
  const cycleLate = await cycle.join('Late cycle viewer');
  assert.ok(cycleLate.last('watch-state'), 'late cycle viewers receive current clock state');

  console.log('Watch room passed: standard and cycle clocks, controls, late joins, rejected submissions, and ordinary rooms.');
} finally {
  Date.now = originalNow;
}
