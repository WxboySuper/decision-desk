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
const broadcastRoom = loadTypeScript('../src/worker/broadcast-room.ts', {
  '../shared/broadcast': broadcast,
  '../shared/broadcast-clock': clockModule,
  '../sim/engine': engineModule,
});
const watchClock = loadTypeScript('../src/worker/watch-clock.ts', {
  '../sim/engine': (() => {
    const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 15, 60, 300];
    const SLOW_SPEEDS = [0.05, 0.025, 1 / 60];
    return { SPEEDS, SLOW_SPEEDS, speedValue: idx => idx >= 0 ? SPEEDS[idx] : SLOW_SPEEDS[-idx - 1] };
  })(),
});
const { Room } = loadTypeScript('../src/worker/room.ts', {
  'cloudflare:workers': { DurableObject: class {} },
  '../shared/protocol': protocol,
  '../shared/watch': loadTypeScript('../src/shared/watch.ts'),
  './watch-clock': watchClock,
  './broadcast-room': broadcastRoom,
  './broadcast-validation': validation,
  '../shared/broadcast-scenario': scenarioModule,
  '../shared/broadcast-clock': clockModule,
});

class Socket {
  readyState = 1;
  messages = [];
  closedWith = [];
  attachment = { playerId: '' };
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attachment); }
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close(code, reason) {
    this.readyState = 3;
    this.closedWith.push({ code, reason });
  }
  last(type) { return this.messages.findLast(message => message.type === type); }
}

async function createRoomFixture(extraOptions = {}) {
  const state = { value: null, sockets: [], alarmAt: null };
  state.storage = {
    async get() { return state.value && structuredClone(state.value); },
    async put(_key, room) { state.value = structuredClone(room); },
    async setAlarm(at) { state.alarmAt = at; },
    async deleteAll() { state.value = undefined; },
  };
  state.getWebSockets = () => state.sockets;
  const room = new Room(state, {});
  const options = { ...protocol.DEFAULT_ROOM_OPTIONS('AUTHROOM'), ...extraOptions };
  const created = await room.fetch(new Request('https://room/__create', {
    method: 'POST',
    body: JSON.stringify({ code: 'AUTH1', options }),
  }));
  assert.equal(created.status, 201);
  const newSocket = () => {
    const socket = new Socket();
    state.sockets.push(socket);
    return socket;
  };
  const send = (socket, msg) => room.webSocketMessage(socket, JSON.stringify(msg));
  return { state, room, options, newSocket, send };
}

