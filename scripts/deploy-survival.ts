// Proves a multiplayer game survives a deploy: two players are mid-game, a new version is deployed under them, and
// both reconnect on their own with nothing lost (history, who has locked in, and the ability to keep playing).
//
// This script never deploys. Deployments only happen through CI. Run it, and while it waits, ship a version the
// normal way (merge a PR to main, or `gh workflow run ci.yml --ref main`). It notices the new build and checks.
//   npx tsx scripts/deploy-survival.ts
import { createRoom, MpClient } from '../src/ui/mp/client';

const BASE = 'https://decision-desk-simulator.alex-miller-6464.workers.dev';
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});
Object.defineProperty(globalThis, 'location', { configurable: true, value: { protocol: 'https:', host: BASE.replace('https://', ''), search: '' } });
const realFetch = globalThis.fetch;
globalThis.fetch = ((i: RequestInfo | URL, init?: RequestInit) => realFetch(typeof i === 'string' && i.startsWith('/') ? BASE + i : i, init)) as typeof fetch;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, what: string, ms = 60000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(50);
  }
};
const ok = (c: unknown, m: string) => {
  if (!c) throw new Error('FAILED: ' + m);
  console.log('  ✓', m);
};
const liveBuild = async () => ((await (await realFetch(BASE + '/version.json', { cache: 'no-store' })).json()) as { id: string }).id;

const code = await createRoom();
const a = new MpClient(code, 'Ann');
a.connect();
await until(() => !!a.state.you, 'ann');
mem.delete(`dd-player-${code}`);
const b = new MpClient(code, 'Ben');
b.connect();
await until(() => !!b.state.you && b.state.players.length === 2, 'ben');
a.setOptions({ seed: 'DEPLOY', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', turnMinutes: 5, turnSeconds: 0 });
await until(() => a.state.options?.seed === 'DEPLOY', 'options');
a.start();
await until(() => a.state.synced && b.state.synced, 'started');
for (let t = 1; t <= 2; t++) {
  a.submit(t, t === 2 ? [{ contestId: 'PRES-IN', cand: 1 }] : []);
  b.submit(t, []);
  await until(() => a.state.log.length >= t && b.state.log.length >= t && a.state.progress?.turn === t + 1 && b.state.progress?.turn === t + 1, `turn ${t}`);
}
// Ann has locked in turn 3 when the deploy happens
a.submit(3, [{ contestId: 'PRES-KY', cand: 0 }]);
await until(() => a.state.progress?.submitted.length === 1, 'ann locked turn 3');

const startBuild = await liveBuild();
console.log(`  room ${code}: 2 turns played, Ann locked in turn 3. Live build is ${startBuild}.`);
console.log('  Now deploy a new version THROUGH CI (merge a PR to main, or: gh workflow run ci.yml --ref main).');
console.log('  Waiting up to 20 minutes for the live build to change…');
const t0 = Date.now();
let newBuild = startBuild;
while (newBuild === startBuild) {
  if (Date.now() - t0 > 20 * 60_000) throw new Error('no new deployment appeared within 20 minutes');
  await sleep(5000);
  newBuild = await liveBuild().catch(() => startBuild);
}
console.log(`  new build is live: ${newBuild}`);

// Both clients reconnect by themselves (auto-retry with the saved player id) and are back in step.
await until(() => a.state.connected && b.state.connected, 'both reconnected', 90000);
await until(() => a.state.synced && b.state.synced && a.state.players.every((p) => p.connected), 'players show online again', 30000);
ok(a.state.log.length === 2 && b.state.log.length === 2, 'both still have the full history after the deploy');
ok(a.state.progress?.turn === 3 && b.state.progress?.turn === 3, 'still on turn 3');
ok(a.state.progress?.submitted.length === 1 && a.state.progress.submitted[0] === a.state.you, "Ann's lock-in for turn 3 survived the deploy");
b.submit(3, []);
await until(() => a.state.log.length === 3 && b.state.log.length === 3, 'turn 3 resolves after the deploy');
ok(JSON.stringify(a.state.log[2].submissions[a.state.you!]) === JSON.stringify([{ contestId: 'PRES-KY', cand: 0 }]), "Ann's turn-3 call was applied");
ok(JSON.stringify(a.state.log) === JSON.stringify(b.state.log), 'histories identical');
console.log('Deploy-survival checks passed.');
a.close();
b.close();
process.exit(0);
