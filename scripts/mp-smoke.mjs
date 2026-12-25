import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';

const base = (process.env.MP_BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const timeoutMs = 10000;
// A current client. Read from the source so a protocol bump cannot leave this check behind.
const current = Number(/MP_PROTOCOL_VERSION = (\d+)/.exec(readFileSync(new URL('../src/shared/protocol.ts', import.meta.url), 'utf8'))[1]);

class Client {
  constructor(code) {
    this.code = code;
    this.socket = new WebSocket(`${base.replace(/^http/, 'ws')}/api/rooms/${code}/ws`);
    this.messages = [];
    this.events = [];
    this.waiters = [];
    this.closedError = null;
    this.socket.on('close', (code, reason) => {
      this.closedError = new Error(`Room ${this.code} socket closed (${code}${reason.length ? `: ${reason}` : ''})`);
      for (const waiter of this.waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(this.closedError);
      }
    });
    this.socket.on('message', data => {
      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      this.events.push(message);
      this.messages.push(message);
      this.flush();
    });
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.socket.once('open', resolve);
      this.socket.once('error', reject);
      setTimeout(() => reject(new Error('WebSocket open timed out')), timeoutMs).unref();
    });
  }

  send(message) {
    this.socket.send(JSON.stringify(message));
  }

  next(type, timeout = timeoutMs) {
    const existing = this.messages.findIndex(message => message.type === type);
    if (existing >= 0) return Promise.resolve(this.messages.splice(existing, 1)[0]);
    if (this.closedError) return Promise.reject(this.closedError);
    return new Promise((resolve, reject) => {
      const waiter = { type, resolve, reject };
      this.waiters.push(waiter);
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new Error(`Timed out waiting for ${type}`));
      }, timeout).unref();
    });
  }

  flush() {
    for (const waiter of [...this.waiters]) {
      const index = this.messages.findIndex(message => message.type === waiter.type);
      if (index < 0) continue;
      this.waiters.splice(this.waiters.indexOf(waiter), 1);
      clearTimeout(waiter.timer);
      waiter.resolve(this.messages.splice(index, 1)[0]);
    }
  }

  close() {
    this.socket.close();
  }
}

async function createRoom(options) {
  const response = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ options }),
  });
  assert.equal(response.status, 201, `create room returned ${response.status}`);
  return (await response.json()).code;
}

async function join(code, name, playerId, protocolVersion = current, resumeToken) {
  const client = new Client(code);
  await client.open();
  client.send({ type: 'join', protocolVersion, name, ...(playerId ? { playerId } : {}), ...(resumeToken ? { resumeToken } : {}) });
  const welcome = await client.next('welcome');
  return { client, playerId: welcome.you, resumeToken: welcome.resumeToken };
}

async function capacityCheck() {
  const code = await createRoom();
  const players = [];
  try {
    for (let index = 1; index <= 4; index += 1) {
      const joined = await join(code, `Capacity ${index}`);
      players.push(joined.client);
    }
    const fifth = new Client(code);
    await fifth.open();
    fifth.send({ type: 'join', protocolVersion: current, name: 'Capacity 5' });
    const error = await fifth.next('error');
    assert.match(error.message, /full/i);
    fifth.close();
  } finally {
    players.forEach(player => player.close());
  }
}

async function progressFor(client, predicate) {
  let progress;
  do { progress = await client.next('progress'); } while (!predicate(progress));
  return progress;
}

async function reportReconnectCheck() {
  const code = await createRoom({ seed: 'REPORT', turnSeconds: 30 });
  const a = await join(code, 'Report A'), b = await join(code, 'Report B');
  let rejoined;
  try {
    a.client.send({ type: 'start' });
    const starts = await Promise.all([a.client, b.client].map(client => client.next('started')));
    assert.equal(starts[0].options.generationVersion, 6, 'partial room options keep the default v6 generation');
    assert.deepEqual(starts[0].options, starts[1].options);
    a.client.send({ type: 'submit', turn: 1, calls: [{ contestId: 'PRES-OH', cand: 0 }, { contestId: 'SEN-OH', cand: -1 }] });
    b.client.send({ type: 'submit', turn: 1, calls: [] });
    await Promise.all([a.client, b.client].map(client => client.next('resolved')));
    const held = await progressFor(a.client, progress => progress.report?.turn === 1);
    assert.equal(held.deadline, null);
    a.client.send({ type: 'report-ready', turn: 1 });
    await progressFor(a.client, progress => progress.report?.ready.includes(a.playerId));
    b.client.close();
    rejoined = await join(code, 'Report B rejoined', b.playerId, current, b.resumeToken);
    await rejoined.client.next('started');
    const replayed = (await rejoined.client.next('history')).turns;
    assert.equal(replayed.length, 1);
    assert.equal(replayed[0].submissions[a.playerId][1].cand, -1, 'status projections survive the shared report reconnect');
    const resumed = await rejoined.client.next('progress');
    assert.deepEqual(resumed.report, { turn: 1, ready: [a.playerId] });
    assert.equal(resumed.deadline, null);
    rejoined.client.send({ type: 'report-ready', turn: 1 });
    const opened = await progressFor(a.client, progress => progress.turn === 2 && progress.report === null);
    assert.ok(opened.deadline > Date.now() + 28_000, 'report release starts a fresh 30-second turn timer');
  } finally { a.client.close(); b.client.close(); rejoined?.client.close(); }
}

