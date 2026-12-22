import assert from 'node:assert/strict';
import { portraitHash, __resetCloudForTests, cloudList, cloudPush, maybePushAutosave, planSync, refreshMe, setCloudFetch, syncSaves } from '../src/ui/cloud';
import type { SaveRecord } from '../src/ui/saves';

// planSync: newest wins, equal timestamps untouched.
const plan = planSync(
  [{ id: 'a', savedAt: 5 }, { id: 'b', savedAt: 9 }, { id: 'c', savedAt: 3 }],
  [{ id: 'a', savedAt: 5 }, { id: 'b', savedAt: 4 }, { id: 'd', savedAt: 1 }, { id: 'c', savedAt: 8 }],
);
assert.deepEqual(plan.push.sort(), ['b'], 'only the strictly newer local save is uploaded');
assert.deepEqual(plan.pull.sort(), ['c', 'd'], 'missing and newer cloud saves are downloaded');
assert.deepEqual(planSync([], []), { push: [], pull: [] });

const calls: { url: string; init?: RequestInit }[] = [];
const rec = { id: 'x1', name: 'n', savedAt: 1, auto: true, clock: '', turn: null, points: 0, calls: 0, mode: 'live', seed: 'S', setup: {}, snapshot: {} } as unknown as SaveRecord;
function respond(handler: (url: string, init?: RequestInit) => Response) {
  setCloudFetch(async (url, init) => { calls.push({ url, init }); return handler(url, init); });
}

// Signed-out: no sync traffic from the autosave hook.
__resetCloudForTests();
respond(() => Response.json({ signedIn: false, available: false }));
assert.equal((await refreshMe()).signedIn, false);
assert.equal(await maybePushAutosave(rec, 1_000_000), false);
assert.equal(calls.filter(c => c.url.includes('/api/sync')).length, 0, 'guests never call /api/sync');

// Signed in: writes carry the CSRF header; autosave is throttled.
__resetCloudForTests(); calls.length = 0;
respond(url => url === '/api/auth/me' ? Response.json({ signedIn: true, provider: 'github', name: 'N' }) : new Response(null, { status: 204 }));
await refreshMe();
assert.equal(await maybePushAutosave(rec, 10_000_000, 900_000), true);
assert.equal(await maybePushAutosave(rec, 10_000_000 + 60_000, 900_000), false, 'second autosave within the window is skipped');
assert.equal(await maybePushAutosave(rec, 10_000_000 + 901_000, 900_000), true, 'allowed again after the window');
const put = calls.find(c => c.init?.method === 'PUT')!;
assert.equal((put.init!.headers as Record<string, string>)['X-DD-Sync'], '1');

// List: second call sends If-None-Match and reuses the cached list on 304.
__resetCloudForTests(); calls.length = 0;
let n = 0;
respond((_u, init) => (n++ === 0
  ? Response.json([{ id: 'q', savedAt: 2 }], { headers: { ETag: 'W/"1"' } })
  : (init?.headers as Record<string, string>)?.['If-None-Match'] === 'W/"1"' ? new Response(null, { status: 304 }) : Response.json([])));
assert.equal((await cloudList()).length, 1);
assert.equal((await cloudList()).length, 1, '304 returns the cached list');

// Server refusals become readable messages.
respond(() => Response.json({ error: 'rate_limited' }, { status: 429 }));
await assert.rejects(() => cloudPush(rec), /today’s cloud writes/);
respond(() => Response.json({ error: 'limit' }, { status: 409 }));
await assert.rejects(() => cloudPush(rec), /storage is full/);

// Portrait keys are hashed to a short, server-safe id; stable and distinct.
const h1 = await portraitHash('decision-desk:portrait:D:Jane Doe');
assert.match(h1, /^[0-9a-f]{32}$/);
assert.equal(h1, await portraitHash('decision-desk:portrait:D:Jane Doe'));
assert.notEqual(h1, await portraitHash('decision-desk:portrait:R:Jane Doe'));

setCloudFetch(null);
console.log('cloud sync ok');
