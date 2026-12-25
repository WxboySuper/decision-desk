import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
const cycleGameModule = await import('../src/sim/cycle-game.ts');
const generateModule = await import('../src/sim/generate.ts');
const scenarioModule = await import('../src/shared/broadcast-scenario.ts');
const primarySchedule = await import('../src/shared/primary-schedule.ts');
const buildLog = [];
const scenarioProxy = {
  ...scenarioModule,
  broadcastScenario: (...args) => {
    buildLog.push(args[1] ?? 'night');
    return scenarioModule.broadcastScenario(...args);
  },
};
const broadcastRoom = load('../src/worker/broadcast-room.ts', { '../shared/broadcast': contract, '../shared/broadcast-clock': clockModule, '../sim/engine': engineModule });
const validation = load('../src/worker/broadcast-validation.ts', { '../shared/broadcast': contract });
const { Room } = load('../src/worker/room.ts', {
  'cloudflare:workers': { DurableObject: class {} }, '../shared/protocol': protocol, '../shared/watch': {},
  '../shared/broadcast-clock': clockModule,
  './watch-clock': {}, './broadcast-room': broadcastRoom, './broadcast-validation': validation, '../shared/broadcast-scenario': scenarioProxy,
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
    oracle: (stage, stored = state.value) => room.broadcastOracleFor(stored, stage),
    restart: () => { room = new Room(state, {}); },
  };
}

const testFailures = [];
async function runTest(name, fn) {
  try { await fn(); console.log('ok - ' + name); }
  catch (error) { testFailures.push(name); console.error('not ok - ' + name + '\n  ' + (error?.stack ?? error)); }
}

function oracleExpectation(options, stage) {
  const sourceStage = stage === 'convention' || stage === 'recap' ? 'primaries' : stage;
  const scenario = scenarioModule.broadcastScenario(options, sourceStage);
  const primaries = sourceStage === 'primaries';
  const contests = primaries ? scenario.contests.filter(contest => contest.primary) : scenario.contests.filter(contest => !contest.primary);
  const closings = primaries
    ? scenarioModule.primaryNightClosings(scenario)
    : [...new Set(contests.map(contest => contest.closeT))].sort((a, b) => a - b);
  const votes = [...new Set(contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))))].sort((a, b) => a - b);
  return { closings, votes, endT: votes.at(-1) ?? null };
}

function assertOracle(actual, expected, label) {
  assert.deepEqual(actual.closings(), expected.closings, label + ': closings');
  assert.equal(actual.endT?.() ?? null, expected.endT, label + ': endT');
  const first = expected.votes[0] ?? 0;
  const last = expected.votes.at(-1) ?? 0;
  const middle = expected.votes[Math.floor(expected.votes.length / 2)] ?? 0;
  for (const after of [-1e9, first - 1, first, middle, last, last + 1]) {
    const wanted = expected.votes.find(vote => vote > after + 1e-9) ?? null;
    assert.equal(actual.nextVoteTime(after), wanted, `${label}: nextVoteTime(${after})`);
    assert.equal(actual.nextCallTime(after), null, `${label}: nextCallTime(${after})`);
  }
}