// 1. Unauthenticated reconnect with leaked host playerId from lobby must fail.
{
  const f = await createRoomFixture({ turnSeconds: 0 });
  const hostSocket = f.newSocket();
  await f.send(hostSocket, { type: 'join', name: 'Host', protocolVersion: protocol.MP_PROTOCOL_VERSION });
  const hostWelcome = hostSocket.last('welcome');
  assert.ok(hostWelcome?.you);
  assert.match(hostWelcome.resumeToken, /^[a-f0-9]{64}$/, 'first join issues a 64-hex resumeToken');

  const guestSocket = f.newSocket();
  await f.send(guestSocket, { type: 'join', name: 'Guest', protocolVersion: protocol.MP_PROTOCOL_VERSION });
  const guestWelcome = guestSocket.last('welcome');
  assert.match(guestWelcome.resumeToken, /^[a-f0-9]{64}$/);
  assert.notEqual(guestWelcome.resumeToken, hostWelcome.resumeToken);

  // Storage must never store plaintext resume tokens, only their SHA-256 hashes.
  const persisted = JSON.stringify(f.state.value);
  assert.equal(persisted.includes(hostWelcome.resumeToken), false, 'host resumeToken must not be stored in plaintext');
  assert.equal(persisted.includes(guestWelcome.resumeToken), false, 'guest resumeToken must not be stored in plaintext');
  assert.match(f.state.value.players[0].resumeTokenHash, /^[a-f0-9]{64}$/);

  // Spectator reads leakedHostId from lobby broadcast and checks that resumeTokenHash is stripped.
  const spectatorSocket = f.newSocket();
  await f.send(spectatorSocket, { type: 'join', name: 'Observer', spectate: true, protocolVersion: protocol.MP_PROTOCOL_VERSION });
  const lobby = spectatorSocket.last('lobby');
  assert.ok(lobby);
  const leakedHostId = lobby.players.find(p => p.host)?.id;
  assert.equal(leakedHostId, hostWelcome.you);
  for (const info of lobby.players) {
    assert.deepEqual(Object.keys(info).sort(), ['connected', 'host', 'id', 'name'], 'playerInfos must not leak resumeTokenHash');
  }

  // Spectator / second socket tries to take over host seat without resumeToken.
  const takeoverSocket = f.newSocket();
  await f.room.webSocketMessage(takeoverSocket, JSON.stringify({
    type: 'join',
    name: 'Observer',
    playerId: leakedHostId,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  }));
  assert.equal(hostSocket.readyState, 1, 'host socket must not be closed by unauthenticated takeover');
  assert.equal(hostSocket.closedWith.length, 0, 'host socket must not receive close code 1012');
  assert.equal(takeoverSocket.last('welcome'), undefined, 'takeover socket must not receive welcome');
  assert.match(takeoverSocket.last('error')?.message ?? '', /resume token/i);
  assert.equal(takeoverSocket.last('error')?.code, 'resume-token-rejected', 'rejection is tagged so clients can recover');
  await f.send(takeoverSocket, { type: 'ping' });
  assert.equal(takeoverSocket.last('pong'), undefined, 'a rejected socket does not receive pongs');
  assert.equal(takeoverSocket.last('error')?.code, 'resume-token-rejected', 'heartbeats do not overwrite the resume-token error');

  // Takeover socket must not be able to mutate host-only options.
  await f.send(takeoverSocket, { type: 'options', options: { ...f.options, turnSeconds: 60 } });
  assert.equal(f.state.value.options.turnSeconds, 0, 'unauthenticated socket must not mutate room options');
  assert.ok(takeoverSocket.last('error'));

  // Wrong or malformed resumeToken must also be rejected without closing hostSocket.
  for (const badToken of ['a'.repeat(64), 'not-hex', '', 12345, guestWelcome.resumeToken]) {
    const forgedSocket = f.newSocket();
    await f.send(forgedSocket, {
      type: 'join',
      name: 'Forger',
      playerId: leakedHostId,
      resumeToken: badToken,
      protocolVersion: protocol.MP_PROTOCOL_VERSION,
    });
    assert.equal(hostSocket.readyState, 1, 'host socket must remain open on forged resumeToken');
    assert.equal(forgedSocket.last('welcome'), undefined, 'forged resumeToken must not receive welcome');
    assert.match(forgedSocket.last('error')?.message ?? '', /resume token/i);
  }

  // Legitimate host reconnect with its welcome.resumeToken succeeds and can update options.
  const hostReconnect = f.newSocket();
  await f.send(hostReconnect, {
    type: 'join',
    name: 'Host',
    playerId: hostWelcome.you,
    resumeToken: hostWelcome.resumeToken,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(hostSocket.readyState, 3, 'previous host socket closes when host reconnects with valid token');
  assert.equal(hostSocket.closedWith[0]?.code, 1012);
  const reconnectWelcome = hostReconnect.last('welcome');
  assert.equal(reconnectWelcome?.you, hostWelcome.you);
  assert.equal(reconnectWelcome?.resumeToken, undefined, 'resumeToken is issued only on first join');

  await f.send(hostReconnect, { type: 'options', options: { ...f.options, turnSeconds: 60 } });
  assert.equal(f.state.value.options.turnSeconds, 60, 'reconnected host can mutate room options');

  // Verify started broadcast also strips resumeTokenHash.
  await f.send(hostReconnect, { type: 'start' });
  const started = guestSocket.last('started');
  assert.ok(started);
  for (const info of started.players) {
    assert.deepEqual(Object.keys(info).sort(), ['connected', 'host', 'id', 'name'], 'started players must not leak resumeTokenHash');
  }

  // Unauthenticated reconnect to started room fails; valid token succeeds.
  const hijackerStarted = f.newSocket();
  await f.send(hijackerStarted, {
    type: 'join',
    name: 'Guest',
    playerId: guestWelcome.you,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(guestSocket.readyState, 1);
  assert.equal(hijackerStarted.last('welcome'), undefined);
  assert.equal(hijackerStarted.last('started'), undefined);

  const guestReconnect = f.newSocket();
  await f.send(guestReconnect, {
    type: 'join',
    name: 'Guest',
    playerId: guestWelcome.you,
    resumeToken: guestWelcome.resumeToken,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(guestSocket.closedWith[0]?.code, 1012);
  assert.equal(guestReconnect.last('welcome')?.you, guestWelcome.you);
  assert.ok(guestReconnect.last('started'));
  assert.ok(guestReconnect.last('history'));
}

// 2. Spectator reconnect requires matching resumeToken.
{
  const f = await createRoomFixture();
  const host = f.newSocket();
  await f.send(host, { type: 'join', name: 'Host', protocolVersion: protocol.MP_PROTOCOL_VERSION });
  const spec = f.newSocket();
  await f.send(spec, { type: 'join', name: 'Watcher', spectate: true, protocolVersion: protocol.MP_PROTOCOL_VERSION });
  const specWelcome = spec.last('welcome');
  assert.match(specWelcome.resumeToken, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(f.state.value).includes(specWelcome.resumeToken), false);

  const specHijack = f.newSocket();
  await f.send(specHijack, {
    type: 'join',
    name: 'Watcher',
    playerId: specWelcome.you,
    spectate: true,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(spec.readyState, 1, 'spectator socket must not be closed without valid resumeToken');
  assert.equal(specHijack.last('welcome'), undefined);
  assert.match(specHijack.last('error')?.message ?? '', /resume token/i);

  const specReconnect = f.newSocket();
  await f.send(specReconnect, {
    type: 'join',
    name: 'Watcher',
    playerId: specWelcome.you,
    resumeToken: specWelcome.resumeToken,
    spectate: true,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(spec.closedWith[0]?.code, 1012);
  assert.equal(specReconnect.last('welcome')?.you, specWelcome.you);
  assert.equal(specReconnect.last('welcome')?.resumeToken, undefined);
}

// 3. Pre-deploy legacy room without resumeTokenHash allows one reconnect that upgrades it to a hashed token.
{
  const f = await createRoomFixture();
  const host = f.newSocket();
  await f.send(host, { type: 'join', name: 'Host', protocolVersion: protocol.MP_PROTOCOL_VERSION });
  const hostId = host.last('welcome').you;
  delete f.state.value.players[0].resumeTokenHash;

  const legacyReconnect = f.newSocket();
  await f.send(legacyReconnect, {
    type: 'join',
    name: 'Host',
    playerId: hostId,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(legacyReconnect.last('welcome')?.you, hostId, 'legacy room without resumeTokenHash allows reconnect');
  assert.equal(host.closedWith[0]?.code, 1012);
  const upgradedToken = legacyReconnect.last('welcome')?.resumeToken;
  assert.match(upgradedToken ?? '', /^[a-f0-9]{64}$/, 'legacy reconnect is issued a resume token');
  assert.match(f.state.value.players[0].resumeTokenHash ?? '', /^[a-f0-9]{64}$/, 'legacy player is upgraded to a stored token hash');

  const replayHijack = f.newSocket();
  await f.send(replayHijack, {
    type: 'join',
    name: 'Host',
    playerId: hostId,
    protocolVersion: protocol.MP_PROTOCOL_VERSION,
  });
  assert.equal(replayHijack.last('welcome'), undefined, 'an upgraded player cannot be reclaimed without its token');
  assert.equal(replayHijack.last('error')?.code, 'resume-token-rejected');
}

// 4. MpClient persists resumeToken in localStorage, sends it on reconnect, preserves it, and forgets on close(true).
{
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  const prevWs = globalThis.WebSocket;
  const prevLocation = globalThis.location;
  const sockets = [];
  class MockWebSocket {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    onopen = null;
    onmessage = null;
    onclose = null;
    onerror = null;
    constructor(url) {
      this.url = url;
      sockets.push(this);
    }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.readyState = 3; }
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, String(v)),
      removeItem: k => void store.delete(k),
    },
  });
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: MockWebSocket });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { protocol: 'https:', host: 'example.test', search: '' } });

  try {
    const { MpClient } = await import('../src/ui/mp/client.ts');
    const c1 = new MpClient('ROOM1', 'Alice');
    c1.connect();
    sockets[0].onopen();
    assert.equal(sockets[0].sent[0].type, 'join');
    assert.equal(sockets[0].sent[0].playerId, undefined);
    assert.equal(sockets[0].sent[0].resumeToken, undefined);

    const token = 'b'.repeat(64);
    sockets[0].onmessage({ data: JSON.stringify({ type: 'welcome', you: 'player-1', code: 'ROOM1', resumeToken: token }) });
    assert.equal(store.get('dd-player-ROOM1'), 'player-1');
    assert.equal(store.get('dd-resume-ROOM1'), token);
    c1.close(false);

    const c2 = new MpClient('ROOM1', 'Alice');
    c2.connect();
    sockets[1].onopen();
    assert.equal(sockets[1].sent[0].playerId, 'player-1');
    assert.equal(sockets[1].sent[0].resumeToken, token);

    // Reconnect welcome omits resumeToken; stored token must remain intact.
    sockets[1].onmessage({ data: JSON.stringify({ type: 'welcome', you: 'player-1', code: 'ROOM1' }) });
    assert.equal(store.get('dd-resume-ROOM1'), token);

    // Old cached client: it stored a playerId before resume tokens existed, so it reconnects without one.
    c2.close(false);
    store.set('dd-player-ROOM1', 'stale-player');
    store.delete('dd-resume-ROOM1');
    const stale = new MpClient('ROOM1', 'Alice');
    stale.connect();
    const staleSocket = sockets[2];
    staleSocket.onopen();
    assert.equal(staleSocket.sent[0].playerId, 'stale-player');
    assert.equal(staleSocket.sent[0].resumeToken, undefined);

    // Server rejects the stale seat. The client must forget the stale identity and rejoin as a fresh client.
    staleSocket.onmessage({ data: JSON.stringify({ type: 'error', code: 'resume-token-rejected', message: 'Invalid or missing resume token. Refresh the page to rejoin.', fatal: true }) });
    assert.equal(staleSocket.readyState, 3, 'rejected socket is closed so its ping timer stops');
    assert.equal(store.get('dd-player-ROOM1'), undefined, 'rejected stored playerId is cleared');
    assert.equal(store.get('dd-resume-ROOM1'), undefined);
    assert.equal(sockets.length, 4, 'client immediately opens a fresh connection');
    const freshSocket = sockets[3];
    freshSocket.onopen();
    assert.equal(freshSocket.sent[0].type, 'join');
    assert.equal(freshSocket.sent[0].playerId, undefined, 'fresh join does not claim the old seat');
    assert.equal(freshSocket.sent[0].resumeToken, undefined);

    // The stale socket's close event must not start a duplicate reconnect or drop the fresh connection.
    staleSocket.onclose?.();
    assert.equal(sockets.length, 4, 'stale socket close event is ignored');
    const freshToken = 'c'.repeat(64);
    freshSocket.onmessage({ data: JSON.stringify({ type: 'welcome', you: 'player-2', code: 'ROOM1', resumeToken: freshToken }) });
    assert.equal(store.get('dd-player-ROOM1'), 'player-2');
    assert.equal(store.get('dd-resume-ROOM1'), freshToken);
    assert.equal(stale.state.you, 'player-2');

    stale.close(true);
    assert.equal(store.get('dd-player-ROOM1'), undefined);
    assert.equal(store.get('dd-resume-ROOM1'), undefined);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
    if (prevWs === undefined) delete globalThis.WebSocket;
    else Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: prevWs });
    if (prevLocation === undefined) delete globalThis.location;
    else Object.defineProperty(globalThis, 'location', { configurable: true, value: prevLocation });
  }
}

console.log('Room reconnect auth passed: takeover rejected, valid resumeToken succeeds, hashes stripped, spectator & client persistence verified.');
