import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import ts from 'typescript';

function load(path, dependencies = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => {
    assert.ok(name in dependencies, 'Unexpected runtime import: ' + name);
    return dependencies[name];
  }, exports);
  return exports;
}
const contract = load('../src/shared/broadcast.ts');
const protocol = load('../src/shared/protocol.ts', { './broadcast': contract });
const clockModule = await import('../src/shared/broadcast-clock.ts');
const engineModule = await import('../src/sim/engine.ts');
const scenarioModule = await import('../src/shared/broadcast-scenario.ts');
const broadcastRoom = load('../src/worker/broadcast-room.ts', { '../shared/broadcast': contract, '../shared/broadcast-clock': clockModule, '../sim/engine': engineModule });
const validation = load('../src/worker/broadcast-validation.ts', { '../shared/broadcast': contract });
const { Room } = load('../src/worker/room.ts', {
  'cloudflare:workers': { DurableObject: class {} }, '../shared/protocol': protocol, '../shared/watch': {},
  './watch-clock': {}, './broadcast-room': broadcastRoom, './broadcast-validation': validation, '../shared/broadcast-scenario': scenarioModule, '../shared/broadcast-clock': clockModule,
});
const desktopCors = load('../src/shared/desktop-cors.ts');
const { default: worker } = load('../src/worker/index.ts', {
  '../shared/protocol': protocol, './room': { Room }, './user-store': { UserStore: class {} }, './auth': {}, '../shared/desktop-cors': desktopCors,
});

let now = 1_000_000;
let sequence = 0;
const originalNow = Date.now;
Date.now = () => now;

class Socket {
  readyState = 1;
  messages = [];
  attachment = { playerId: '' };
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attachment); }
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close() { this.readyState = 3; }
  last(type) { return this.messages.findLast(message => message.type === type); }
}

function fixture() {
  // The room record is `state.value`; other keys (the broadcast log chunks) live in `state.extra`.
  const state = { value: null, extra: new Map(), sockets: [], alarmAt: null };
  const isLog = key => typeof key === 'string' && key.startsWith('bcast-log:');
  const readKey = key => structuredClone(isLog(key) ? state.extra.get(key) : state.value);
  state.storage = {
    async get(key) {
      if (Array.isArray(key)) {
        const result = new Map();
        for (const item of key) {
          const value = readKey(item);
          if (value !== undefined) result.set(item, value);
        }
        return result;
      }
      return readKey(key);
    },
    async put(key, value) { if (isLog(key)) state.extra.set(key, structuredClone(value)); else state.value = structuredClone(value); },
    async setAlarm(at) { state.alarmAt = at; },
    async deleteAll() { state.value = null; state.extra.clear(); },
  };
  state.getWebSockets = () => state.sockets;
  let room = new Room(state, {});
  const env = { ROOMS: { idFromName: code => code, get: () => ({ fetch: (url, init) => room.fetch(new Request(url, init)) }) } };
  const create = options => worker.fetch(new Request('https://game/api/rooms', { method: 'POST', body: JSON.stringify({ options }) }), env);
  const send = (socket, msg) => room.webSocketMessage(socket, JSON.stringify(msg));
  async function join(name, credential, connection = 'crew', extra = {}) {
    const socket = new Socket();
    state.sockets.push(socket);
    await send(socket, { type: 'join', name, protocolVersion: 21, ...(credential ? { broadcast: { connection, credential } } : {}), ...extra });
    return socket;
  }
  const broadcast = () => state.value.broadcast;
  const makeOp = (socket, op, extra = {}) => ({
    type: 'broadcast-op', opId: 'op-' + ++sequence, epoch: socket.last('broadcast-snapshot')?.writeEpoch,
    bases: Object.fromEntries(contract.lanesForBroadcastOp(op).map(lane => [lane, broadcast().lanes[lane]])),
    op, ...extra,
  });
  const op = (socket, value, extra) => send(socket, makeOp(socket, value, extra));
  return {
    state, env, create, send, join, broadcast, makeOp, op,
    alarm: () => room.alarm(),
    disconnect: socket => { socket.close(); return room.webSocketClose(socket); },
    restart: () => { room = new Room(state, {}); },
    directCreate: options => room.fetch(new Request('https://room/__create', { method: 'POST', body: JSON.stringify({ options }) })),
  };
}