try {
  const f = fixture();
  const cycleOptions = {
    ...protocol.DEFAULT_ROOM_OPTIONS('CYCLEBCAST'),
    broadcast: {},
    cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    generationVersion: 5,
    modes: { pres: true, sen: true, hou: true },
  };
  const response = await f.create(cycleOptions);
  assert.equal(response.status, 201, 'a cycle crew room can be created');
  const credentials = await response.json();
  assert.deepEqual(f.state.value.options.cycle, { version: 1, parties: ['D', 'R'], newsLevel: 'normal' });
  assert.ok(f.state.value.options.broadcast, 'the room keeps its broadcast options');
  assert.equal(f.broadcast().program.stage, 'primaries', 'a cycle room starts in primaries');
  assert.equal(protocol.canJoinRoom(f.state.value.options, 18), false, "protocol 18 clients cannot join a broadcast room"); assert.equal(protocol.canJoinRoom(f.state.value.options, 20), true);
  assert.equal(protocol.canJoinRoom(f.state.value.options, 16), false);

  // Both stage scenarios are pure functions of the frozen options.
  const options = f.state.value.options;
  const primaries = scenarioModule.broadcastScenario(options, 'primaries');
  assert.deepEqual(scenarioModule.broadcastScenario(options, 'primaries'), primaries, 'primaries build twice the same');
  const night = scenarioModule.broadcastScenario(options, 'night');
  assert.deepEqual(scenarioModule.broadcastScenario(options, 'night'), night, 'night builds twice the same');
  assert.deepEqual(scenarioModule.broadcastScenario(options), night, 'night is the default stage');
  assert.ok(primaries.cycleSeason, 'primaries carry the cycle season');
  assert.ok(primaries.contests.length && primaries.contests.every(contest => contest.primary), 'primaries are primary contests');
  assert.ok(night.contests.length && night.contests.every(contest => !contest.primary), 'night is a general election');
  assert.ok(night.cycle?.nominees?.D && night.cycle?.nominees?.R, 'night carries both nominees');

  const primaryStops = primarySchedule.primaryNightStops(primaries.contests);
  const primaryRoomStops = scenarioModule.primaryNightClosings(primaries);
  const nightClosings = [...new Set(night.contests.map(contest => contest.closeT))].sort((a, b) => a - b);
  assert.ok(primaryStops.length > 0 && nightClosings.length > 0);
  const primaryCloses = primaries.contests.map(contest => contest.closeT);
  assert.deepEqual(primaryRoomStops, [...new Set([...primaryStops.map(stop => stop + engineModule.POLLS_COUNTDOWN_MINUTES), ...primaryCloses])].sort((a, b) => a - b),
    'the primary room oracle holds at night openings and at every primary poll close');
  const firstPrimaryStop = primaryStops[0];
  const firstNightStop = nightClosings[0] - engineModule.POLLS_COUNTDOWN_MINUTES;
  assert.notEqual(firstPrimaryStop, firstNightStop, 'the stages stop at different minutes');

  const director = await f.join('Director', credentials.directorCredential);
  const crew = await f.join('Crew', credentials.crewInvite);
  const viewer = await f.join('', credentials.viewerInvite, 'viewer');
  assert.equal(director.last('broadcast-snapshot').program.stage, 'primaries');
  assert.equal(viewer.last('broadcast-snapshot').program.stage, 'primaries');

  await f.op(crew, { kind: 'next-stage' });
  assert.equal(crew.last('broadcast-error').code, 'forbidden', 'only the director advances the stage');

  await f.op(director, { kind: 'go-live' });
  assert.ok(director.last('broadcast-ack'), director.last('broadcast-error')?.message);
  assert.equal(f.broadcast().program.stage, 'primaries');
  assert.ok(Math.abs(f.broadcast().program.clock.nextCapT - firstPrimaryStop) < 1e-9,
    `primaries cap is the first night stop (${f.broadcast().program.clock.nextCapT} vs ${firstPrimaryStop})`);
  assert.equal(f.broadcast().clock.speedIdx, engineModule.SPEEDS.indexOf(1), 'a primary room starts at the normal live speed');

  await f.op(director, { kind: 'next-stage' });
  assert.equal(director.last('broadcast-error').code, 'conflict', 'next-stage is rejected before the primaries end');
  assert.equal(f.broadcast().program.stage, 'primaries');

  await f.op(director, { kind: 'skip', until: 'votes', afterSpeedIdx: 3 });
  assert.ok(director.last('broadcast-ack'), director.last('broadcast-error')?.message);
  assert.equal(f.broadcast().clock.speedIdx, clockModule.PRIMARY_FAST_FORWARD_SPEED, 'primary room skips use the faster primary-only speed');

  const openingDue = now + (firstPrimaryStop - f.broadcast().clock.anchorT) / engineModule.speedValue(f.broadcast().clock.speedIdx) * 1000;
  now = openingDue;
  await f.alarm();
  assert.equal(f.broadcast().program.clock.playing, false, 'the room clock holds at the primary night opening');
  assert.equal(f.broadcast().clock.speedIdx, 3, 'the opening hold restores the Director-selected speed');
  await f.op(director, { kind: 'play', playing: true });
  const firstPollClose = Math.min(...primaries.contests.filter(contest => contest.primary && contest.closeT > firstPrimaryStop).map(contest => contest.closeT));
  const closeStop = firstPollClose - engineModule.POLLS_COUNTDOWN_MINUTES;
  const closeStopDue = now + (closeStop - f.broadcast().clock.anchorT) / engineModule.speedValue(f.broadcast().clock.speedIdx) * 1000;
  now = closeStopDue + 60_000;
  await f.alarm();
  assert.equal(f.broadcast().program.clock.playing, false, 'the room clock holds at the primary poll close countdown moment');
  assert.ok(Math.abs(f.broadcast().clock.anchorT - closeStop) < 1e-9, `the room sits at closeT - 5 (${f.broadcast().clock.anchorT} vs ${closeStop})`);
  assert.deepEqual(f.broadcast().clock.holds.map(hold => hold.closeT), [firstPollClose], 'one hold for that closing');

  // The countdown runs in the room, the clock lands on the close, then the night resumes after the card.
  await f.op(director, { kind: 'take', graphics: { overlays: [{ spec: { kind: 'closing', closeT: firstPollClose, mode: 'live' }, transition: 'wipe' }] } });
  assert.ok(f.broadcast().clock.countdown, director.last('broadcast-error')?.message);
  now += clockModule.POLL_COUNTDOWN_MS;
  await f.alarm();
  assert.ok(Math.abs(f.broadcast().clock.anchorT - firstPollClose) < 1e-9, 'the countdown ends on the closing minute');
  assert.ok(f.broadcast().clock.releasedClosings.includes(firstPollClose));
  now += clockModule.CLOSING_CARD_MS;
  await f.alarm();
  assert.equal(f.broadcast().program.clock.playing, true, 'the night resumes after the closing card');
  now += 60_000;
  const roomClockState = f.broadcast().clock;
  const roomTarget = Math.min(roomClockState.anchorT + (now - roomClockState.anchorMs) / 1000 * engineModule.speedValue(roomClockState.speedIdx), f.broadcast().program.clock.nextCapT ?? Infinity);
  assert.ok(roomTarget > firstPollClose, 'room time moves past the primary poll close');

  // Follow the exact client catch-up pattern used in link mode. Observer events must be drained between
  // bounded runTo calls or the engine intentionally pauses at each countdown/closing event boundary.
  const local = cycleGameModule.CycleGame.start(scenarioModule.cycleBroadcastSetup(options)).primary;
  const target = roomTarget;
  for (let frame = 0; frame < 40 && local.t < target - 1e-9 && !local.isFinished(); frame++) {
    for (let i = 0; i < 40 && local.t < target - 1e-9 && !local.isFinished(); i++) {
      const before = local.t;
      local.runTo(Math.min(target, local.t + 3));
      local.observerEvents();
      if (local.t <= before) break;
    }
  }
  assert.ok(local.t > firstPollClose, `the local primary game catches up beyond the room clock’s released poll close (${local.t} vs ${target}, finished=${local.isFinished()})`);
  assert.ok(local.contests.some(contest => contest.primary && contest.closeT === firstPollClose && contest.total > 0),
    'the local primary game processes vote batches after the crossed poll close');

  // Put the room clock at the last primary vote batch, paused and still live, with stale stage state to clear.
  const lastBatch = Math.max(...primaries.contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))));
  const stored = f.state.value.broadcast;
  stored.clock = {
    ...stored.clock, anchorT: lastBatch, anchorMs: now, playing: false, live: true,
    releasedClosings: [123], holds: [{ id: 'closing:123', reason: 'closing', closeT: 123 }], resumeIntent: true,
    skip: { until: 'votes', afterSpeedIdx: 3, capT: lastBatch }, countdown: { closeT: lastBatch, zeroMs: now + 60_000, heldAtMs: null },
  };
  stored.program.clock = { ...stored.program.clock, anchorT: lastBatch, anchorMs: now, playing: false };
  stored.cardReleaseAt = now + 60_000;
  stored.seenHolds = ['call:old'];

  await f.op(crew, { kind: 'next-stage' });
  assert.equal(crew.last('broadcast-error').code, 'forbidden', 'crew still cannot advance the stage at the end');

  await f.op(director, { kind: 'next-stage' });
  const delta = director.last('broadcast-delta');
  assert.equal(director.last('broadcast-ack')?.revision, delta?.revision, director.last('broadcast-error')?.message);
  assert.equal(delta.acceptedOp.op.kind, 'next-stage');
  assert.ok(Math.abs(delta.acceptedOp.t - lastBatch) < 1e-9, 'the op is stamped at the primaries minute it was accepted');
  assert.equal(delta.program.stage, 'convention');
  assert.deepEqual(delta.program.interlude, { index: 0, startMs: now, durationMs: contract.CONVENTION_STAGE_MS });
  assert.equal(f.broadcast().program.clock.playing, false, 'the primaries clock stays paused in convention');
  assert.equal(f.broadcast().program.stage, 'convention');
  const clock = f.broadcast().clock;
  assert.deepEqual(clock.holds, [{ id: 'closing:123', reason: 'closing', closeT: 123 }], 'interlude keeps the clock frozen at the primary ending');
  assert.equal(clock.anchorT, lastBatch);
  assert.equal(f.state.alarmAt, now + contract.CONVENTION_STAGE_MS, 'the wall clock schedules the next convention');
  await f.op(director, { kind: 'take', picture: { kind: 'auto' } });
  assert.equal(director.last('broadcast-error').code, 'conflict', 'program ops are rejected during convention');

  now += contract.CONVENTION_STAGE_MS;
  await f.alarm();
  assert.equal(f.broadcast().program.stage, 'convention');
  assert.equal(f.broadcast().program.interlude.index, 1, 'the alarm advances to the next party convention');
  assert.equal(f.broadcast().program.interlude.startMs, now);
  now += contract.CONVENTION_STAGE_MS;
  await f.alarm();
  assert.equal(f.broadcast().program.stage, 'recap', 'the final convention advances to recap');
  assert.deepEqual(f.broadcast().program.interlude, { index: 0, startMs: now, durationMs: contract.RECAP_STAGE_MS });
  const automatic = f.state.extra.get('bcast-log:0');
  assert.deepEqual(automatic.filter(entry => entry.memberId === 'system').map(entry => entry.op.kind), ['next-stage', 'next-stage']);
  assert.ok(viewer.messages.some(message => message.type === 'broadcast-delta' && message.program?.stage === 'recap'), 'viewers see automatic stage changes');
  const lateRecap = await f.join('', credentials.viewerInvite, 'viewer');
  assert.equal(lateRecap.last('broadcast-snapshot').program.stage, 'recap');
  assert.deepEqual(lateRecap.last('broadcast-snapshot').program.interlude, f.broadcast().program.interlude, 'late joiners get the current wall clock interlude');
  now += contract.RECAP_STAGE_MS;
  await f.alarm();
  assert.equal(f.broadcast().program.stage, 'recap', 'recap waits after its timer ends');
  await f.op(director, { kind: 'take', picture: { kind: 'auto' } });
  assert.equal(director.last('broadcast-error').code, 'conflict', 'program ops are rejected during recap');
  await f.op(director, { kind: 'next-stage' });
  const nightDelta = director.last('broadcast-delta');
  assert.equal(nightDelta.program.stage, 'night');
  assert.equal(nightDelta.program.interlude, null);
  assert.equal(nightDelta.program.live, true);
  assert.equal(nightDelta.program.clock.playing, false);
  assert.equal(nightDelta.program.clock.anchorT, -5, 'night re-anchors at the preroll');
  assert.deepEqual(f.broadcast().clock.releasedClosings, []);
  assert.deepEqual(f.broadcast().clock.holds, []);
  assert.equal(f.broadcast().clock.skip, null);
  assert.equal(f.broadcast().clock.countdown, null);
  assert.equal(f.broadcast().clock.resumeIntent, false);
  assert.equal(f.broadcast().clock.live, true);
  assert.equal(f.broadcast().cardReleaseAt, null);
  assert.ok(Math.abs(f.broadcast().program.clock.nextCapT - firstNightStop) < 1e-9);

  f.restart();
  const late = await f.join('', credentials.viewerInvite, 'viewer');
  assert.equal(late.last('broadcast-snapshot').program.stage, 'night', 'a late joiner lands on election night');
  const replay = late.messages.filter(message => message.type === 'broadcast-log').flatMap(message => message.ops);
  const stageOp = replay.find(entry => entry.op.kind === 'next-stage');
  assert.ok(stageOp, 'the op log carries next-stage for a late joiner');
  assert.ok(Math.abs(stageOp.t - lastBatch) < 1e-9);
  assert.equal(replay.at(-1).op.kind, 'next-stage');

  // A room without a cycle is unchanged: always night, and next-stage is never valid.
  const plain = fixture();
  const plainResponse = await plain.create({ broadcast: {}, modes: { pres: false, sen: true, hou: false } });
  assert.equal(plainResponse.status, 201);
  assert.equal(plain.broadcast().program.stage, 'night', 'a plain crew room starts on night');
  const plainCredentials = await plainResponse.json();
  const plainDirector = await plain.join('Director', plainCredentials.directorCredential);
  const plainCrew = await plain.join('Crew', plainCredentials.crewInvite);
  assert.equal(plainDirector.last('broadcast-snapshot').program.stage, 'night');
  await plain.op(plainDirector, { kind: 'go-live' });
  await plain.op(plainCrew, { kind: 'next-stage' });
  assert.equal(plainCrew.last('broadcast-error').code, 'forbidden');
  await plain.op(plainDirector, { kind: 'next-stage' });
  assert.equal(plainDirector.last('broadcast-error').code, 'conflict');
  assert.equal(plain.broadcast().program.stage, 'night');
  assert.throws(() => scenarioModule.broadcastScenario(plain.state.value.options, 'primaries'), /Not a cycle broadcast room/);

  const skip = fixture();
  const skipResponse = await skip.create(cycleOptions);
  const skipCredentials = await skipResponse.json();
  const skipDirector = await skip.join('Director', skipCredentials.directorCredential);
  skip.state.value.broadcast.program.stage = 'convention';
  skip.state.value.broadcast.program.interlude = { index: 0, startMs: now, durationMs: contract.CONVENTION_STAGE_MS };
  await skip.op(skipDirector, { kind: 'next-stage' });
  assert.equal(skip.broadcast().program.stage, 'convention');
  assert.equal(skip.broadcast().program.interlude.index, 1, 'the director can skip to the next convention');
  await skip.op(skipDirector, { kind: 'next-stage' });
  assert.equal(skip.broadcast().program.stage, 'recap', 'the director can skip the final convention into recap');

  // Dead-time jumps stay fast, but skips that cross events use the bounded browser-sustained speed.
  const dead = fixture();
  const deadResponse = await dead.create(cycleOptions);
  const deadCredentials = await deadResponse.json();
  const deadDirector = await dead.join('Director', deadCredentials.directorCredential);
  await dead.op(deadDirector, { kind: 'go-live' });
  await dead.op(deadDirector, { kind: 'skip', until: 'closing', afterSpeedIdx: 3, capT: firstPrimaryStop });
  assert.equal(dead.broadcast().clock.speedIdx, clockModule.PRIMARY_DEAD_TIME_SPEED, 'a jump over empty days uses the quiet dead-time speed');
  await dead.op(deadDirector, { kind: 'speed', speedIdx: 3 });
  await dead.op(deadDirector, { kind: 'skip', until: 'votes', afterSpeedIdx: 3 });
  assert.equal(dead.broadcast().clock.speedIdx, clockModule.PRIMARY_FAST_FORWARD_SPEED, 'a primary skip that crosses events uses the bounded speed');

  await runTest('build counts: create, joins, alarms and convention flips reuse cached oracles', async () => {
    const savedNow = now;
    try {
      buildLog.length = 0;
      const lazy = fixture();
      const response = await lazy.create(cycleOptions);
      assert.equal(response.status, 201);
      assert.deepEqual(buildLog, [], 'create builds no scenario before the show is live');
      const credentials = await response.json();
      const director = await lazy.join('Director', credentials.directorCredential);
      const crew = await lazy.join('Crew', credentials.crewInvite);
      const viewer = await lazy.join('', credentials.viewerInvite, 'viewer');
      assert.ok(viewer.last('broadcast-snapshot'));
      assert.deepEqual(buildLog, [], 'joins build no scenario');
      await lazy.op(crew, { kind: 'next-stage' });
      assert.equal(crew.last('broadcast-error').code, 'forbidden');
      assert.deepEqual(buildLog, [], 'a rejected op builds no scenario');

      await lazy.op(director, { kind: 'go-live' });
      assert.ok(director.last('broadcast-ack'), director.last('broadcast-error')?.message);
      assert.deepEqual(buildLog, ['primaries'], 'going live builds the primaries oracle once');
      buildLog.length = 0;
      for (let i = 0; i < 15; i++) await lazy.alarm();
      assert.deepEqual(buildLog, [], '15 alarm wakes while primaries are cached build nothing');

      const primariesOracle = lazy.oracle('primaries');
      const endT = primariesOracle.endT();
      assert.ok(endT !== null);
      const stored = lazy.state.value.broadcast;
      stored.clock = { ...stored.clock, anchorT: endT, anchorMs: now, playing: false, live: true };
      stored.program.clock = { ...stored.program.clock, anchorT: endT, anchorMs: now, playing: false };
      buildLog.length = 0;
      await lazy.op(director, { kind: 'next-stage' });
      assert.equal(lazy.broadcast().program.stage, 'convention');
      assert.deepEqual(buildLog, [], 'primaries to convention reuses the primaries oracle');
      now += contract.CONVENTION_STAGE_MS;
      await lazy.alarm();
      assert.equal(lazy.broadcast().program.interlude.index, 1);
      now += contract.CONVENTION_STAGE_MS;
      await lazy.alarm();
      assert.equal(lazy.broadcast().program.stage, 'recap');
      const recapJoiner = await lazy.join('', credentials.viewerInvite, 'viewer');
      assert.equal(recapJoiner.last('broadcast-snapshot').program.stage, 'recap');
      assert.deepEqual(buildLog, [], 'alarm convention flips, recap and a late join build nothing');
      now += contract.RECAP_STAGE_MS;
      await lazy.alarm();
      assert.equal(lazy.broadcast().program.stage, 'recap');
      buildLog.length = 0;
      await lazy.op(director, { kind: 'next-stage' });
      assert.equal(lazy.broadcast().program.stage, 'night');
      assert.deepEqual(buildLog, ['night'], 'recap to night builds the night oracle once');
      buildLog.length = 0;
      await lazy.join('', credentials.viewerInvite, 'viewer');
      await lazy.alarm();
      assert.deepEqual(buildLog, [], 'late joins and alarms after the night oracle is cached build nothing');
    } finally {
      now = savedNow;
    }
  });

  await runTest('oracle values equal eager scenarios across seeds, stages and options', async () => {
    const cycleBase = {
      broadcast: { version: 1, deskMode: 'ai', observer: {} },
      cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
      generationVersion: 5,
      modes: { pres: true, sen: true, hou: true },
    };
    const configs = [
      { options: { ...protocol.DEFAULT_ROOM_OPTIONS('ORACLEA'), ...cycleBase }, stages: ['primaries', 'convention', 'recap', 'night'] },
      {
        options: {
          ...protocol.DEFAULT_ROOM_OPTIONS('ORACLEB'), ...cycleBase,
          cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'rich' },
          modes: { pres: true, sen: false, hou: true }, difficulty: 'calm', houseGeographyVersion: 1,
          broadcast: { version: 1, deskMode: 'ai', observer: { reckless: true } },
        },
        stages: ['primaries', 'convention', 'recap', 'night'],
      },
      {
        options: {
          ...protocol.DEFAULT_ROOM_OPTIONS('ORACLEC'),
          broadcast: { version: 1, deskMode: 'ai', observer: {} },
          modes: { pres: false, sen: true, hou: true, gov: false },
        },
        stages: ['night'],
      },
    ];
    for (const { options, stages } of configs) {
      const room = new Room({}, {});
      for (const stage of stages) {
        const expected = oracleExpectation(options, stage);
        assertOracle(room.broadcastOracleFor({ options }, stage), expected, `${options.seed}/${stage}`);
      }
    }
  });

  await runTest('night scenario reuses the cached primaries season', async () => {
    const calls = { start: 0, general: 0 };
    const cycleGameSpy = {
      CycleGame: { start: setup => { calls.start++; return cycleGameModule.CycleGame.start(setup); } },
      cycleGeneralScenario: (setup, season) => { calls.general++; return cycleGameModule.cycleGeneralScenario(setup, season); },
    };
    const scenarioSpyModule = load('../src/shared/broadcast-scenario.ts', {
      '../sim/cycle-game': cycleGameSpy,
      '../sim/engine': engineModule,
      '../sim/generate': generateModule,
      './primary-schedule': primarySchedule,
    });
    const options = {
      ...protocol.DEFAULT_ROOM_OPTIONS('SEASONREUSE'),
      broadcast: { version: 1, deskMode: 'ai', observer: {} },
      cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
      generationVersion: 5,
      modes: { pres: true, sen: true, hou: true },
    };
    const cache = {};
    const primaries = scenarioSpyModule.broadcastScenario(options, 'primaries', cache);
    assert.equal(calls.start, 1, 'primaries starts the cycle once');
    assert.equal(calls.general, 0);
    const convention = scenarioSpyModule.broadcastScenario(options, 'convention', cache);
    assert.equal(calls.start, 1, 'convention reuses the cached primaries season');
    assert.equal(calls.general, 0);
    assert.equal(convention, primaries, 'convention returns the cached primaries season');
    const night = scenarioSpyModule.broadcastScenario(options, 'night', cache);
    assert.equal(calls.start, 1, 'night reuses the cached primaries season instead of starting the cycle again');
    assert.equal(calls.general, 1, 'night builds only the general scenario');
    assert.deepEqual(night, scenarioModule.broadcastScenario(options, 'night'), 'the reused season produces the same night scenario');
    const other = { ...options, seed: 'SEASONOTHER' };
    scenarioSpyModule.broadcastScenario(other, 'primaries', cache);
    assert.equal(calls.start, 2, 'a different setup does not reuse the cached season');
    scenarioSpyModule.broadcastScenario(other, 'night', cache);
    assert.equal(calls.start, 2, 'the new primaries season is reused for its night');
    assert.equal(calls.general, 2);
  });

  console.log('Broadcast cycle rooms passed: cycle creation, the primaries stage, next-stage authorization and timing, clock re-anchor, the night cap, late-joiner replay, plain rooms unchanged, and deterministic stage scenarios.');
  if (testFailures.length) throw new Error('Failed broadcast oracle tests: ' + testFailures.join(', '));
} finally {
  Date.now = originalNow;
}