async function protocolCompatibilityCheck() {
  const code = await createRoom();
  for (const protocolVersion of [2, 3, 4, 9, 10, 11, 12, 13, 14]) {
    const oldClient = new Client(code);
    await oldClient.open();
    try {
      oldClient.send({ type: 'join', protocolVersion, name: `Old client ${protocolVersion}` });
      const error = await oldClient.next('error');
      assert.equal(error.fatal, true);
      assert.match(error.message, /refresh/i);
    } finally { oldClient.close(); }
  }
  const legacyCode = await createRoom({ generationVersion: 2, houseGeographyVersion: 1, collectiveReports: false, tooCloseProjections: false, seed: 'LEGACY' });
  const legacy = await join(legacyCode, 'Legacy client', undefined, 2);
  legacy.client.close();
  const legacyV4Code = await createRoom({ generationVersion: 4, houseGeographyVersion: 1, seed: 'LEGACYV4' });
  const protocol13 = await join(legacyV4Code, 'Protocol 13 normal v4 client', undefined, 13);
  assert.equal((await protocol13.client.next('lobby')).options.generationVersion, 4, 'protocol 13 remains compatible with normal v4 general rooms');
  protocol13.client.close();
  const difficultCode = await createRoom({ generationVersion: 4, houseGeographyVersion: 1, difficulty: 'wild', seed: 'DIFFICULT' });
  // An older client is refused before it ever gets a welcome, so use a raw client rather than join().
  const oldDifficultyClient = new Client(difficultCode);
  await oldDifficultyClient.open();
  try {
    oldDifficultyClient.send({ type: 'join', protocolVersion: 13, name: 'Protocol 13 difficulty client' });
    const difficultyError = await oldDifficultyClient.next('error');
    assert.equal(difficultyError.fatal, true, 'older clients must refresh before joining a difficulty-enabled room');
    assert.match(difficultyError.message, /refresh the page to update/i);
  } finally { oldDifficultyClient.close(); }
}

async function timerCheck() {
  const code = await createRoom({ seed: 'TIMER30', turnSeconds: 30 });
  const first = await join(code, 'Timer A');
  const second = await join(code, 'Timer B');
  try {
    first.client.send({ type: 'start' });
    await first.client.next('started');
    first.client.send({ type: 'submit', turn: 1, calls: [{ contestId: 'timer-call', cand: 1 }] });
    await first.client.next('progress');
    const resolved = await first.client.next('resolved', 35000);
    assert.equal(resolved.turn, 1);
    assert.deepEqual(resolved.submissions[second.playerId], []);
    const held = await progressFor(first.client, progress => progress.report?.turn === 1);
    assert.equal(held.deadline, null, 'a timed resolution also enters the paused report phase');
  } finally {
    first.client.close();
    second.client.close();
  }
}