try {
  const basic = { broadcast: {}, modes: { pres: false, sen: true, hou: false } };
  assert.equal(protocol.MP_PROTOCOL_VERSION, 21);
  assert.equal(protocol.canJoinRoom({ ...protocol.DEFAULT_ROOM_OPTIONS('GENERAL'), generationVersion: 5, houseGeographyVersion: 2 }, 16), true);
  assert.equal(protocol.canJoinRoom({ ...protocol.DEFAULT_ROOM_OPTIONS('WATCH'), generationVersion: 5, houseGeographyVersion: 2, watch: { observer: {} } }, 16), true);
  const defaults = { ...protocol.DEFAULT_ROOM_OPTIONS('BROADCST'), generationVersion: 5, houseGeographyVersion: 2 };
  for (const invalid of [
    { broadcast: null }, { broadcast: { version: 2 } }, { broadcast: { deskMode: 'other' } },
    { broadcast: { observer: { station: { name: 'bad\nname' } } } },
    { broadcast: { observer: { station: { color: 'invalid' } } } },
    { broadcast: {}, watch: { observer: {} } }, { broadcast: {}, primary: { version: 1, party: 'D', candidates: ['A', 'B'] } },
  ]) {
    assert.equal((await fixture().create(invalid)).status, 400);
    assert.equal((await fixture().directCreate({ ...defaults, ...invalid })).status, 400);
  }

  const ordinary = fixture();
  assert.equal((await ordinary.create(defaults)).status, 201);
  const oldPlayer = await ordinary.join('Old client', undefined, 'crew', { protocolVersion: 16 });
  assert.ok(oldPlayer.last('welcome'));
  await ordinary.send(oldPlayer, { type: 'options', options: { ...defaults, broadcast: {} } });
  assert.match(oldPlayer.last('error').message, /room kind/i);
  assert.equal(ordinary.state.value.options.broadcast, undefined);

  const f = fixture();
  const response = await f.create(basic);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const { code, directorCredential, crewInvite, viewerInvite } = await response.json();
  assert.match(code, /^[A-Z2-9]{5}$/);
  assert.equal(new Set([directorCredential, crewInvite, viewerInvite]).size, 3);
  assert.ok([directorCredential, crewInvite, viewerInvite].every(token => /^[a-f\d]{64}$/.test(token)));
  assert.deepEqual(f.state.value.options.broadcast, { version: 1, observer: {}, deskMode: 'ai' });
  assert.equal(protocol.canJoinRoom(f.state.value.options, 16), false);
  assert.equal(protocol.canJoinRoom(f.state.value.options, 19), false);
  assert.equal(protocol.canJoinRoom(f.state.value.options, 20), false);
  assert.equal(protocol.canJoinRoom(f.state.value.options, 21), true);
  const status = await worker.fetch(new Request('https://game/api/rooms/' + code), f.env);
  assert.deepEqual(await status.json(), { exists: true, kind: 'broadcast', started: false, players: 1 });

  const crewA = await f.join('Camera', crewInvite);
  const director = await f.join('Owner', directorCredential);
  const crewB = await f.join('Producer', crewInvite, 'crew', { playerId: director.attachment.playerId });
  const viewer = await f.join('', viewerInvite, 'viewer');
  const viewerInitial = viewer.last('broadcast-snapshot');
  const directorId = director.attachment.playerId;
  assert.equal(f.broadcast().directorId, directorId, 'a crew invite used first does not become director');
  assert.notEqual(crewB.attachment.playerId, directorId);
  assert.equal(viewerInitial.stream, 'public');
  assert.deepEqual(viewerInitial.program.picture, { kind: 'manual', shot: { kind: 'chamber', view: 'senate' } });
  assert.equal(viewerInitial.program.clock.anchorT, -5);
  assert.equal(viewerInitial.program.clock.playing, false);
  assert.deepEqual(viewerInitial.program.lowerThird.spec, { kind: 'off' });
  assert.deepEqual(viewerInitial.program.crawl.spec, { kind: 'off' });
  assert.equal(viewerInitial.crew, undefined);
  assert.equal(viewerInitial.writeEpoch, undefined);
  assert.equal(viewerInitial.production, undefined);
  assert.equal(viewerInitial.history, undefined);

  for (const [credential, connection] of [[crewInvite, 'viewer'], [directorCredential, 'viewer'], [viewerInvite, 'crew'], [directorId, 'crew']]) {
    const denied = await f.join('', credential, connection);
    assert.ok(denied.last('error'));
    assert.equal(denied.last('broadcast-snapshot'), undefined);
  }
  const old = await f.join('Old viewer', viewerInvite, 'viewer', { protocolVersion: 16 });
  assert.equal(old.last('error').fatal, true);
  const resumeA = crewA.last('broadcast-welcome').resumeCredential;
  const resumeB = crewB.last('broadcast-welcome').resumeCredential;
  const stored = JSON.stringify(f.state.value);
  for (const token of [directorCredential, crewInvite, viewerInvite, resumeA, resumeB]) assert.equal(stored.includes(token), false);
  assert.equal(crewA.attachment.role, undefined);
  assert.equal(crewA.attachment.credential, undefined);

  await f.op(viewer, { kind: 'claim', job: 'graphics' });
  assert.match(viewer.last('error').message, /viewers cannot/i);
  await f.send(viewer, { type: 'ping' });
  assert.ok(viewer.last('pong'));
  const samples = viewer.messages.length;
  await f.send(viewer, { type: 'broadcast-resync' });
  await f.send(viewer, { type: 'broadcast-resync' });
  assert.equal(viewer.messages.length, samples + 2, "one snapshot and its log");
  await f.send(director, { type: 'start' });
  assert.match(director.last('error').message, /only broadcast actions/i);
  director.attachment.protocolVersion = 16;
  await f.op(director, { kind: 'go-live' });
  assert.equal(director.last('error').fatal, true, 'a hibernated v16 socket cannot write');
  director.attachment.protocolVersion = 21;

  const claim = { kind: 'claim', job: 'graphics' };
  const claimA = f.makeOp(crewA, claim), claimB = f.makeOp(crewB, claim);
  await Promise.all([f.send(crewA, claimA), f.send(crewB, claimB)]);
  assert.equal(f.broadcast().jobs.graphics, crewA.attachment.playerId);
  assert.equal(crewB.last('broadcast-error').code, 'conflict');
  const claimAck = crewA.last('broadcast-ack');
  const afterClaim = f.broadcast().revision;
  f.restart();
  await f.send(crewA, claimA);
  assert.deepEqual(crewA.last('broadcast-ack'), claimAck);
  assert.equal(f.broadcast().revision, afterClaim, 'a retry after restart returns the original result');
  await f.op(crewB, { kind: 'release', job: 'graphics' });
  assert.equal(crewB.last('broadcast-error').code, 'forbidden');

  const picture = { kind: 'manual', shot: { kind: 'chamber', view: 'senate' } };
  const graphics = { lowerThird: { kind: 'balance', chamber: 'SEN' } };
  await f.op(crewA, { kind: 'take', graphics, directorTake: true });
  assert.equal(crewA.last('broadcast-error').code, 'forbidden');
  await f.op(crewA, { kind: 'take', picture, graphics });
  assert.equal(crewA.last('broadcast-error').code, 'forbidden');
  await f.op(director, { kind: 'take', graphics });
  assert.equal(director.last('broadcast-error').code, 'forbidden');
  const staleGraphics = f.makeOp(crewA, { kind: 'take', graphics });
  const oldBases = { picture: f.broadcast().lanes.picture, graphics: f.broadcast().lanes.graphics };
  await f.op(crewA, { kind: 'take', graphics });
  await f.op(director, { kind: 'take', picture, graphics, directorTake: true }, { bases: oldBases });
  assert.equal(director.last('broadcast-delta').acceptedOp.op.directorTake, true);
  assert.equal(f.broadcast().lanes.graphics, oldBases.graphics + 2);
  assert.equal(f.broadcast().jobs.graphics, crewA.attachment.playerId);
  await f.send(crewA, staleGraphics);
  assert.equal(crewA.last('broadcast-error').code, 'conflict');
  await f.op(crewA, { kind: 'take', graphics }, { role: 'director' });
  assert.equal(crewA.last('broadcast-error').code, 'invalid-op');
  await f.op(crewA, { kind: 'take', graphics: { crawl: { kind: 'written', lines: ['bad\nline'] } } });
  assert.equal(crewA.last('broadcast-error').code, 'invalid-op');

  await f.op(director, { kind: 'desk-mode', mode: 'human' });
  await f.op(director, { kind: 'assign', job: 'desk', memberId: crewB.attachment.playerId });
  await f.op(director, { kind: 'go-live' });
  assert.equal(viewer.last('broadcast-delta').program.live, true);
  assert.equal(viewer.last('broadcast-delta').stream, 'public');
  await f.op(director, { kind: 'desk-mode', mode: 'ai' });
  assert.equal(director.last('broadcast-error').code, 'conflict');
  const publicCount = viewer.messages.length;
  await f.op(crewB, { kind: 'desk', decision: { contestId: 'SEN-OH', cand: -1 } });
  assert.equal(crewA.last('broadcast-delta').acceptedOp.op.decision.cand, -1);
  assert.equal(viewer.messages.length, publicCount + 1, 'viewers replay every program op too');
  assert.equal(viewer.last('broadcast-delta').acceptedOp.memberId, '', 'without who sent it');
  await f.send(crewA, { type: 'broadcast-resync' });
  assert.equal(crewA.last('broadcast-log').ops.at(-1).op.decision.contestId, 'SEN-OH', 'a resync is followed by the full op log');

  // The live clock would otherwise wake the room for the first poll closing; pause so only the lease matters here.
  await f.op(director, { kind: 'play', playing: false });
  assert.equal(f.broadcast().program.clock.playing, false);
  await f.op(director, { kind: 'backup-director', memberId: crewB.attachment.playerId });
  const clock = structuredClone(f.broadcast().program.clock);
  await f.disconnect(director);
  assert.equal(f.broadcast().clockControllerId, null);
  assert.equal(f.state.alarmAt, now + 15_000);
  await f.op(crewB, { kind: 'play', playing: false });
  assert.equal(crewB.last('broadcast-error').code, 'forbidden');
  now += 14_999;
  await f.alarm();
  assert.equal(f.broadcast().clockControllerId, null);
  now++;
  f.restart();
  await f.alarm();
  assert.equal(f.broadcast().clockControllerId, crewB.attachment.playerId);
  assert.deepEqual(f.broadcast().program.clock, clock, 'handoff does not reset the anchor');
  await f.op(crewB, { kind: 'play', playing: false });
  assert.equal(crewB.last('broadcast-delta').acceptedOp.op.kind, 'play');
  await f.op(crewB, { kind: 'take', picture });
  assert.equal(crewB.last('broadcast-error').code, 'forbidden');
  const returnedDirector = await f.join('Owner', directorCredential);
  assert.equal(f.broadcast().clockControllerId, directorId);
  assert.equal(f.broadcast().jobs.desk, crewB.attachment.playerId);
  await f.op(crewB, { kind: 'speed', speedIdx: 4 });
  assert.equal(crewB.last('broadcast-error').code, 'forbidden');

  const graphicsId = crewA.attachment.playerId;
  await f.disconnect(crewA);
  now += 14_999;
  const refresh = await f.join('Camera', resumeA);
  assert.equal(refresh.attachment.playerId, graphicsId);
  assert.equal(f.broadcast().jobs.graphics, graphicsId, 'reconnect before expiry keeps the assignment');
  const preLeaseOp = f.makeOp(refresh, { kind: 'take', graphics });
  await f.disconnect(refresh);
  now += 15_000;
  const late = await f.join('Camera', resumeA);
  assert.equal(f.broadcast().jobs.graphics, null, 'late join drains the expired lease before reconnecting');
  await f.send(crewB, claimB);
  assert.equal(crewB.last('broadcast-error').code, 'conflict', 'a failed claim retry cannot acquire a newly vacant job');
  assert.equal(f.broadcast().jobs.graphics, null);
  await f.op(late, claim);
  await f.send(late, preLeaseOp);
  assert.equal(late.last('broadcast-error').code, 'conflict');
  await f.op(late, { kind: 'release', job: 'graphics' });
  assert.equal(f.broadcast().jobs.graphics, null);

  const newViewerInvite = randomBytes(32).toString('hex');
  const rotate = f.makeOp(returnedDirector, { kind: 'rotate-invite', connection: 'viewer', credential: newViewerInvite });
  await f.send(returnedDirector, rotate);
  const rotateAck = returnedDirector.last('broadcast-ack');
  await f.send(returnedDirector, rotate);
  assert.deepEqual(returnedDirector.last('broadcast-ack'), rotateAck);
  assert.equal(JSON.stringify(f.state.value).includes(newViewerInvite), false);
  assert.ok((await f.join('', viewerInvite, 'viewer')).last('error'));
  const publicLate = await f.join('', newViewerInvite, 'viewer');
  assert.equal(publicLate.last('broadcast-snapshot').revision, viewer.last('broadcast-delta').revision);
  assert.ok(publicLate.last('broadcast-log').ops.length > 0 && publicLate.last('broadcast-log').ops.every(op => op.memberId === ''));
  await f.op(returnedDirector, { kind: 'revoke-crew', memberId: crewB.attachment.playerId });
  assert.equal(crewB.readyState, 3);
  assert.equal(f.broadcast().backupDirectorId, null);
  assert.equal(f.broadcast().jobs.desk, null);
  assert.ok((await f.join('Revoked', resumeB)).last('error'));

  const epochFixture = fixture();
  const credentials = await (await epochFixture.create(basic)).json();
  const epochDirector = await epochFixture.join('Owner', credentials.directorCredential);
  const first = epochFixture.makeOp(epochDirector, { kind: 'speed', speedIdx: 3 });
  await epochFixture.send(epochDirector, first);
  const firstAck = epochDirector.last('broadcast-ack');
  for (let i = 1; i < 64; i++) {
    now += 100;
    await epochFixture.op(epochDirector, { kind: 'speed', speedIdx: 3 });
  }
  now += 100;
  await epochFixture.send(epochDirector, first);
  assert.deepEqual(epochDirector.last('broadcast-ack'), firstAck);
  now += 100;
  await epochFixture.op(epochDirector, { kind: 'speed', speedIdx: 3 });
  assert.equal(epochDirector.last('broadcast-error').code, 'stale-epoch');
  assert.notEqual(epochDirector.last('broadcast-snapshot').writeEpoch, first.epoch);
  await epochFixture.send(epochDirector, first);
  assert.equal(epochDirector.last('broadcast-error').code, 'stale-epoch');

  const caps = fixture();
  const capCredentials = await (await caps.create(basic)).json();
  const capDirector = await caps.join('Owner', capCredentials.directorCredential);
  for (let i = 0; i < 4; i++) assert.ok((await caps.join('Crew ' + i, capCredentials.crewInvite)).last('broadcast-welcome'));
  assert.match((await caps.join('Overflow', capCredentials.crewInvite)).last('error').message, /crew is full/i);
  const viewers = await Promise.all(Array.from({ length: 50 }, () => caps.join('', capCredentials.viewerInvite, 'viewer')));
  assert.ok(viewers.every(socket => socket.last('broadcast-snapshot')?.stream === 'public'));
  assert.match((await caps.join('', capCredentials.viewerInvite, 'viewer')).last('error').message, /viewer limit/i);
  await caps.disconnect(viewers[0]);
  assert.ok((await caps.join('', capCredentials.viewerInvite, 'viewer')).last('broadcast-welcome'));

  await caps.op(capDirector, { kind: 'suggest', action: 'add', suggestion: {
    id: 'story', source: { kind: 'story', feedId: 'event:1' }, note: 'x'.repeat(8 * 1024),
  } });
  assert.match(capDirector.last('error').message, /8 KiB/i);
  for (let i = 0; i < 20; i++) await caps.op(capDirector, { kind: 'speed', speedIdx: 3 });
  await caps.op(capDirector, { kind: 'speed', speedIdx: 3 });
  assert.equal(capDirector.last('broadcast-error').code, 'rate-limit');
  now += 100;
  await caps.op(capDirector, { kind: 'speed', speedIdx: 3 });
  assert.equal(capDirector.last('broadcast-ack').revision, caps.broadcast().revision);

  // ── The room clock: holds, the live countdown, call holds, and op timestamps ──────────────────────────────────
  const timed = fixture();
  const timedCredentials = await (await timed.create(basic)).json();
  const host = await timed.join('Owner', timedCredentials.directorCredential);
  const watcher = await timed.join('', timedCredentials.viewerInvite, 'viewer');
  assert.equal(watcher.last('broadcast-log').done, true, 'a viewer gets the (empty) log after the snapshot');
  await timed.op(host, { kind: 'go-live' });
  const live = timed.broadcast().program.clock;
  assert.equal(live.playing, true);
  assert.ok(live.nextCapT !== null, 'the next poll-closing stop is published in advance');
  const due = now + (live.nextCapT - live.anchorT) / engineModule.speedValue(live.speedIdx) * 1000;
  assert.ok(Math.abs(timed.state.alarmAt - due) < 2, 'the room wakes exactly when the clock reaches its next stop');
  // Run to the first closing's hold (alarms may arrive late; the hold still lands exactly on the stop).
  now = timed.state.alarmAt + 250;
  await timed.alarm();
  const held = timed.broadcast().program.clock;
  assert.equal(held.playing, false, 'held at the poll-closing stop');
  assert.ok(Math.abs(held.anchorT - live.nextCapT) < 1e-9);
  assert.equal(watcher.last('broadcast-delta').program.clock.playing, false, 'viewers see the hold');
  const closeT = held.anchorT + 5 / 60;
  // A take stamped while held carries the room's sim minute.
  await timed.op(host, { kind: 'take', graphics: { overlays: [{ spec: { kind: 'closing', closeT, mode: 'live' }, transition: 'wipe' }] } });
  assert.ok(Math.abs(host.last('broadcast-delta').acceptedOp.t - held.anchorT) < 1e-9, 'ops are stamped at the room clock');
  assert.equal(timed.state.alarmAt, now + 5_000, 'the countdown reaches :00 five seconds later');
  now += 5_000;
  await timed.alarm();
  assert.ok(Math.abs(timed.broadcast().program.clock.anchorT - closeT) < 1e-9, 'the clock jumps to the closing at :00');
  assert.equal(timed.broadcast().program.clock.playing, false, 'and stays still while the closing card is up');
  now += 12_200;
  await timed.alarm();
  assert.equal(timed.broadcast().program.clock.playing, true, 'the night resumes when the card leaves');
  // A call hold stops the clock until the call is aired or dismissed; a repeated hold is ignored.
  await timed.op(host, { kind: 'hold-call', id: 'call:SEN-OH:1' });
  assert.equal(timed.broadcast().program.clock.playing, false);
  await timed.op(host, { kind: 'dismiss-feed', ids: ['call:SEN-OH:1'] });
  assert.equal(timed.broadcast().program.clock.playing, true);
  await timed.op(host, { kind: 'hold-call', id: 'call:SEN-OH:1' });
  assert.equal(timed.broadcast().program.clock.playing, true, 'a resolved hold never stops the clock again');
  // A stale clock base is still a command, not a conflicting edit.
  await timed.op(host, { kind: 'speed', speedIdx: 4 }, { bases: { clock: 0 } });
  assert.equal(timed.broadcast().program.clock.speedIdx, 4);
  // The whole log survives a restart and arrives in order.
  const logged = timed.broadcast().logLength;
  timed.restart();
  const lateViewer = await timed.join('', timedCredentials.viewerInvite, 'viewer');
  const replay = lateViewer.messages.filter(message => message.type === 'broadcast-log').flatMap(message => message.ops);
  assert.equal(replay.length, logged);
  assert.deepEqual(replay.map(entry => entry.revision), [...replay.map(entry => entry.revision)].sort((a, b) => a - b));
  assert.equal(replay[0].op.kind, 'go-live');

  // ── Jobs: the director owns program; Graphics runs the lower third and crawl; the producer runs banners ──────
  const jobs = fixture();
  const jobCredentials = await (await jobs.create(basic)).json();
  const td = await jobs.join('Owner', jobCredentials.directorCredential);
  const gfx = await jobs.join('Gfx', jobCredentials.crewInvite);
  const prod = await jobs.join('Prod', jobCredentials.crewInvite);
  const idle = await jobs.join('Idle', jobCredentials.crewInvite);
  await jobs.op(gfx, { kind: 'claim', job: 'graphics' });
  await jobs.op(prod, { kind: 'claim', job: 'producer' });
  await jobs.op(td, { kind: 'go-live' });
  const overlay = { spec: { kind: 'event', eventId: 'flip:SEN-OH' }, transition: 'wipe' };
  await jobs.op(gfx, { kind: 'take', graphics: { overlays: [overlay] } });
  assert.equal(gfx.last('broadcast-error').code, 'forbidden', 'Graphics cannot put a full-screen graphic on program');
  await jobs.op(gfx, { kind: 'take', graphics: { banner: { tag: 'X', text: 'Y', tone: 'close' } } });
  assert.equal(gfx.last('broadcast-error').code, 'forbidden', 'banners belong to the producer');
  await jobs.op(gfx, { kind: 'take', graphics: { lowerThird: { kind: 'balance', chamber: 'SEN' }, crawl: { kind: 'auto' } } });
  assert.equal(gfx.last('broadcast-delta').acceptedOp.op.graphics.crawl.kind, 'auto', 'Graphics runs the lower third and crawl live');
  await jobs.op(prod, { kind: 'take', graphics: { banner: { tag: 'HEADLINE', text: 'Senate control in doubt', tone: 'close' } } });
  assert.equal(prod.last('broadcast-delta').acceptedOp.op.graphics.banner.tag, 'HEADLINE', 'the producer runs banners live');
  await jobs.op(prod, { kind: 'take', picture: { kind: 'manual', shot: { kind: 'chamber', view: 'senate' } } });
  assert.equal(prod.last('broadcast-error').code, 'forbidden', 'only the director cuts');
  // Issue #156: the server rejects director-only clock settings from crew, not only the UI.
  await jobs.op(gfx, { kind: 'speed', speedIdx: 4 });
  assert.equal(gfx.last('broadcast-error').code, 'forbidden', 'only the director changes clock speed');
  await jobs.op(gfx, { kind: 'hold-rules', rules: { closings: true, major: false, all: false } });
  assert.equal(gfx.last('broadcast-error').code, 'forbidden', 'only the director changes clock holds');
  await jobs.op(td, { kind: 'speed', speedIdx: 4 });
  assert.ok(td.last('broadcast-ack'), 'the director changes clock speed');
  await jobs.op(gfx, { kind: 'suggest', action: 'add', suggestion: { id: 'pitch1', source: { kind: 'overlay', spec: overlay.spec, label: 'Ohio flips' }, note: 'big one' } });
  assert.equal(td.last('broadcast-delta').acceptedOp.op.suggestion.source.label, 'Ohio flips', 'Graphics pitches to the director');
  await jobs.op(prod, { kind: 'suggest', action: 'add', suggestion: { id: 'pitch2', source: { kind: 'shot', shot: { kind: 'race', contestId: 'SEN-OH' } }, note: '' } });
  assert.ok(prod.last('broadcast-ack'), 'the producer pitches too');
  await jobs.op(idle, { kind: 'suggest', action: 'add', suggestion: { id: 'pitch3', source: { kind: 'auto' }, note: '' } });
  assert.equal(idle.last('broadcast-error').code, 'forbidden', 'crew without a job cannot pitch');
  await jobs.op(gfx, { kind: 'suggest', action: 'dismiss', id: 'pitch1' });
  assert.equal(gfx.last('broadcast-error').code, 'forbidden', 'only the director clears a pitch');
  await jobs.op(td, { kind: 'suggest', action: 'dismiss', id: 'pitch1' });
  assert.ok(td.last('broadcast-ack'));
  await jobs.op(td, { kind: 'take', graphics: { lowerThird: { kind: 'off' } }, directorTake: true });
  assert.ok(td.last('broadcast-ack'), 'the director can still run any element');

  // Snapshot serverMs is the time it is sent, not when the request started: a slow storage write in
  // between used to make the client's clock offset stale by the whole delay (issue #177).
  {
    const slow = fixture();
    const slowCreds = await (await slow.create(basic)).json();
    const slowOwner = await slow.join('Owner', slowCreds.directorCredential);
    await slow.op(slowOwner, { kind: 'go-live' });
    now += 24 * 60 * 60 * 1000;
    let delayNextPut = true;
    const put = slow.state.storage.put;
    slow.state.storage.put = async (key, value) => {
      if (delayNextPut) { delayNextPut = false; now += 64_000; }
      return put(key, value);
    };
    await slow.send(slowOwner, { type: 'broadcast-resync' });
    const stamped = slowOwner.last('broadcast-snapshot');
    assert.ok(stamped && Math.abs(stamped.serverMs - now) < 1000,
      `a snapshot is stamped when sent, not before awaits (${stamped?.serverMs} vs ${now})`);
  }
  // Issue #154: a crew room code lets a second player join, as the app shows the code.
  {
    const invites = fixture();
    const created = await (await invites.create(basic)).json();
    const byCode = await invites.join('Code Crew', created.code);
    assert.equal(byCode.last('error'), undefined, 'the room code is a valid crew credential');
    assert.ok(byCode.last('broadcast-welcome')?.resumeCredential, 'a code join gets its own resume credential');
    assert.equal(byCode.last('broadcast-snapshot')?.stream, 'crew');
    const lowerCode = await invites.join('Lower Crew', created.code.toLowerCase());
    assert.ok(lowerCode.last('broadcast-welcome'), 'the room code joins regardless of casing');
    const codeViewer = await invites.join('', created.code, 'viewer');
    assert.ok(codeViewer.last('error'), 'the room code never grants the viewer stream');
    assert.equal(codeViewer.last('broadcast-snapshot'), undefined);
  }

  // Issue #155: a dropped crew member rejoining with the same name restores the same seat, once.
  {
    const rejoin = fixture();
    const created = await (await rejoin.create(basic)).json();
    const director = await rejoin.join('Director', created.directorCredential);
    const crew = await rejoin.join('Crew B', created.crewInvite);
    await rejoin.op(crew, { kind: 'claim', job: 'graphics' });
    const originalId = crew.attachment.playerId;
    const originalResume = crew.last('broadcast-welcome').resumeCredential;
    await rejoin.disconnect(crew);
    assert.equal(director.last('broadcast-presence').crew.members.find(member => member.id === originalId)?.connected, false);
    const rejoined = await rejoin.join('Crew B', created.crewInvite);
    assert.equal(rejoined.attachment.playerId, originalId, 'rejoining restores the same member id');
    assert.equal(rejoin.broadcast().members.length, 2, 'the crew list has no duplicate member');
    assert.equal(rejoin.broadcast().jobs.graphics, originalId, 'the returning member keeps their job');
    const freshResume = rejoined.last('broadcast-welcome').resumeCredential;
    assert.ok(freshResume && freshResume !== originalResume, 'the returning member gets a fresh resume credential');
    assert.equal(director.last('broadcast-presence').crew.members.find(member => member.id === originalId)?.connected, true);
    assert.ok((await rejoin.join('Old resume', originalResume)).last('error'), 'the old resume credential is replaced');
    const second = await rejoin.join('Crew B', created.crewInvite);
    assert.notEqual(second.attachment.playerId, originalId, 'a connected seat is never reclaimed by name');
  }

  // Issue #160: only the director can restart the night, and every screen gets a notice.
  {
    const restart = fixture();
    const created = await (await restart.create(basic)).json();
    const td = await restart.join('Owner', created.directorCredential);
    const crew = await restart.join('Crew', created.crewInvite);
    const viewer = await restart.join('', created.viewerInvite, 'viewer');
    await restart.op(td, { kind: 'go-live' });
    await restart.op(td, { kind: 'take', graphics: { banner: { tag: 'LIVE', text: 'Before restart', tone: 'first' } } });
    await restart.op(crew, { kind: 'restart-night' });
    assert.equal(crew.last('broadcast-error').code, 'forbidden', 'only the director restarts the night');
    await restart.op(td, { kind: 'restart-night' });
    assert.ok(td.last('broadcast-ack'), 'the director restarts the night');
    assert.equal(restart.broadcast().program.live, false, 'restart returns to Prep');
    assert.equal(restart.broadcast().program.clock.anchorT, -5, 'restart resets the room clock');
    assert.equal(restart.broadcast().program.clock.playing, false, 'restart pauses the clock');
    assert.equal(restart.broadcast().logLength, 0, 'restart clears the op log');
    assert.equal(crew.last('broadcast-notice')?.kind, 'restart', 'crew get a visible restart notice');
    assert.equal(viewer.last('broadcast-notice')?.kind, 'restart', 'viewers get a visible restart notice');
    assert.match(crew.last('broadcast-notice').message, /restart/i);
    await restart.op(td, { kind: 'take', graphics: { banner: { tag: 'LIVE', text: 'After restart', tone: 'first' } } });
    const late = await restart.join('', created.viewerInvite, 'viewer');
    const replay = late.messages.filter(message => message.type === 'broadcast-log').flatMap(message => message.ops);
    assert.equal(replay.length, 1, 'the restarted log starts fresh');
    assert.deepEqual(replay[0].op.graphics.banner.text, 'After restart');
    assert.equal(late.last('broadcast-snapshot')?.program?.live, false, 'snapshot starts in Prep');
  }

  // ── Ping fast path: zero storage I/O, bypasses mutate(), preserves error handling ──────────────────────────────
  {
    const pingFix = fixture();
    const created = await (await pingFix.create(basic)).json();
    const crewSocket = await pingFix.join('Director', created.directorCredential);
    const viewerSocket = await pingFix.join('', created.viewerInvite, 'viewer');

    let gets = 0, puts = 0, alarms = 0;
    const origGet = pingFix.state.storage.get;
    const origPut = pingFix.state.storage.put;
    const origSetAlarm = pingFix.state.storage.setAlarm;
    pingFix.state.storage.get = async key => { gets++; return origGet(key); };
    pingFix.state.storage.put = async (key, value) => { puts++; return origPut(key, value); };
    pingFix.state.storage.setAlarm = async at => { alarms++; return origSetAlarm(at); };

    now += 5_000;
    await pingFix.send(crewSocket, { type: 'ping', clientMs: 123_456 });
    assert.deepEqual(crewSocket.last('pong'), { type: 'pong', serverMs: now, clientMs: 123_456 });
    now += 5_000;
    await pingFix.send(viewerSocket, { type: 'ping', clientMs: 654_321 });
    assert.deepEqual(viewerSocket.last('pong'), { type: 'pong', serverMs: now, clientMs: 654_321 });
    assert.equal(gets, 0, 'broadcast pings perform zero storage.get calls');
    assert.equal(puts, 0, 'broadcast pings perform zero storage.put calls');
    assert.equal(alarms, 0, 'broadcast pings perform zero storage.setAlarm calls');

    // A ping resolves immediately even while this.mutate() is blocked on an in-flight storage read.
    let releaseMutation;
    const mutationGate = new Promise(resolve => { releaseMutation = resolve; });
    let blockedOnce = false;
    pingFix.state.storage.get = async key => {
      gets++;
      if (!blockedOnce) { blockedOnce = true; await mutationGate; }
      return origGet(key);
    };
    const blockedOp = pingFix.op(crewSocket, { kind: 'speed', speedIdx: 4 });
    let opDone = false;
    blockedOp.then(() => { opDone = true; });
    now += 1_000;
    await pingFix.send(viewerSocket, { type: 'ping', clientMs: 999_001 });
    assert.equal(opDone, false, 'broadcast ping does not wait behind an in-flight mutate()');
    assert.deepEqual(viewerSocket.last('pong'), { type: 'pong', serverMs: now, clientMs: 999_001 });
    releaseMutation();
    await blockedOp;
    pingFix.state.storage.get = async key => { gets++; return origGet(key); };

    // Unjoined, closed, malformed, and oversized broadcast pings preserve existing behavior.
    const unjoined = new Socket();
    pingFix.state.sockets.push(unjoined);
    await pingFix.send(unjoined, { type: 'ping', clientMs: 1 });
    assert.match(unjoined.last('error').message, /join the broadcast first/i);

    const closedViewer = await pingFix.join('', created.viewerInvite, 'viewer');
    const beforeClosed = closedViewer.messages.length;
    closedViewer.close();
    await pingFix.send(closedViewer, { type: 'ping', clientMs: 2 });
    assert.equal(closedViewer.messages.length, beforeClosed, 'closed sockets receive no pong');

    await pingFix.send(viewerSocket, { type: 'ping', pad: 'x'.repeat(8 * 1024) });
    assert.match(viewerSocket.last('error').message, /8 KiB/i, 'oversized broadcast ping still returns 8 KiB error');

    // Standard multiplayer player and spectator pings also bypass mutate() and do zero storage I/O.
    const stdFix = fixture();
    assert.equal((await stdFix.create(defaults)).status, 201);
    const stdPlayer = await stdFix.join('Alice', undefined, 'crew', { protocolVersion: 18 });
    const stdSpectator = await stdFix.join('Watcher', undefined, 'crew', { protocolVersion: 18, spectate: true });
    let stdGets = 0, stdPuts = 0, stdAlarms = 0;
    const stdOrigGet = stdFix.state.storage.get;
    const stdOrigPut = stdFix.state.storage.put;
    const stdOrigAlarm = stdFix.state.storage.setAlarm;
    stdFix.state.storage.get = async key => { stdGets++; return stdOrigGet(key); };
    stdFix.state.storage.put = async (key, value) => { stdPuts++; return stdOrigPut(key, value); };
    stdFix.state.storage.setAlarm = async at => { stdAlarms++; return stdOrigAlarm(at); };

    await stdFix.send(stdPlayer, { type: 'ping' });
    assert.deepEqual(stdPlayer.last('pong'), { type: 'pong' });
    await stdFix.send(stdSpectator, { type: 'ping' });
    assert.deepEqual(stdSpectator.last('pong'), { type: 'pong' });
    assert.equal(stdGets, 0, 'standard player and spectator pings perform zero storage.get calls');
    assert.equal(stdPuts, 0, 'standard player and spectator pings perform zero storage.put calls');
    assert.equal(stdAlarms, 0, 'standard player and spectator pings perform zero storage.setAlarm calls');

    const stdUnjoined = new Socket();
    stdFix.state.sockets.push(stdUnjoined);
    await stdFix.send(stdUnjoined, { type: 'ping' });
    assert.match(stdUnjoined.last('error').message, /join the room first/i);
  }

  // ── Batched broadcast log reads: single storage.get(keys) for 16 chunks (4,096 ops) ─────────────────────────
  {
    const logFix = fixture();
    const created = await (await logFix.create(basic)).json();
    const crew = await logFix.join('Owner', created.directorCredential);
    const totalOps = 4096;
    const chunkSize = 256;
    for (let chunk = 0; chunk < totalOps / chunkSize; chunk++) {
      const entries = [];
      for (let i = 0; i < chunkSize; i++) {
        const index = chunk * chunkSize + i;
        entries.push({
          revision: index + 1,
          t: index,
          at: now + index,
          memberId: crew.attachment.playerId,
          op: { kind: 'speed', speedIdx: 3 },
        });
      }
      logFix.state.extra.set(`bcast-log:${chunk}`, entries);
    }
    logFix.state.value.broadcast.logLength = totalOps;

    // Simulate Cloudflare DO storage returning Map entries in lexicographical key order (bcast-log:10 before bcast-log:2).
    const baseGet = logFix.state.storage.get;
    let logGetCalls = 0;
    let requestedKeys = null;
    logFix.state.storage.get = async key => {
      if (Array.isArray(key)) {
        logGetCalls++;
        requestedKeys = [...key];
        const map = await baseGet(key);
        const lexSorted = new Map([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
        return lexSorted;
      }
      return baseGet(key);
    };

    const viewer = await logFix.join('', created.viewerInvite, 'viewer');
    assert.equal(logGetCalls, 1, 'sendBroadcastLog() fetches all 16 chunks in one batched storage.get(keys) call');
    assert.equal(requestedKeys.length, 16);
    const viewerReplay = viewer.messages.filter(m => m.type === 'broadcast-log').flatMap(m => m.ops);
    assert.equal(viewerReplay.length, totalOps);
    assert.equal(viewerReplay[0].revision, 1);
    assert.equal(viewerReplay[totalOps - 1].revision, totalOps);
    for (let i = 0; i < totalOps; i++) {
      assert.equal(viewerReplay[i].revision, i + 1, `viewer op ${i} is in exact chunk and revision order`);
      assert.equal(viewerReplay[i].memberId, '', 'viewer replay redacts memberId');
    }

    logGetCalls = 0;
    await logFix.send(crew, { type: 'broadcast-resync' });
    assert.equal(logGetCalls, 1, 'crew resync also fetches all 16 chunks in one batched storage.get(keys) call');
    const crewReplay = crew.messages.filter(m => m.type === 'broadcast-log').flatMap(m => m.ops);
    assert.equal(crewReplay.length, totalOps);
    assert.equal(crewReplay[0].memberId, crew.attachment.playerId, 'crew replay preserves memberId');
  }

  // ── Idle expiration respects open sockets and in-memory ping activity ───────────────────────────────────────
  {
    const IDLE_MS = 24 * 60 * 60 * 1000;
    const idleFix = fixture();
    const created = await (await idleFix.create(basic)).json();
    const viewer = await idleFix.join('', created.viewerInvite, 'viewer');

    // Case 1: Open socket still connected after IDLE_MS (even after DO restart resets in-memory ping timestamp).
    idleFix.restart();
    now += IDLE_MS;
    await idleFix.alarm();
    assert.ok(idleFix.state.value, 'room with open socket is not deleted at IDLE_MS');
    assert.equal(idleFix.state.alarmAt, now + IDLE_MS, 'idle alarm is extended when open sockets exist');

    // Case 2: Viewer pings, then disconnects. The disconnect persists the recent ping activity, so a fresh
    // Durable Object instance does not lose ping-only activity and expire the room early.
    now += IDLE_MS - 60_000;
    await idleFix.send(viewer, { type: 'ping', clientMs: now });
    const pingTime = now;
    await idleFix.disconnect(viewer);
    assert.equal(idleFix.state.value.lastActivity, pingTime, 'viewer disconnect persists the latest ping activity');
    idleFix.restart();
    now += 60_000; // reaches the stale room.lastActivity + IDLE_MS, but only 60s after pingTime
    await idleFix.alarm();
    assert.ok(idleFix.state.value, 'room with recent ping activity is not deleted after a fresh instance restart');
    assert.equal(idleFix.state.alarmAt, pingTime + IDLE_MS, 'idle alarm is extended from persisted ping activity');

    // Case 3: Once IDLE_MS passes after the last ping with no open sockets, room storage is deleted.
    now = pingTime + IDLE_MS;
    await idleFix.alarm();
    assert.equal(idleFix.state.value, null, 'room storage is deleted once IDLE_MS passes with no activity');
  }

  console.log('Broadcast rooms passed: normalization, v18 gating, scoped credentials, claims, retries, override, lease handoffs, private streams, invite rotation, epoch eviction, the room clock, the op log and crew jobs.');
} finally {
  // A watch party keeps its station through room creation, for election night and for a full cycle.
for (const extra of [{}, { cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, generationVersion: 5 }]) {
  const f = fixture();
  const response = await f.create({ watch: { observer: { reckless: true } }, ...extra });
  assert.equal(response.status, 201);
  assert.deepEqual(f.state.value.options.watch, { observer: { reckless: true } });
  assert.equal(!!f.state.value.options.cycle, 'cycle' in extra);
}

Date.now = originalNow;
}
