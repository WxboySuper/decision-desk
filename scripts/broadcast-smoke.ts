/** Live smoke test for a broadcast room: `npx tsx scripts/broadcast-smoke.ts http://127.0.0.1:8799`.
 *  Creates a room, joins a director, a crew member and a viewer, goes on air, airs a graphic, and checks that every
 *  connection replays the same op log and follows the room clock. */
import { BroadcastClient, type BroadcastClientState } from '../src/ui/mp/broadcast-client';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';

const base = process.argv[2] ?? 'http://127.0.0.1:8799';
const url = new URL(base);
(globalThis as { location?: unknown }).location = { protocol: url.protocol, host: url.host };
const memory = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, v); } };

const wait = (client: BroadcastClient, test: (s: BroadcastClientState) => boolean, label: string, ms = 10_000) => new Promise<BroadcastClientState>((resolve, reject) => {
  if (test(client.getState())) return resolve(client.getState());
  const timer = setTimeout(() => { off(); reject(new Error(`timed out: ${label} (${JSON.stringify({ status: client.getState().status, error: client.getState().error })})`)); }, ms);
  const off = client.subscribe(s => { if (test(s)) { clearTimeout(timer); off(); resolve(s); } });
});
const check = (ok: unknown, label: string) => { if (!ok) throw new Error(label); console.log(`  ✓ ${label}`); };

const options = { ...DEFAULT_ROOM_OPTIONS('SMOKE' + Date.now().toString(36).toUpperCase().slice(-8)), modes: { pres: true, sen: true, gov: true, hou: true } };
const created = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ options: { ...options, broadcast: { version: 1, deskMode: 'ai', observer: {} } } }) });
check(created.status === 201, `room created (${created.status})`);
const creds = await created.json() as { code: string; directorCredential: string; crewInvite: string; viewerInvite: string };

const director = BroadcastClient.join({ code: creds.code, connection: 'crew', credential: creds.directorCredential, name: 'Director' });
await wait(director, s => s.logReady, 'director snapshot + log');
const crew = BroadcastClient.join({ code: creds.code, connection: 'crew', credential: creds.crewInvite, name: 'Gfx' });
await wait(crew, s => s.logReady && !!s.you, 'crew joins');
await crew.send({ kind: 'claim', job: 'graphics' });
await wait(director, s => s.snapshot?.stream === 'crew' && s.snapshot.crew.jobs.graphics === crew.getState().you, 'director sees the graphics claim');
check(true, 'crew claimed graphics');

await director.send({ kind: 'go-live' });
await wait(director, s => !!s.snapshot?.program.live && s.snapshot.program.clock.playing, 'on air');
check(true, 'director went on air and the clock runs');
await director.send({ kind: 'speed', speedIdx: 5 });
await crew.send({ kind: 'take', graphics: { lowerThird: { kind: 'balance', chamber: 'SEN' }, banner: { tag: 'TEST', text: 'Smoke test banner', tone: 'close' } } });
check(true, 'graphics took a lower third and banner');
await director.send({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'chamber', view: 'senate' } }, transition: 'wipe' });

const viewer = BroadcastClient.join({ code: creds.code, connection: 'viewer', credential: creds.viewerInvite, name: '' });
const v = await wait(viewer, s => s.logReady && s.ops.length >= 4, 'late viewer replays the log');
const d = director.getState();
check(v.ops.map(o => o.revision).join() === d.ops.map(o => o.revision).join(), `viewer log matches the director's (${v.ops.length} ops)`);
check(v.ops.every(o => o.memberId === ''), 'viewer ops carry no member ids');
check(v.ops[0].op.kind === 'go-live', 'the log starts with go-live');
const t0 = v.snapshot!.program.clock;
check(t0.speedIdx === 5 && t0.playing, 'viewer sees the room clock');
check(Math.abs(director.serverNow() - Date.now()) < 5_000, 'server time estimate is sane');

await director.send({ kind: 'play', playing: false });
await wait(viewer, s => s.snapshot?.program.clock.playing === false, 'viewer sees the pause');
check(true, 'pause reaches viewers');

for (const c of [director, crew, viewer]) c.close();
console.log('broadcast smoke passed');
process.exit(0);