const code = await createRoom({ seed: 'SMOKE1', turnMinutes: 2, turnSeconds: 0 });
// Join sequentially: the first joiner becomes host, so concurrent joins would make the host (and these assertions) random.
const joined = [];
for (const name of ['Alice', 'Bob', 'Casey']) joined.push(await join(code, name));
const [alice, bob, casey] = joined.map(entry => entry.client);
const playerIds = joined.map(entry => entry.playerId);
try {
  let lobby = await alice.next('lobby');
  while (lobby.players.length < 3) lobby = await alice.next('lobby');
  assert.equal(lobby.players.length, 3);
  assert.equal(lobby.players[0].host, true);
  assert.equal(lobby.options.generationVersion, 6, 'new general-election rooms use generation 6');

  bob.send({ type: 'options', options: { seed: 'SMOKE2', modes: { pres: true, sen: false, hou: true }, assist: 'analyst', turnMinutes: 5, turnSeconds: 0 } });
  assert.match((await bob.next('error')).message, /host/i);
  alice.send({ type: 'options', options: { seed: 'SMOKE2', modes: { pres: true, sen: false, hou: true }, assist: 'analyst', turnMinutes: 5, turnSeconds: 0 } });
  const updatedLobby = await alice.next('lobby');
  assert.equal(updatedLobby.options.seed, 'SMOKE2');

  bob.send({ type: 'start' });
  assert.match((await bob.next('error')).message, /host/i);
  alice.send({ type: 'start' });
  for (const client of [alice, bob, casey]) await client.next('started');
  for (const client of [alice, bob, casey]) await client.next('progress');

  alice.send({ type: 'submit', turn: 1, calls: [{ contestId: 'race-1', cand: 2 }] });
  await Promise.all([alice, bob, casey].map(client => client.next('progress')));
  assert.equal([alice, bob, casey].some(client => client.events.some(message => message.type !== 'resolved' && JSON.stringify(message).includes('race-1'))), false);
  assert.equal([alice, bob, casey].every(client => client.events.filter(message => message.type === 'progress').every(message => !('calls' in message))), true);

  bob.send({ type: 'submit', turn: 1, calls: [{ contestId: 'race-2', cand: 7 }] });
  await Promise.all([alice, bob, casey].map(client => client.next('progress')));
  bob.send({ type: 'submit', turn: 1, calls: [] });
  assert.match((await bob.next('error')).message, /already locked/i);
  assert.equal([alice, bob, casey].some(client => client.messages.some(message => message.type === 'resolved')), false);

  casey.send({ type: 'submit', turn: 1, calls: [{ contestId: 'race-3', cand: 9 }] });
  const resolutions = await Promise.all([alice, bob, casey].map(client => client.next('resolved')));
  const resolution = resolutions[0];
  assert.equal(resolution.turn, 1);
  assert.deepEqual(resolution.submissions[playerIds[0]], [{ contestId: 'race-1', cand: 2 }]);
  assert.deepEqual(resolution.submissions[playerIds[1]], [{ contestId: 'race-2', cand: 7 }]);
  assert.deepEqual(resolution.submissions[playerIds[2]], [{ contestId: 'race-3', cand: 9 }]);
  assert.deepEqual(resolutions[1].submissions, resolution.submissions);
  assert.deepEqual(resolutions[2].submissions, resolution.submissions);

  const reports = await Promise.all([alice, bob, casey].map(client => progressFor(client, progress => progress.report?.turn === 1)));
  assert.ok(reports.every(progress => progress.deadline === null && progress.turn === 2));
  alice.send({ type: 'submit', turn: 2, calls: [] });
  assert.match((await alice.next('error')).message, /shared call report/i);
  alice.send({ type: 'report-ready', turn: 0 });
  assert.match((await alice.next('error')).message, /wrong turn/i);
  alice.send({ type: 'report-ready', turn: 1 });
  bob.send({ type: 'report-ready', turn: 1 });
  const stillHeld = await progressFor(alice, progress => progress.report?.ready.includes(playerIds[0]) && progress.report.ready.includes(playerIds[1]));
  assert.equal(stillHeld.deadline, null);
  casey.send({ type: 'report-ready', turn: 1 });
  await Promise.all([alice, bob, casey].map(client => progressFor(client, progress => progress.turn === 2 && progress.report === null)));

  alice.send({ type: 'submit', turn: 2, calls: [{ contestId: 'bad', cand: 10 }] });
  assert.match((await alice.next('error')).message, /invalid calls/i);
  alice.send({ type: 'submit', turn: 1, calls: [] });
  assert.match((await alice.next('error')).message, /wrong turn/i);

  bob.close();
  await new Promise(resolve => setTimeout(resolve, 100));
  const reconnect = await join(code, 'Ignored on reconnect', playerIds[1], current, joined[1].resumeToken);
  try {
    await reconnect.client.next('started');
    const history = await reconnect.client.next('history');
    assert.equal(history.currentTurn, 2);
    assert.equal(history.turns.length, 1);
    assert.deepEqual(history.turns[0].submissions, resolution.submissions);
    const progress = await reconnect.client.next('progress');
    assert.equal(progress.turn, 2);
  } finally {
    reconnect.client.close();
  }

  const status = await fetch(`${base}/api/rooms/${code}`);
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { exists: true, started: true, players: 3 });
  const missing = await fetch(`${base}/api/rooms/ZZZZZ`);
  assert.equal(missing.status, 404);
} finally {
  alice.close();
  bob.close();
  casey.close();
}

await capacityCheck();
await reportReconnectCheck();
await protocolCompatibilityCheck();
if (process.argv.includes('--timer')) await timerCheck();
console.log(`Multiplayer smoke checks passed for room ${code}${process.argv.includes('--timer') ? ' including the 30-second timer' : ''}.`);
