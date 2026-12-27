// Run the actual Durable Object handlers with in-memory storage, sockets and a controlled clock.
// Only the Cloudflare base class is replaced; no duplicate implementation of the barrier is tested.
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
const { Room } = loadTypeScript('../src/worker/room.ts', { 'cloudflare:workers': { DurableObject: class {} }, './broadcast-room': broadcastRoom, './broadcast-validation': validation, '../shared/protocol': protocol, '../shared/watch': loadTypeScript('../src/shared/watch.ts'), './watch-clock': watchClock, '../shared/broadcast-scenario': scenarioModule, '../shared/broadcast-clock': clockModule });
const desktopCors = loadTypeScript('../src/shared/desktop-cors.ts');
const worker = loadTypeScript('../src/worker/index.ts', { '../shared/protocol': protocol, './room': { Room }, './user-store': { UserStore: class {} }, './auth': { authRoute: async () => null, readSession: async () => null, hasAuthConfig: () => false, clearSessionCookie: () => '' }, '../shared/desktop-cors': desktopCors }).default;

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
  send(raw) {
    const message = JSON.parse(raw);
    if (message.type === 'resolved') assert.equal(this.state.value.history.at(-1)?.turn, message.turn, 'resolution is persisted before it is broadcast');
    this.messages.push(message);
  }
  close() { this.readyState = 3; }
  last(type) { return this.messages.filter(message => message.type === type).at(-1); }
}
function stateFor(value) {
  const state = { value: value && structuredClone(value), sockets: [], alarmAt: null };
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
async function fixture({ reports = true, timer = 30, legacy = false, start = true, generationVersion = 3, houseGeographyVersion = 1, primary, tooCloseProjections = false, difficulty = 'normal' } = {}) {
  const state = stateFor();
  const room = new Room(state, {});
  const options = { ...protocol.DEFAULT_ROOM_OPTIONS('REPORTS'), generationVersion, houseGeographyVersion, collectiveReports: reports, tooCloseProjections, difficulty, turnSeconds: timer, ...(primary ? { primary } : {}) };
  const created = await room.fetch(new Request('https://room/__create', { method: 'POST', body: JSON.stringify({ code: 'ABCDE', options }) }));
  assert.equal(created.status, 201);
  if (legacy) { delete state.value.options.collectiveReports; delete state.value.options.difficulty; }
  const tokens = new Map();
  const join = async (name, id, version = generationVersion === 7 ? 22 : generationVersion === 6 ? 21 : houseGeographyVersion === 3 ? 18 : houseGeographyVersion === 2 ? 14 : generationVersion === 4 ? primary ? 12 : 11 : tooCloseProjections && !primary ? 10 : primary ? primary.version + 5 : 5) => {
    const socket = new Socket(state); state.sockets.push(socket);
    const resumeToken = id ? tokens.get(id) : undefined;
    await room.webSocketMessage(socket, JSON.stringify({ type: 'join', name, playerId: id, ...(resumeToken ? { resumeToken } : {}), protocolVersion: version }));
    const welcome = socket.last('welcome');
    if (welcome?.resumeToken) tokens.set(welcome.you, welcome.resumeToken);
    return socket;
  };
  const a = await join('A'), b = await join('B');
  const send = (socket, message) => room.webSocketMessage(socket, JSON.stringify(message));
  if (start) await send(a, { type: 'start' });
  return { state, room, a, b, join, send };
}
async function resolveWithCall(f) {
  const turn = f.state.value.turn;
  await f.send(f.a, { type: 'submit', turn, calls: [{ contestId: 'PRES-OH', cand: 0 }] });
  await f.send(f.b, { type: 'submit', turn, calls: [] });
  return turn;
}
try {
  // Exercise the public API as well as the Durable Object: the HTTP options gate
  // must accept the same generation as new-room defaults, including partial options.
  async function createViaApi(options) {
    const states = [];
    const env = { ROOMS: {
      idFromName: code => code,
      get() {
        const state = stateFor(); states.push(state);
        const room = new Room(state, {});
        return { fetch: (url, init) => room.fetch(new Request(url, init)) };
      },
    } };
    const response = await worker.fetch(new Request('https://game/api/rooms', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ options }),
    }), env);
    return { response, states };
  }
  for (const options of [undefined, { seed: 'PARTIAL' }, { generationVersion: 7 }, { generationVersion: 6 }, { generationVersion: 5 }, { generationVersion: 4 }, { generationVersion: 3 }, { generationVersion: 2, collectiveReports: false }, { generationVersion: 1, collectiveReports: false }]) {
    const { response, states } = await createViaApi(options);
    assert.equal(response.status, 201, `public API accepts ${JSON.stringify(options) ?? 'default'} options`);
    assert.equal(states.length, 1);
    assert.equal(states[0].value.options.generationVersion, options?.generationVersion ?? 7);
    // Generation 4 and newer rooms use district presidential counties; older generations keep version 2.
    assert.equal(states[0].value.options.houseGeographyVersion, (options?.generationVersion ?? 7) >= 4 ? 3 : 2);
    assert.equal(states[0].value.options.collectiveReports, options?.collectiveReports ?? true);
    assert.equal(states[0].value.options.difficulty, 'normal', 'missing room difficulty defaults to normal');
  }
  for (const generationVersion of [0, 8, '4', null, {}]) {
    const { response, states } = await createViaApi({ generationVersion });
    assert.equal(response.status, 400, `public API rejects unsupported generation ${generationVersion}`);
    assert.equal(states.length, 0, 'invalid options never allocate a room');
  }
  const invalidDifficulty = await createViaApi({ difficulty: 'impossible' });
  assert.equal(invalidDifficulty.response.status, 400, 'v4 room creation rejects unknown difficulty');
  const currentDefaults = protocol.DEFAULT_ROOM_OPTIONS('COMPAT');
  assert.equal(currentDefaults.houseGeographyVersion, 3);
  assert.equal(protocol.canJoinRoom(currentDefaults, 22), true);
  assert.equal(protocol.canJoinRoom(currentDefaults, 17), false, 'protocol 17 clients cannot join geography 3 rooms');
  assert.equal(protocol.canJoinRoom({ ...currentDefaults, houseGeographyVersion: 2 }, 20), false);
  assert.equal(protocol.canJoinRoom(currentDefaults, 14), false);
  const { houseGeographyVersion: _geography, ...currentDefaultsNoGeography } = currentDefaults;
  assert.equal(currentDefaultsNoGeography.collectiveReports, true);
  assert.equal(currentDefaultsNoGeography.generationVersion, 7, 'new general rooms default to generation 7');
  const defaults = { ...currentDefaultsNoGeography, generationVersion: 4 };
  assert.equal(protocol.MP_PROTOCOL_VERSION, 22);
  assert.equal(defaults.tooCloseProjections, true);
  assert.equal(protocol.canJoinRoom(defaults, 11), true);
  assert.equal(protocol.canJoinRoom(defaults, 12), true);
  assert.equal(protocol.canJoinRoom(defaults, 10), false, 'v4 rooms require clients that know how to build v4 nights');
  assert.equal(protocol.canJoinRoom(defaults, 9), false);
  assert.equal(protocol.canJoinRoom({ ...defaults, difficulty: 'wild' }, 13), false, 'protocol 13 clients must refresh for difficulty-enabled rooms');
  assert.equal(protocol.canJoinRoom({ ...defaults, difficulty: 'wild' }, 14), true);
  const v5Room = { ...defaults, generationVersion: 5 };
  assert.equal(protocol.canJoinRoom(v5Room, 14), false, 'v4 clients must refresh before joining v5 rooms');
  assert.equal(protocol.canJoinRoom(v5Room, 15), true, 'protocol 15 clients support v5 shake-up nights');
  const v6Room = { ...defaults, generationVersion: 6 };
  assert.equal(protocol.canJoinRoom(v6Room, 20), false, 'v5 clients must refresh before joining v6 rooms');
  assert.equal(protocol.canJoinRoom(v6Room, 21), true, 'protocol 21 clients support v6 counting schedules');
  const oldDifficultyRoom = await fixture({ start: false, generationVersion: 4, houseGeographyVersion: 1, difficulty: 'wild' });
  assert.equal(oldDifficultyRoom.a.last('error').fatal, true, 'older client is rejected from a difficulty room');
  assert.match(oldDifficultyRoom.a.last('error').message, /refresh the page to update/i);
  const v3Defaults = { ...defaults, generationVersion: 3 };
  assert.equal(protocol.canJoinRoom(v3Defaults, 10), true, 'existing v3 rooms retain their client protocol support');
  assert.equal(protocol.canJoinRoom(v3Defaults, 4), false, 'older generation 3 clients must refresh for the calibrated model');
  for (const protocolVersion of [5, 6, 7, 8]) {
    assert.equal(protocol.canJoinRoom({ ...v3Defaults, tooCloseProjections: false }, protocolVersion), true, 'older clients retain compatibility with v3 general rooms');
  }
  assert.equal(protocol.canJoinRoom(defaults, 3), false, 'older scenario clients cannot enter generation 4 rooms');
  assert.equal(protocol.canJoinRoom(defaults, 2), false, 'clients without report acknowledgments cannot enter barrier rooms');
  const primaryProtocolOptions = { ...defaults, primary: { version: 3, party: 'R', candidates: ['Riley Monroe', 'Alex Chen'] }, modes: { pres: true, sen: false, hou: false } };
  assert.equal(protocol.canJoinRoom(primaryProtocolOptions, 12), true, 'protocol 12 clients can join v4 primary rooms');
  assert.equal(protocol.canJoinRoom(primaryProtocolOptions, 11), false, 'protocol 11 clients must refresh before joining v4 primary rooms');
  const { collectiveReports: _reports, tooCloseProjections: _close, ...oldV2 } = { ...defaults, generationVersion: 2 };
  assert.equal(protocol.canJoinRoom(oldV2, 2), true);
  assert.equal(protocol.canJoinRoom(oldV2, 4), true);
  assert.equal(protocol.canJoinRoom(oldV2, 5), true);
  const { generationVersion: _generation, ...oldV1 } = oldV2;
  assert.equal(protocol.canJoinRoom(oldV1, undefined), true);
  assert.equal(protocol.canJoinRoom(oldV1, 3), true);
  assert.equal(protocol.canJoinRoom(oldV1, 4), true);
  assert.equal(protocol.canJoinRoom(oldV1, 5), true);

  const primaryOptions = { version: 2, party: 'R', candidates: ['Alex North', 'Jordan South'] };
  const primaryDefault = await createViaApi({ primary: primaryOptions, modes: { pres: true, sen: false, hou: false } });
  assert.equal(primaryDefault.response.status, 201, 'primary rooms can omit their generation version');
  assert.equal(primaryDefault.states[0].value.options.generationVersion, 4, 'new primary rooms default to generation 4');
  const primaryV4 = await createViaApi({ generationVersion: 4, primary: primaryOptions, modes: { pres: true, sen: false, hou: false } });
  assert.equal(primaryV4.response.status, 201, 'explicit generation 4 primary rooms are accepted');
  assert.equal(primaryV4.states[0].value.options.generationVersion, 4);
  const storedPrimaryV3 = await createViaApi({ generationVersion: 3, primary: primaryOptions, modes: { pres: true, sen: false, hou: false } });
  assert.equal(storedPrimaryV3.response.status, 201, 'stored generation 3 primary rooms remain valid');
  const primaryWrongGeneration = await createViaApi({ generationVersion: 2, primary: primaryOptions, modes: { pres: true, sen: false, hou: false } });
  assert.equal(primaryWrongGeneration.response.status, 400, 'primary rooms reject incompatible generation versions');
  const primaryWithoutReports = await createViaApi({ generationVersion: 4, collectiveReports: false, primary: primaryOptions, modes: { pres: true, sen: false, hou: false } });
  assert.equal(primaryWithoutReports.response.status, 400, 'primary rooms require collective reports');

  const v4Room = await fixture({ generationVersion: 4, start: false });
  assert.equal(v4Room.state.value.options.generationVersion, 4, 'the room worker stores generation 4 as an immutable room option');
  const v4OldClient = await v4Room.join('Old v4 client', undefined, 10);
  assert.equal(v4OldClient.last('error').fatal, true, 'protocol 10 clients cannot join v4 rooms');
  const v4GovernorModes = { pres: false, sen: false, hou: false, gov: true };
  await v4Room.send(v4Room.a, { type: 'options', options: { ...v4Room.state.value.options, modes: v4GovernorModes } });
  assert.deepEqual(v4Room.state.value.options.modes, v4GovernorModes, 'generation 4 rooms accept Governor mode');
  assert.equal(v4Room.state.value.options.collectiveReports, true);
  assert.equal(v4Room.state.value.options.turnSeconds, 30);
  await v4Room.send(v4Room.a, { type: 'start' });
  assert.equal(v4Room.state.value.deadline, now + 30_000, 'v4 timed rooms start their configured turn timer');
  await resolveWithCall(v4Room);
  assert.deepEqual(v4Room.state.value.report, { turn: 1, ready: [] }, 'v4 resolutions retain the collective report barrier');
  assert.equal(v4Room.state.value.deadline, null, 'the shared report pauses the v4 turn timer');
  // House reporting geography is a persisted simulation choice, never a lobby edit.
  for (const houseGeographyVersion of [0, 4, null, '2', false]) {
    const invalid = await createViaApi({ houseGeographyVersion });
    assert.equal(invalid.response.status, 400, 'the API rejects malformed House geography versions');
    assert.equal(invalid.states.length, 0);
    assert.equal(protocol.canJoinRoom({ ...currentDefaults, houseGeographyVersion }, 13), false);
  }
  const explicitLegacy = await createViaApi({ generationVersion: 4, houseGeographyVersion: 1 });
  assert.equal(explicitLegacy.response.status, 201);
  assert.equal(explicitLegacy.states[0].value.options.houseGeographyVersion, 1);
  assert.equal(protocol.canJoinRoom(explicitLegacy.states[0].value.options, 11), true);
  const countyLobby = await fixture({ start: false, houseGeographyVersion: 2 });
  assert.equal(countyLobby.a.last('lobby').options.houseGeographyVersion, 2);
  const staleCounty = await countyLobby.join('Old county client', undefined, 12);
  assert.equal(staleCounty.last('error').fatal, true, 'old clients cannot join a new county night');
  assert.equal(staleCounty.last('welcome'), undefined);
  await countyLobby.send(countyLobby.a, { type: 'options', options: { ...countyLobby.state.value.options, houseGeographyVersion: 1 } });
  assert.match(countyLobby.a.last('error').message, /House geography cannot change/);
  assert.equal(countyLobby.state.value.options.houseGeographyVersion, 2);
  const { houseGeographyVersion: _countyVersion, ...countyEdit } = countyLobby.state.value.options;
  await countyLobby.send(countyLobby.a, { type: 'options', options: { ...countyEdit, assist: 'analyst' } });
  assert.equal(countyLobby.state.value.options.houseGeographyVersion, 2, 'an omitted lobby field retains the room geography');
  assert.equal(countyLobby.state.value.options.assist, 'analyst');
  countyLobby.b.attachment.protocolVersion = 12;
  await countyLobby.send(countyLobby.a, { type: 'start' });
  assert.match(countyLobby.a.last('error').message, /everyone.*refresh/i);
  assert.equal(countyLobby.state.value.started, false);
  countyLobby.b.attachment.protocolVersion = 13;
  await countyLobby.send(countyLobby.a, { type: 'start' });
  assert.equal(countyLobby.state.value.started, true);
  countyLobby.a.attachment.protocolVersion = 12;
  await countyLobby.send(countyLobby.a, { type: 'submit', turn: 1, calls: [] });
  assert.equal(countyLobby.a.last('error').fatal, true, 'a stale hibernating client cannot advance county geography 2');
  assert.deepEqual(countyLobby.state.value.submissions, {});

  const legacyCountyLobby = await fixture({ start: false });
  delete legacyCountyLobby.state.value.options.houseGeographyVersion;
  await legacyCountyLobby.send(legacyCountyLobby.a, { type: 'options', options: { ...legacyCountyLobby.state.value.options, assist: 'analyst' } });
  assert.equal(legacyCountyLobby.state.value.options.houseGeographyVersion, 1, 'pre-existing rooms without a geography field keep legacy units');
  await legacyCountyLobby.send(legacyCountyLobby.a, { type: 'options', options: { ...legacyCountyLobby.state.value.options, houseGeographyVersion: 2 } });
  assert.match(legacyCountyLobby.a.last('error').message, /House geography cannot change/);
  assert.equal(legacyCountyLobby.state.value.options.houseGeographyVersion, 1);

  // Governor coverage is opt-in and requires clients that actually generate the races.
  const governorModes = { pres: false, sen: false, hou: false, gov: true };
  const governorCreated = await createViaApi({ modes: governorModes });
  assert.equal(governorCreated.response.status, 201);
  assert.deepEqual(governorCreated.states[0].value.options.modes, governorModes);
  for (const gov of ['true', 1, null, {}]) {
    assert.equal((await createViaApi({ modes: { ...governorModes, gov } })).response.status, 400, 'governor mode validates as a boolean');
  }
  assert.equal((await createViaApi({ generationVersion: 2, modes: governorModes })).response.status, 400, 'old simulation rooms cannot change their election layout');
  const governorLobby = await fixture({ start: false });
  governorLobby.a.attachment.protocolVersion = 9;
  await governorLobby.send(governorLobby.a, { type: 'options', options: { ...governorLobby.state.value.options, modes: governorModes } });
  assert.match(governorLobby.a.last('error').message, /everyone.*refresh/i);
  assert.equal(governorLobby.state.value.options.modes.gov, undefined, 'old connected guests cannot silently omit governor races');
  governorLobby.b.attachment.protocolVersion = 9;
  await governorLobby.send(governorLobby.a, { type: 'options', options: { ...governorLobby.state.value.options, modes: governorModes } });
  assert.deepEqual(governorLobby.state.value.options.modes, governorModes);
  await governorLobby.send(governorLobby.a, { type: 'start' });
  assert.equal(governorLobby.state.value.started, true);
  assert.deepEqual(governorLobby.a.last('started').options.modes, governorModes);
  const oldGovernorGuest = await governorLobby.join('Outdated', undefined, 8);
  assert.equal(oldGovernorGuest.last('error').fatal, true);
  assert.equal(oldGovernorGuest.last('started'), undefined);
  await governorLobby.send(governorLobby.a, { type: 'submit', turn: 1, calls: [{ contestId: 'GOV-IN', cand: 0 }] });
  await governorLobby.send(governorLobby.b, { type: 'submit', turn: 1, calls: [{ contestId: 'GOV-IN', cand: 1 }] });
  assert.equal(governorLobby.state.value.history[0].submissions[governorLobby.a.attachment.playerId][0].contestId, 'GOV-IN');
  assert.equal(governorLobby.state.value.report.turn, 1, 'governor calls participate in the collective report barrier');
  const governorGuestId = governorLobby.b.attachment.playerId;
  governorLobby.b.close();
  const governorRejoin = await governorLobby.join('B', governorGuestId, 9);
  assert.deepEqual(governorRejoin.last('started').options.modes, governorModes);
  assert.equal(governorRejoin.last('history').turns[0].submissions[governorGuestId][0].contestId, 'GOV-IN');
  assert.equal(governorRejoin.last('progress').report.turn, 1);
  // A peer may disconnect before the host enables governors; its old client must
  // still refresh on return instead of replaying an incomplete race slate.
  const offlineLobby = await fixture({ start: false });
  const offlineGuestId = offlineLobby.b.attachment.playerId;
  offlineLobby.b.close();
  offlineLobby.a.attachment.protocolVersion = 9;
  await offlineLobby.send(offlineLobby.a, { type: 'options', options: { ...offlineLobby.state.value.options, modes: governorModes } });
  assert.deepEqual(offlineLobby.state.value.options.modes, governorModes);
  const oldOfflineRejoin = await offlineLobby.join('B', offlineGuestId, 8);
  assert.equal(oldOfflineRejoin.last('error').fatal, true);
  assert.equal(oldOfflineRejoin.last('welcome'), undefined);
  const currentOfflineRejoin = await offlineLobby.join('B', offlineGuestId, 9);
  assert.deepEqual(currentOfflineRejoin.last('lobby').options.modes, governorModes);
  assert.equal(currentOfflineRejoin.attachment.playerId, offlineGuestId, 'refresh retains the disconnected player’s network identity');
  // Hibernating socket attachments are checked again for every game message.
  governorRejoin.attachment.protocolVersion = 8;
  await governorLobby.send(governorRejoin, { type: 'report-ready', turn: 1 });
  assert.equal(governorRejoin.last('error').fatal, true);
  assert.deepEqual(governorLobby.state.value.report.ready, []);

  // Primary settings cross the API, Durable Object, lobby and reconnect boundaries unchanged.
  const primary = { version: 1, party: 'D', candidates: ['Alex Morgan', 'Jordan Ellis', 'Sam Rivera', 'Casey Lee'] };
  const primaryRoom = { ...defaults, generationVersion: 3, primary };
  assert.equal(protocol.canJoinRoom(primaryRoom, 5), false, 'general-election clients cannot run a primary season');
  assert.equal(protocol.canJoinRoom(primaryRoom, 6), true);
  assert.equal(protocol.canJoinRoom(primaryRoom, '6'), false);
  assert.equal(protocol.canJoinRoom(primaryRoom, 7), true, 'new clients still support the original primary rules');
  assert.equal(protocol.canJoinRoom(primaryRoom, 8), true);
  assert.equal(protocol.canJoinRoom(primaryRoom, 9), true);
  assert.equal(protocol.canJoinRoom(primaryRoom, 10), true);
  assert.equal(protocol.canJoinRoom(primaryRoom, protocol.MP_PROTOCOL_VERSION + 1), false, 'unknown future protocol versions are rejected');
  const createdPrimary = await createViaApi({ primary: { ...primary, candidates: [' Alex   Morgan ', ...primary.candidates.slice(1)] } });
  assert.equal(createdPrimary.response.status, 201);
  assert.deepEqual(createdPrimary.states[0].value.options.primary, primary, 'API stores a canonical roster');
  assert.deepEqual(createdPrimary.states[0].value.options.modes, { pres: true, sen: false, hou: false });
  const mixedPrimary = await createViaApi({ primary, modes: governorModes, houseGeographyVersion: 1 });
  assert.equal(mixedPrimary.response.status, 201);
  assert.deepEqual(mixedPrimary.states[0].value.options.modes, { pres: true, sen: false, hou: false }, 'primary format canonically removes every general-election coverage bit, including gov');
  assert.equal(protocol.canJoinRoom(mixedPrimary.states[0].value.options, 11), false, 'protocol 11 cannot replay a new v4 primary season');
  assert.equal(protocol.canJoinRoom(mixedPrimary.states[0].value.options, 12), true, 'protocol 12 can replay a new v4 primary season');
  const primaryV2 = { ...primary, version: 2 };
  assert.equal(protocol.canJoinRoom({ ...defaults, generationVersion: 3, primary: primaryV2 }, 6), false, 'v2 counting rules require current clients');
  assert.equal(protocol.canJoinRoom({ ...defaults, generationVersion: 3, primary: primaryV2 }, 7), true);
  const createdV2 = await createViaApi({ primary: primaryV2 });
  assert.equal(createdV2.response.status, 201);
  assert.deepEqual(createdV2.states[0].value.options.primary, primaryV2, 'new rooms preserve explicit v2 simulation identity');
  const v2Game = await fixture({ primary: primaryV2 });
  assert.deepEqual(v2Game.a.last('started').options.primary, primaryV2);
  const v1Client = await v2Game.join('Primary v1 client', undefined, 6);
  assert.equal(v1Client.last('error').fatal, true);
  assert.equal(v1Client.last('started'), undefined);
  v2Game.a.attachment.protocolVersion = 6;
  await v2Game.send(v2Game.a, { type: 'submit', turn: 1, calls: [] });
  assert.equal(v2Game.a.last('error').fatal, true, 'old connected clients cannot advance v2 rooms');
  assert.deepEqual(v2Game.state.value.submissions, {});
  v2Game.a.attachment.protocolVersion = 7;
  await resolveWithCall(v2Game);
  assert.equal(v2Game.state.value.report.turn, 1);
  const primaryV3 = { ...primary, version: 3 };
  assert.equal(protocol.canJoinRoom({ ...defaults, generationVersion: 3, primary: primaryV3 }, 7), false, 'shared counting schedules cannot be mixed with v2 clients');
  assert.equal(protocol.canJoinRoom({ ...defaults, generationVersion: 3, primary: primaryV3 }, 8), true);
  const createdV3 = await createViaApi({ primary: primaryV3 });
  assert.equal(createdV3.response.status, 201);
  assert.deepEqual(createdV3.states[0].value.options.primary, primaryV3);
  const v3Game = await fixture({ primary: primaryV3 });
  assert.deepEqual(v3Game.a.last('started').options.primary, primaryV3);
  const oldV2Client = await v3Game.join('Primary v2 client', undefined, 7);
  assert.equal(oldV2Client.last('error').fatal, true);
  assert.equal(oldV2Client.last('started'), undefined);
  v3Game.a.attachment.protocolVersion = 7;
  await v3Game.send(v3Game.a, { type: 'submit', turn: 1, calls: [] });
  assert.equal(v3Game.a.last('error').fatal, true, 'stale connected clients cannot advance shared-schedule rooms');
  assert.deepEqual(v3Game.state.value.submissions, {});
  v3Game.a.attachment.protocolVersion = 8;
  await resolveWithCall(v3Game);
  assert.equal(v3Game.state.value.report.turn, 1);
  for (const badPrimary of [null, [], {}, { ...primary, version: 4 }, { ...primary, party: 'I' }, { ...primary, candidates: ['Only One'] }, { ...primary, candidates: Array(7).fill('Name') }, { ...primary, candidates: ['Alex', 'alex'] }, { ...primary, candidates: ['Alex', '   '] }, { ...primary, candidates: ['Alex', 'B'.repeat(41)] }, { ...primary, candidates: ['Alex', 'Bad\nName'] }, { ...primary, candidates: ['Alex', 123] }]) {
    const invalid = await createViaApi({ primary: badPrimary });
    assert.equal(invalid.response.status, 400, `reject invalid primary ${JSON.stringify(badPrimary)}`);
    assert.equal(invalid.states.length, 0);
  }
  for (const incompatible of [{ primary, generationVersion: 2 }, { primary, collectiveReports: false }]) {
    assert.equal((await createViaApi(incompatible)).response.status, 400, 'new primary rules require current simulation and collective reports');
  }
  const cycle = { version: 1, parties: ['D'], newsLevel: 'rich' };
  const createdCycle = await createViaApi({ cycle, modes: { pres: false, sen: true, hou: false }, tooCloseProjections: false });
  assert.equal(createdCycle.response.status, 201, 'cycle rooms pass through the room options boundary');
  assert.equal(createdCycle.states[0].value.options.generationVersion, 5);
  assert.equal(createdCycle.states[0].value.options.collectiveReports, true);
  assert.equal(createdCycle.states[0].value.options.tooCloseProjections, false, 'cycle room preserves the requested projection setting');
  assert.deepEqual(createdCycle.states[0].value.options.modes, { pres: true, sen: true, hou: false }, 'cycle room enables presidential mode');
  for (const invalidCycle of [{ ...cycle, version: 2 }, { ...cycle, parties: [] }, { ...cycle, parties: ['D', 'D'] }, { ...cycle, parties: ['I'] }, { ...cycle, newsLevel: 'loud' }]) {
    assert.equal((await createViaApi({ cycle: invalidCycle })).response.status, 400, 'room boundary rejects malformed cycle options');
  }
  for (const incompatible of [{ cycle, primary }, { primary, watch: { observer: {} } }, { cycle, generationVersion: 4 }]) {
    assert.equal((await createViaApi(incompatible)).response.status, 400, 'cycle settings cannot combine with primary or another generation, and primaries have no watch party');
  }
  const primaryGame = await fixture({ primary });
  assert.deepEqual(primaryGame.a.last('started').options.primary, primary);
  assert.deepEqual(primaryGame.b.last('started').options.primary, primary);
  const outdated = await primaryGame.join('Old client', undefined, 5);
  assert.equal(outdated.last('error').fatal, true);
  assert.equal(outdated.last('started'), undefined);
  primaryGame.a.attachment.protocolVersion = 5;
  await primaryGame.send(primaryGame.a, { type: 'submit', turn: 1, calls: [] });
  assert.equal(primaryGame.a.last('error').fatal, true, 'stale hibernating sockets cannot advance a primary');
  assert.deepEqual(primaryGame.state.value.submissions, {});
  primaryGame.a.attachment.protocolVersion = 6;
  await resolveWithCall(primaryGame);
  const primaryGuestId = primaryGame.b.attachment.playerId;
  primaryGame.b.close();
  const primaryRejoin = await primaryGame.join('B', primaryGuestId, 6);
  assert.deepEqual(primaryRejoin.last('started').options.primary, primary);
  assert.equal(primaryRejoin.last('history').turns.length, 1);
  assert.equal(primaryRejoin.last('progress').report.turn, 1, 'primary rejoin retains the shared report barrier');
  await primaryGame.send(primaryGame.a, { type: 'report-ready', turn: 1 });
  await primaryGame.send(primaryRejoin, { type: 'report-ready', turn: 1 });
  await primaryGame.send(primaryGame.a, { type: 'submit', turn: 2, calls: [], skipToNextVote: true });
  await primaryGame.send(primaryRejoin, { type: 'submit', turn: 2, calls: [], skipToNextVote: true });
  assert.equal(primaryGame.state.value.turn, 3);
  assert.deepEqual(primaryGame.state.value.report, { turn: 2, ready: [] }, 'returns-only primary turns still pause for a possible nomination announcement');
  assert.equal(primaryGame.state.value.deadline, null);
  await primaryGame.send(primaryGame.a, { type: 'report-ready', turn: 2 });
  assert.equal(primaryGame.state.value.report.turn, 2, 'all networks must finish a returns-only report');
  await primaryGame.send(primaryRejoin, { type: 'report-ready', turn: 2 });
  assert.equal(primaryGame.state.value.report, null);

  const switchLobby = await fixture({ start: false });
  switchLobby.a.attachment.protocolVersion = 6;
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary } });
  assert.match(switchLobby.a.last('error').message, /everyone.*refresh/i);
  assert.equal(switchLobby.state.value.options.primary, undefined, 'cannot silently switch a connected old guest into primaries');
  switchLobby.b.attachment.protocolVersion = 6;
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary } });
  assert.deepEqual(switchLobby.state.value.options.primary, primary);
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary: { ...primary, candidates: ['Same', 'Same'] } } });
  assert.match(switchLobby.a.last('error').message, /invalid room options/i);
  assert.deepEqual(switchLobby.state.value.options.primary, primary, 'invalid lobby edits cannot alter the saved roster');
  switchLobby.a.attachment.protocolVersion = 7;
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary: primaryV2 } });
  assert.match(switchLobby.a.last('error').message, /everyone.*refresh/i);
  assert.equal(switchLobby.state.value.options.primary.version, 1, 'an older connected guest cannot be silently upgraded to primary v2');
  switchLobby.a.attachment.protocolVersion = 8;
  switchLobby.b.attachment.protocolVersion = 7;
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary: primaryV3 } });
  assert.match(switchLobby.a.last('error').message, /everyone.*refresh/i);
  assert.equal(switchLobby.state.value.options.primary.version, 1, 'v3 cannot silently change an older connected guest’s counting schedule');
  switchLobby.b.attachment.protocolVersion = 8;
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary: primaryV3 } });
  assert.deepEqual(switchLobby.state.value.options.primary, primaryV3, 'all current clients can agree on v3 before starting');
  await switchLobby.send(switchLobby.a, { type: 'options', options: { ...switchLobby.state.value.options, primary: undefined, modes: defaults.modes } });
  assert.equal(switchLobby.state.value.options.primary, undefined, 'host can return to general election before starting');

  // Existing Hibernation API sockets may adopt new code without a new join.
  // A missing attachment version and protocol 4 both need a refresh in gen3.
  for (const staleVersion of [undefined, 4]) {
    const stale = await fixture();
    const id = stale.a.attachment.playerId;
    stale.a.attachment.protocolVersion = staleVersion;
    await stale.send(stale.a, { type: 'submit', turn: 1, calls: [] });
    assert.equal(stale.a.last('error').fatal, true);
    assert.match(stale.a.last('error').message, /refresh/i);
    assert.deepEqual(stale.state.value.submissions, {}, 'an old connected client cannot mutate the current turn');
    await stale.send(stale.a, { type: 'ping' });
    assert.equal(stale.a.last('pong'), undefined, 'old connected clients receive the refresh error on heartbeat too');
    const refreshed = await stale.join('A', id, 5);
    assert.equal(refreshed.attachment.protocolVersion, 5, 'join records protocol in the durable socket attachment');
    await stale.send(refreshed, { type: 'submit', turn: 1, calls: [] });
    assert.deepEqual(stale.state.value.submissions[id], [], 'the refreshed current client can resume the saved room');
  }
  for (const generationVersion of [1, 2]) {
    const oldSocket = await fixture({ generationVersion });
    delete oldSocket.a.attachment.protocolVersion;
    await oldSocket.send(oldSocket.a, { type: 'submit', turn: 1, calls: [] });
    assert.deepEqual(oldSocket.state.value.submissions[oldSocket.a.attachment.playerId], [], 'older generation attachments remain compatible');
    assert.equal(oldSocket.a.last('error'), undefined);
  }

  const editableVote = await fixture({ reports: false, timer: 0 });
  await editableVote.send(editableVote.a, { type: 'submit', turn: 1, calls: [], skipToNextVote: false });
  const editableId = editableVote.a.attachment.playerId;
  await editableVote.send(editableVote.a, { type: 'advance-vote', turn: 1, skipToNextVote: true, skipCalledRaces: true });
  assert.deepEqual(editableVote.state.value.submissions[editableId], [], 'changing the vote does not resubmit or alter locked calls');
  assert.equal(editableVote.state.value.skipVotes[editableId], true, 'a locked player can change to Ready');
  assert.equal(editableVote.state.value.skipCalledVotes[editableId], true);
  await editableVote.send(editableVote.b, { type: 'submit', turn: 1, calls: [], skipToNextVote: true, skipCalledRaces: true });
  assert.equal(editableVote.state.value.history[0].skipToNextVote, true, 'the updated vote is used when the room resolves');
  assert.equal(editableVote.state.value.history[0].skipCalledRaces, true);

  const absentVoter = await fixture({ reports: false, timer: 0 });
  await absentVoter.send(absentVoter.a, { type: 'submit', turn: 1, calls: [], skipToNextVote: true, skipCalledRaces: true });
  absentVoter.b.close(); await absentVoter.room.webSocketClose(absentVoter.b);
  now += 90_000; await absentVoter.room.alarm();
  assert.equal(absentVoter.state.value.history[0].skipToNextVote, true, 'a disconnected non-submitter does not cancel a unanimous skip');
  assert.equal(absentVoter.state.value.history[0].skipCalledRaces, true, 'an absent non-submitter does not cancel skip-called-races mode');

  const lobby = await fixture({ start: false });
  const { collectiveReports: _flag, ...patchWithoutFlag } = lobby.state.value.options;
  await lobby.send(lobby.a, { type: 'options', options: { ...patchWithoutFlag, seed: 'CHANGED' } });
  assert.equal(lobby.state.value.options.collectiveReports, true, 'old-style lobby option patches preserve the room report mode');
  await lobby.send(lobby.a, { type: 'options', options: { ...patchWithoutFlag, collectiveReports: false } });
  assert.match(lobby.a.last('error').message, /report mode cannot change/i);
  await lobby.send(lobby.a, { type: 'options', options: { ...patchWithoutFlag, collectiveReports: 'yes' } });
  assert.match(lobby.a.last('error').message, /invalid room options/i);
  const oldLobby = await fixture({ start: false, legacy: true });
  assert.equal(oldLobby.a.last('lobby').options.difficulty, 'normal', 'stored rooms without difficulty load as normal');
  await oldLobby.send(oldLobby.a, { type: 'options', options: { ...patchWithoutFlag, seed: 'OLDROOM' } });
  assert.equal(oldLobby.state.value.options.collectiveReports, false, 'lobby changes cannot opt old players into an unsupported barrier');

  // Both participants must acknowledge; the next timer starts only after release.
  const f = await fixture();
  assert.equal(f.state.value.deadline, now + 30_000);
  await f.send(f.a, { type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand: 0 }] });
  assert.equal(f.b.messages.some(message => JSON.stringify(message).includes('PRES-OH')), false, 'a submitted call stays private until resolution');
  await f.send(f.b, { type: 'submit', turn: 1, calls: [] });
  assert.equal(f.state.value.turn, 2);
  assert.deepEqual(f.state.value.report, { turn: 1, ready: [] });
  assert.equal(f.state.value.deadline, null);
  assert.equal(f.a.last('progress').report.turn, 1);
  const resolutionCount = f.a.messages.filter(message => message.type === 'resolved').length;
  now += 120_000;
  await f.room.alarm();
  assert.equal(f.state.value.turn, 2, 'even an expired former turn timer cannot advance through a report');
  assert.equal(f.a.messages.filter(message => message.type === 'resolved').length, resolutionCount);
  await f.send(f.a, { type: 'submit', turn: 2, calls: [] });
  assert.match(f.a.last('error').message, /shared call report/i);
  assert.deepEqual(f.state.value.submissions, {});
  await f.send(f.a, { type: 'report-ready', turn: 0 });
  assert.match(f.a.last('error').message, /wrong turn/i);
  await f.send(f.a, { type: 'report-ready', turn: 1 });
  await f.send(f.a, { type: 'report-ready', turn: 1 });
  assert.deepEqual(f.state.value.report.ready, [f.a.attachment.playerId], 'duplicate ready is idempotent');
  assert.equal(f.state.value.deadline, null);
  now += 10_000;
  await f.send(f.b, { type: 'report-ready', turn: 1 });
  assert.equal(f.state.value.report, null);
  assert.equal(f.state.value.deadline, now + 30_000, 'the full turn timer begins after the last acknowledgment');
  const releaseDeadline = f.state.value.deadline;
  await f.send(f.b, { type: 'report-ready', turn: 1 });
  assert.equal(f.state.value.deadline, releaseDeadline, 'an ack retry after release cannot restart the timer');
  await f.send(f.a, { type: 'submit', turn: 2, calls: [] });
  await f.send(f.b, { type: 'submit', turn: 2, calls: [] });
  assert.equal(f.state.value.turn, 3);
  assert.equal(f.state.value.report, null, 'empty call turns do not create a report barrier');
  await resolveWithCall(f);
  await f.send(f.a, { type: 'report-ready', turn: 1 });
  assert.match(f.a.last('error').message, /wrong turn/i);
  assert.deepEqual(f.state.value.report.ready, [], 'a stale ack cannot release a later report');

  // A new Durable Object instance, a page refresh and a lost host all retain the active report.
  const reconnect = await fixture();
  await resolveWithCall(reconnect);
  await reconnect.send(reconnect.a, { type: 'report-ready', turn: 1 });
  const bId = reconnect.b.attachment.playerId;
  const bToken = reconnect.b.last('welcome').resumeToken;
  reconnect.b.close(); await reconnect.room.webSocketClose(reconnect.b);
  assert.equal(reconnect.state.value.graceUntil, now + 90_000);
  const restarted = new Room(reconnect.state, {});
  now += 20_000;
  const b2 = new Socket(reconnect.state); reconnect.state.sockets.push(b2);
  await restarted.webSocketMessage(b2, JSON.stringify({ type: 'join', name: 'B', playerId: bId, resumeToken: bToken, protocolVersion: 5 }));
  assert.equal(b2.last('history').turns.length, 1);
  assert.deepEqual(b2.last('progress').report, { turn: 1, ready: [reconnect.a.attachment.playerId] });
  assert.equal(reconnect.state.value.graceUntil, null, 'a connected participant must finish rather than being skipped at a stale grace deadline');
  now += 100_000; await restarted.alarm();
  assert.equal(reconnect.state.value.report.turn, 1);
  await restarted.webSocketMessage(b2, JSON.stringify({ type: 'report-ready', turn: 1 }));
  assert.equal(reconnect.state.value.report, null);

  const gone = await fixture();
  await resolveWithCall(gone);
  gone.a.close(); await gone.room.webSocketClose(gone.a); // the host disappears without acknowledging
  await gone.send(gone.b, { type: 'report-ready', turn: 1 });
  const grace = gone.state.value.graceUntil;
  assert.equal(grace, now + 90_000);
  now = grace - 1; await gone.room.alarm();
  assert.ok(gone.state.value.report);
  now = grace; await gone.room.alarm();
  assert.equal(gone.state.value.report, null, 'a lost host cannot hold the report forever');
  assert.equal(gone.state.value.deadline, now + 30_000);

  const offline = await fixture();
  await resolveWithCall(offline);
  offline.a.close(); await offline.room.webSocketClose(offline.a);
  offline.b.close(); await offline.room.webSocketClose(offline.b);
  now += 100_000; await offline.room.alarm();
  assert.ok(offline.state.value.report, 'a completely offline room preserves its report instead of running ahead');
  assert.equal(offline.state.value.deadline, null);

  // Rooms created without the flag keep the old immediate-next-turn semantics.
  const legacy = await fixture({ reports: false, legacy: true });
  await resolveWithCall(legacy);
  assert.equal(legacy.state.value.report, null);
  assert.equal(legacy.state.value.deadline, now + 30_000);
  await legacy.send(legacy.a, { type: 'report-ready', turn: 1 });
  assert.match(legacy.a.last('error').message, /no shared report/i);

  // Status declarations are available only in version-gated rooms and use the
  // same private submission / shared-report barrier as ordinary winner calls.
  const statusRoom = await fixture({ tooCloseProjections: true });
  const oldStatusClient = await statusRoom.join('Old client', undefined, 9);
  assert.equal(oldStatusClient.last('error').fatal, true, 'older clients cannot join rooms with status projection tokens');
  for (const cand of [-2, -1.5, 10]) {
    await statusRoom.send(statusRoom.a, { type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand }] });
    assert.match(statusRoom.a.last('error').message, /invalid calls/i);
    assert.deepEqual(statusRoom.state.value.submissions, {}, 'invalid status values never lock in');
  }
  await statusRoom.send(statusRoom.a, { type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand: -1 }] });
  assert.equal(statusRoom.b.last('resolved'), undefined, 'status choices remain hidden until every network locks in');
  await statusRoom.send(statusRoom.b, { type: 'submit', turn: 1, calls: [] });
  assert.equal(statusRoom.state.value.history[0].submissions[statusRoom.a.attachment.playerId][0].cand, -1);
  assert.equal(statusRoom.state.value.report.turn, 1, 'status-only turns enter the shared report barrier');
  const statusPlayer = statusRoom.a.attachment.playerId;
  statusRoom.a.close();
  const statusRejoin = await statusRoom.join('A', statusPlayer, 10);
  assert.equal(statusRejoin.last('history').turns[0].submissions[statusPlayer][0].cand, -1, 'status decisions survive reconnect');
  assert.equal(statusRejoin.last('progress').report.turn, 1);
  const oldStatusRoom = await fixture();
  await oldStatusRoom.send(oldStatusRoom.a, { type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand: -1 }] });
  assert.match(oldStatusRoom.a.last('error').message, /invalid calls/i, 'legacy rooms cannot receive unsupported status decisions');
  const primaryStatusRoom = await fixture({ primary, tooCloseProjections: true });
  await primaryStatusRoom.send(primaryStatusRoom.a, { type: 'submit', turn: 1, calls: [{ contestId: 'PRIMARY-IA', cand: -1 }] });
  assert.match(primaryStatusRoom.a.last('error').message, /invalid calls/i, 'general-election status decisions cannot enter primary state calls');

  console.log('Room report barrier passed: paused deadlines, all-player readiness, empty turns, stale messages, durable restart, reconnect, host absence, offline rooms, and legacy compatibility.');
} finally {
  Date.now = originalNow;
}
