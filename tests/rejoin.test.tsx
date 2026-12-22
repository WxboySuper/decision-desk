// End-to-end rejoin test against a REAL multiplayer server (default: production; override with MP_BASE_URL).
// Two players play several turns; one "refreshes" (a brand-new client with only the browser's saved session) and must
// land in exactly the same night, with the same history, calls and staged calls.
//   npx tsx tests/rejoin.test.tsx
declare const process: { env: Record<string, string | undefined>; exit(code: number): never };

import type { PlayerInfo } from '../src/shared/protocol';
import { createRoom, MpClient } from '../src/ui/mp/client';
import { buildMpGame, replayLog } from '../src/ui/mp/replay';
import { clearSession, loadSession, loadStaged, saveSession, saveStaged } from '../src/ui/mp/session';

const BASE = (process.env.MP_BASE_URL ?? 'https://decision-desk-simulator.alex-miller-6464.workers.dev').replace(/\/$/, '');

// --- minimal browser environment ---
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});
Object.defineProperty(globalThis, 'location', { configurable: true, value: { protocol: BASE.startsWith('https') ? 'https:' : 'http:', host: BASE.replace(/^https?:\/\//, ''), search: '' } });
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => realFetch(typeof input === 'string' && input.startsWith('/') ? BASE + input : input, init)) as typeof fetch;

let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  if (!cond) throw new Error('FAILED: ' + msg);
}
async function until(cond: () => boolean, what: string, ms = 15000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await new Promise((r) => setTimeout(r, 25));
  }
}

const code = await createRoom();
console.log('  room', code, 'on', BASE);

// Alice hosts, Bob joins. (They share this process's fake localStorage, so clear the saved player id between them.)
const alice = new MpClient(code, 'Alice');
alice.connect();
await until(() => !!alice.state.you && alice.state.players.length >= 1, 'alice joined');
const aliceId = alice.state.you!;
mem.delete(`dd-player-${code}`);
mem.delete(`dd-resume-${code}`);
const bob = new MpClient(code, 'Bob');
bob.connect();
await until(() => !!bob.state.you && bob.state.players.length >= 2, 'bob joined');
const bobId = bob.state.you!;
ok(aliceId !== bobId, 'distinct player ids');
saveSession({ code, name: 'Bob' });

alice.setOptions({ seed: 'REJOIN', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', turnMinutes: 5, turnSeconds: 0 });
await until(() => alice.state.options?.seed === 'REJOIN', 'options applied');
alice.start();
await until(() => alice.state.phase === 'started' && alice.state.synced && bob.state.phase === 'started' && bob.state.synced, 'both synced after a live start');
ok(alice.state.log.length === 0 && alice.state.progress?.turn === 1, 'fresh start is synced at turn 1 with no history');

// Play 6 turns. Calls are valid for contests that have closed by then (Indiana/Kentucky close first).
const TURNS = 6;
for (let turn = 1; turn <= TURNS; turn++) {
  alice.submit(turn, turn === 2 ? [{ contestId: 'PRES-IN', cand: 1 }] : []);
  bob.submit(turn, turn === 3 ? [{ contestId: 'PRES-KY', cand: 0 }] : []);
  await until(() => alice.state.log.length >= turn && bob.state.log.length >= turn, `turn ${turn} resolved`);
  await until(() => alice.state.progress?.turn === turn + 1 && bob.state.progress?.turn === turn + 1, `turn ${turn + 1} opened`);
  if (alice.state.progress?.report) {
    ok(alice.state.progress.deadline === null && bob.state.progress?.deadline === null, `turn ${turn} report pauses both timers`);
    alice.reportReady(turn);
    bob.reportReady(turn);
    await until(() => alice.state.progress?.report === null && bob.state.progress?.report === null, `turn ${turn} report finished by both players`);
  }
}
ok(alice.state.log.length === TURNS && bob.state.log.length === TURNS, 'everyone has all resolved turns');
const t2 = alice.state.log.find((t) => t.turn === 2)!;
ok(JSON.stringify(t2.submissions[aliceId]) === JSON.stringify([{ contestId: 'PRES-IN', cand: 1 }]) && t2.submissions[bobId].length === 0, 'turn 2 revealed Alice\'s call and Bob\'s empty turn');

// Bob stages a call for turn 7 and then "refreshes" before locking it in. Bob's staged calls live in the browser.
saveStaged(code, bobId, TURNS + 1, [{ contestId: 'PRES-IN', cand: 1 }]);
bob.close(); // the tab is gone

// Alice has locked in turn 7 while Bob is away: that must be visible when Bob returns.
alice.submit(TURNS + 1, [{ contestId: 'PRES-KY', cand: 0 }]);
await until(() => alice.state.progress?.submitted.includes(aliceId) === true, 'alice locked turn 7');
// The server must HOLD the turn for Bob (he is probably just refreshing), not resolve it without him.
await new Promise((r) => setTimeout(r, 2500));
ok(alice.state.log.length === TURNS, 'turn 7 is held for the player who dropped off, not skipped');
const graceLeft = (alice.state.progress?.graceUntil ?? 0) - Date.now();
ok(graceLeft > 60_000 && graceLeft <= 90_000, `the server announced the grace deadline to everyone (${Math.round(graceLeft / 1000)}s left)`);
ok(alice.state.players.find((p) => p.id === bobId)?.connected === false, 'Alice is told Bob is offline');

// --- the refresh: nothing but the browser's saved session and player id ---
const session = loadSession()!;
ok(session?.code === code && session.name === 'Bob', 'the browser remembered the room');
const bob2 = new MpClient(session.code, session.name);
bob2.connect();
await until(() => bob2.state.phase === 'started' && bob2.state.synced && !!bob2.state.progress, 'bob rejoined and synced');
ok(bob2.state.you === bobId, 'Bob came back as the same player (same id)');
ok(bob2.state.log.length === TURNS, `Bob received the full history (${bob2.state.log.length}/${TURNS} turns)`);
ok(bob2.state.players.length === 2 && bob2.state.players.every((p) => p.connected), 'both players show as connected again');
await until(() => alice.state.players.every((p) => p.connected), 'Alice sees Bob come back online');
ok(bob2.state.progress!.turn === TURNS + 1 && bob2.state.progress!.submitted.join() === aliceId, 'progress shows Alice already locked in and Bob not yet');
ok(JSON.stringify(alice.state.log) === JSON.stringify(bob2.state.log), 'Bob\'s history is identical to Alice\'s');

// Rebuild the night the way the real app does and compare with Alice's copy.
const build = (client: MpClient) => {
  const me: PlayerInfo = client.state.players.find((p) => p.id === client.state.you)!;
  const others = client.state.players.filter((p) => p.id !== client.state.you);
  const game = buildMpGame(client.state.options!, me, others);
  const applied = replayLog(game, client.state.log, 0, client.state.you, others);
  return { game, applied };
};
const A = build(alice);
const B = build(bob2);
ok(A.applied === TURNS && B.applied === TURNS, 'both replayed all turns');
ok(A.game.turn === TURNS + 1 && B.game.turn === TURNS + 1, 'both are on turn 7');
ok(A.game.t === B.game.t, `same election clock (${A.game.t})`);
ok(JSON.stringify(A.game.contests.map((c) => c.votes)) === JSON.stringify(B.game.contests.map((c) => c.votes)), 'identical votes in every race');
ok(JSON.stringify(A.game.contests.map((c) => c.pctIn)) === JSON.stringify(B.game.contests.map((c) => c.pctIn)), 'identical % in for every race');
const calledBy = (g: typeof A.game, id: string) => ({ mine: g.calls.get(id)?.cand ?? null, rivals: g.byId.get(id)!.rivalCalls.map((r) => r && r.cand) });
ok(B.game.calls.get('PRES-KY')?.cand === 0, 'Bob\'s own call from turn 3 was restored');
ok(A.game.byId.get('PRES-KY')!.rivalCalls[0]?.cand === 0, 'Alice sees Bob\'s turn-3 call');
ok(A.game.calls.get('PRES-IN')?.cand === 1 && B.game.byId.get('PRES-IN')!.rivalCalls[0]?.cand === 1, 'Alice\'s turn-2 call is visible to Bob after the refresh');
ok(JSON.stringify(calledBy(A.game, 'PRES-IN').rivals.slice(1)) === JSON.stringify(calledBy(B.game, 'PRES-IN').rivals.slice(1)), 'AI network calls match');
ok(A.game.alerts.length > 0 && B.game.alerts.length > 0, 'both have a wire');

// Staged calls survived the refresh and only apply to their own turn
const restored = loadStaged(code, bobId, TURNS + 1);
ok(restored?.length === 1 && restored[0].contestId === 'PRES-IN' && restored[0].cand === 1, 'Bob\'s staged (unsubmitted) call survived the refresh');
ok(loadStaged(code, bobId, TURNS) === null && loadStaged(code, bobId, TURNS + 2) === null, 'staged calls never leak into another turn');

// Bob finishes turn 7 after rejoining: it resolves for everyone, including the call he had staged
bob2.submit(TURNS + 1, restored!);
await until(() => alice.state.log.length === TURNS + 1 && bob2.state.log.length === TURNS + 1, 'turn 7 resolved after the rejoin');
const t7 = bob2.state.log.find((t) => t.turn === TURNS + 1)!;
ok(JSON.stringify(t7.submissions[bobId]) === JSON.stringify([{ contestId: 'PRES-IN', cand: 1 }]), 'the restored staged call was submitted and revealed');
ok(JSON.stringify(alice.state.log) === JSON.stringify(bob2.state.log), 'histories still identical after the rejoin');

// A third visit with a stale/removed session is handled
if (process.env.GRACE_TEST === '1') {
  // A player who never returns must not stall the others forever: after the grace period the turn goes ahead.
  const room2 = await createRoom();
  mem.delete(`dd-player-${room2}`);
  mem.delete(`dd-resume-${room2}`);
  const a2 = new MpClient(room2, 'Ann');
  a2.connect();
  await until(() => !!a2.state.you, 'ann joined');
  mem.delete(`dd-player-${room2}`);
  mem.delete(`dd-resume-${room2}`);
  const b2 = new MpClient(room2, 'Ben');
  b2.connect();
  await until(() => !!b2.state.you && b2.state.players.length >= 2, 'ben joined');
  a2.start();
  await until(() => a2.state.synced && b2.state.synced, 'room2 started');
  b2.close();
  const t0 = Date.now();
  await until(() => a2.state.players.some((p) => p.name === 'Ben' && !p.connected), 'ben seen offline');
  a2.submit(1, []);
  await new Promise((r) => setTimeout(r, 5000));
  ok(a2.state.log.length === 0, 'turn is still held 5s after the only other player dropped');
  await until(() => a2.state.log.length === 1, 'turn resolves after the grace period', 120000);
  const waited = (Date.now() - t0) / 1000;
  console.log('  grace period elapsed before the turn went ahead without Ben:', waited.toFixed(0) + 's');
  ok(waited >= 85 && waited <= 110, 'the turn waited about 90 seconds (' + waited.toFixed(0) + 's)');
  ok(JSON.stringify(a2.state.log[0].submissions[b2.state.you!]) === '[]', 'Ben counted as passing that turn');
  a2.close();
}

clearSession();
ok(loadSession() === null, 'session can be cleared (Leave room)');

alice.close();
bob2.close();
console.log(`Rejoin checks passed (${checks} assertions).`);
process.exit(0);
