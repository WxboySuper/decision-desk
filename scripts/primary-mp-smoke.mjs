// Exercise the real HTTP/WebSocket boundary. Defaults to a local worker; set
// MP_BASE_URL explicitly to smoke-test another deployment.
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const base = (process.env.MP_BASE_URL ?? 'http://127.0.0.1:8790').replace(/\/$/, '');
const timeoutMs = 10000;
const clients = new Set();

class Client {
  messages = [];
  events = [];
  waiters = [];
  failure = null;
  constructor(code) {
    clients.add(this);
    this.socket = new WebSocket(`${base.replace(/^http/, 'ws')}/api/rooms/${code}/ws`);
    this.opened = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket open timed out')), timeoutMs);
      this.socket.once('open', () => { clearTimeout(timer); resolve(); });
      this.socket.once('error', error => { clearTimeout(timer); reject(error); });
    });
    this.socket.on('error', error => this.fail(error));
    this.socket.on('close', (code, reason) => this.fail(new Error(`Socket closed (${code}: ${reason})`)));
    this.socket.on('message', data => {
      const message = JSON.parse(data.toString());
      this.events.push(message);
      const index = this.waiters.findIndex(waiter => waiter.matches(message));
      if (index < 0) this.messages.push(message);
      else {
        const [waiter] = this.waiters.splice(index, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    });
  }
  fail(error) {
    this.failure = error;
    for (const waiter of this.waiters.splice(0)) { clearTimeout(waiter.timer); waiter.reject(error); }
  }
  send(message) { this.socket.send(JSON.stringify(message)); }
  next(type, predicate = () => true) {
    const matches = message => message.type === type && predicate(message);
    const index = this.messages.findIndex(matches);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const waiter = { matches, resolve, reject };
      waiter.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        reject(new Error(`Timed out waiting for ${type}`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }
  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) return;
    await new Promise(resolve => {
      const timer = setTimeout(() => { this.socket.terminate(); resolve(); }, 1000);
      this.socket.once('close', () => { clearTimeout(timer); resolve(); });
      this.socket.close();
    });
  }
}

async function create(options) {
  const response = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ options }), signal: AbortSignal.timeout(timeoutMs) });
  assert.equal(response.status, 201, `create returned ${response.status}: ${response.status === 201 ? '' : await response.text()}`);
  return (await response.json()).code;
}
async function join(code, name, protocolVersion = 13, playerId, resumeToken) {
  const client = new Client(code);
  await client.opened;
  client.send({ type: 'join', name, protocolVersion, ...(playerId ? { playerId } : {}), ...(resumeToken ? { resumeToken } : {}) });
  const welcome = await client.next('welcome');
  return { client, id: welcome.you, resumeToken: welcome.resumeToken };
}
async function report(client, turn) { return client.next('progress', message => message.report?.turn === turn); }
async function nextTurn(client, turn) { return client.next('progress', message => message.turn === turn && message.report === null); }

try {
  const primary = { version: 3, party: 'R', candidates: ['Riley Monroe', 'Alex Chen', 'Taylor Evans', 'Morgan Blake'] };
  const code = await create({ seed: 'PRIMARYSMOKE', primary, turnMinutes: 10, turnSeconds: 0 });
  for (const protocolVersion of [5, 6, 8, 11, 12]) {
    const old = new Client(code);
    await old.opened;
    old.send({ type: 'join', name: `Old primary client ${protocolVersion}`, protocolVersion });
    const rejected = await old.next('error');
    assert.equal(rejected.fatal, true);
    assert.match(rejected.message, /refresh/i);
    assert.equal(old.events.some(message => message.type === 'welcome'), false);
    await old.close();
  }

  const host = await join(code, 'Primary Host');
  const guest = await join(code, 'Primary Guest');
  const lobby = await host.client.next('lobby', message => message.players.length === 2);
  assert.equal(lobby.options.generationVersion, 4, 'new primary rooms default to generation 4');
  assert.deepEqual(lobby.options.primary, primary, 'shared roster is retained at the transport boundary');
  assert.deepEqual(lobby.options.modes, { pres: true, sen: false, hou: false });
  assert.equal(lobby.options.collectiveReports, true);
  host.client.send({ type: 'options', options: { ...lobby.options, collectiveReports: false } });
  assert.match((await host.client.next('error')).message, /invalid room options/i, 'room validation rejects primaries without shared reports');
  host.client.send({ type: 'start' });
  const starts = await Promise.all([host.client, guest.client].map(client => client.next('started')));
  assert.deepEqual(starts[0].options, starts[1].options, 'all clients receive identical season options');

  // No player calls anything, but finalized delegates could still clinch the nomination.
  for (const { client } of [host, guest]) client.send({ type: 'submit', turn: 1, calls: [], skipToNextVote: true });
  const empty = await Promise.all([host.client, guest.client].map(client => client.next('resolved')));
  assert.deepEqual(empty[0], empty[1]);
  assert.equal(empty[0].skipToNextVote, true);
  const held = await Promise.all([host.client, guest.client].map(client => report(client, 1)));
  assert.ok(held.every(message => message.turn === 2 && message.deadline === null));
  host.client.send({ type: 'submit', turn: 2, calls: [] });
  assert.match((await host.client.next('error')).message, /shared call report/i);
  host.client.send({ type: 'report-ready', turn: 1 });
  const oneReady = await guest.client.next('progress', message => message.report?.ready.includes(host.id));
  assert.equal(oneReady.report.turn, 1, 'one network cannot release the collective report');
  guest.client.send({ type: 'report-ready', turn: 1 });
  await Promise.all([host.client, guest.client].map(client => nextTurn(client, 2)));

  const hostCalls = [{ contestId: 'PRIMARY-R-IA', cand: 0 }, { contestId: 'PRIMARY-R-NH', cand: 2 }];
  const guestCalls = [{ contestId: 'PRIMARY-R-IA', cand: 1 }];
  host.client.send({ type: 'submit', turn: 2, calls: hostCalls });
  await guest.client.next('progress', message => message.turn === 2 && message.submitted.includes(host.id));
  assert.equal(guest.client.events.some(message => message.type !== 'resolved' && JSON.stringify(message).includes('PRIMARY-R-IA')), false, 'staged calls remain secret until the whole room resolves');
  guest.client.send({ type: 'submit', turn: 2, calls: guestCalls });
  const calls = await Promise.all([host.client, guest.client].map(client => client.next('resolved', message => message.turn === 2)));
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0].submissions[host.id], hostCalls);
  assert.deepEqual(calls[0].submissions[guest.id], guestCalls);
  await Promise.all([host.client, guest.client].map(client => report(client, 2)));
  host.client.send({ type: 'report-ready', turn: 2 });
  await host.client.next('progress', message => message.report?.turn === 2 && message.report.ready.includes(host.id));

  await guest.client.close();
  const rejoined = await join(code, 'Primary Guest rejoined', 13, guest.id, guest.resumeToken);
  assert.deepEqual((await rejoined.client.next('started')).options.primary, primary);
  const history = await rejoined.client.next('history');
  assert.equal(history.currentTurn, 3);
  assert.equal(history.turns.length, 2);
  assert.deepEqual(history.turns[1].submissions, calls[0].submissions);
  const resumed = await report(rejoined.client, 2);
  assert.deepEqual(resumed.report.ready, [host.id]);
  assert.equal(resumed.deadline, null);
  rejoined.client.send({ type: 'report-ready', turn: 2 });
  await Promise.all([host.client, rejoined.client].map(client => nextTurn(client, 3)));

  const generalCode = await create({ generationVersion: 3, houseGeographyVersion: 1, seed: 'GENERALSMOKE', tooCloseProjections: false });
  const general = await join(generalCode, 'Existing general client', 5);
  assert.equal((await general.client.next('lobby')).options.primary, undefined, 'protocol 5 remains supported for existing v3 general games');
  const primaryV1 = { ...primary, version: 1 };
  const oldPrimaryCode = await create({ generationVersion: 3, houseGeographyVersion: 1, seed: 'PRIMARYV1', primary: primaryV1 });
  const oldPrimary = await join(oldPrimaryCode, 'Existing primary client', 6);
  assert.deepEqual((await oldPrimary.client.next('lobby')).options.primary, primaryV1, 'protocol 6 can still join an unchanged primary-v1 room');
  const oldPrimaryV3Code = await create({ generationVersion: 3, houseGeographyVersion: 1, seed: 'PRIMARYV3', primary });
  const oldPrimaryV3 = await join(oldPrimaryV3Code, 'Existing primary-v3 client', 8);
  assert.equal((await oldPrimaryV3.client.next('lobby')).options.generationVersion, 3, 'stored primary-v3 rooms retain generation 3');

  for (const options of [
    { generationVersion: 2, seed: 'BADPRIMARY', primary },
    { generationVersion: 4, collectiveReports: false, seed: 'BADREPORT', primary },
  ]) {
    const rejected = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ options }) });
    assert.equal(rejected.status, 400, 'primary rooms reject incompatible generation and report settings');
  }
  console.log('Primary HTTP/WebSocket smoke passed: v4 room defaults, protocol gates, invalid-option rejection, empty-turn and multi-call reports, all-player Ready, reconnect history, and v3 compatibility.');
} finally {
  await Promise.allSettled([...clients].map(client => client.close()));
}
