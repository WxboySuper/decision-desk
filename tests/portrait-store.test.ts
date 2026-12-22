import { PortraitStore, portraitKey, type PortraitAsset } from '../src/ui/portrait-store';

let checks = 0;
function equal(actual: unknown, expected: unknown, message: string) {
  checks++;
  if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const image = (name: string) => new Blob([name], { type: 'image/png' });
const original = image('original');
const cutout = image('cutout');
const asset: PortraitAsset = { original, cutout, selection: 'cutout' };
const key = portraitKey({ party: 'D', name: 'Alex Example' });

function fixture() {
  let reads = 0, fetches = 0, removed = 0;
  const disk = deferred<PortraitAsset | null>();
  const legacy = deferred<Blob>();
  const writes: { key: string; asset: PortraitAsset; completion: ReturnType<typeof deferred<void>> }[] = [];
  const urls: Blob[] = [];
  const store = new PortraitStore({
    persistence: {
      read: () => { reads++; return disk.promise; },
      write: (key, asset) => { const completion = deferred<void>(); writes.push({ key, asset, completion }); return completion.promise; },
    },
    legacySource: () => '/old-portrait.png',
    removeLegacy: () => { removed++; },
    fetchLegacy: () => { fetches++; return legacy.promise; },
    createURL: blob => { urls.push(blob); return `blob:test-${urls.length}`; },
    revokeURL: () => {},
  });
  return { store, disk, legacy, writes, urls, counts: () => ({ reads, fetches, removed }) };
}

// Legacy portraits stay visible while IndexedDB loads. Concurrent projections share a read.
{
  const f = fixture();
  equal(f.store.getSource(key), '/old-portrait.png', 'legacy source is immediately available');
  const first = f.store.loadSource(key), second = f.store.loadSource(key);
  equal(f.counts().reads, 1, 'concurrent preload requests share a database read');
  f.disk.resolve(asset);
  equal(await first, 'blob:test-1', 'database image takes precedence over legacy image');
  equal(await second, 'blob:test-1', 'preload consumers receive the same object URL');
  equal(f.urls[0], cutout, 'selected cutout is used for rendering');
  equal((await f.store.loadAsset(key))?.original, original, 'the original remains available for editing');
}

// A late disk response cannot replace a freshly edited portrait; all mounted views update.
{
  const f = fixture();
  let first = 0, second = 0, other = 0;
  const unsubscribe = f.store.subscribe(key, () => first++);
  f.store.subscribe(key, () => second++);
  f.store.subscribe('another-candidate', () => other++);
  const loading = f.store.loadSource(key);
  const saving = f.store.save(key, asset);
  equal(f.store.getSource(key), 'blob:test-1', 'new portrait publishes immediately before persistence');
  equal(first, 1, 'first mounted portrait receives the update');
  equal(second, 1, 'second mounted portrait receives the update');
  equal(other, 0, 'unrelated candidates do not update');
  f.disk.resolve({ original: image('stale disk'), selection: 'original' });
  equal(await loading, 'blob:test-1', 'stale read cannot roll back a new portrait');
  await settle(); f.writes[0].completion.resolve();
  equal((await saving).persistent, true, 'successful transaction is reported durable');
  equal(f.counts().removed, 1, 'legacy storage is removed only after successful persistence');
  unsubscribe();
  const again = f.store.save(key, { original, cutout, selection: 'original' });
  equal(first, 1, 'unmounted portrait is unsubscribed');
  equal(second, 2, 'remaining portrait sees restored original');
  equal(f.urls[1], original, 'original can be restored without reuploading');
  await settle(); f.writes[1].completion.resolve(); await again;
}

// Sequential writes protect the latest selection even when the disk is slow.
{
  const f = fixture();
  const first = f.store.save(key, asset);
  const second = f.store.save(key, { original, cutout, selection: 'original' });
  await settle();
  equal(f.writes.length, 1, 'second write waits for first transaction');
  equal(f.store.getSource(key), 'blob:test-2', 'latest image is visible while both writes wait');
  f.writes[0].completion.resolve(); await first; await settle();
  equal(f.writes.length, 2, 'second write begins after first completes');
  equal(f.writes[1].asset.selection, 'original', 'last durable write is the latest choice');
  f.writes[1].completion.resolve(); await second;
}

// Quota/storage failures keep the new image for this session and retain legacy storage.
{
  const f = fixture();
  const saving = f.store.save(key, asset);
  await settle(); f.writes[0].completion.reject(new Error('QuotaExceededError'));
  equal((await saving).persistent, false, 'failed persistence is never reported as saved');
  equal(f.store.getSource(key), 'blob:test-1', 'memory portrait survives a storage error');
  equal((await f.store.loadAsset(key))?.cutout, cutout, 'cutout remains editable for the session');
  equal(f.counts().removed, 0, 'legacy fallback is preserved when saving fails');
  const retry = f.store.save(key, asset);
  await settle(); f.writes[1].completion.resolve();
  equal((await retry).persistent, true, 'a failed write does not poison later saves');
}

// Loading an old original can race a replacement upload without reverting the editor.
{
  const f = fixture();
  const old = f.store.loadAsset(key), other = f.store.loadAsset(key);
  f.disk.resolve(null); await settle();
  equal(f.counts().fetches, 1, 'legacy image decoding is shared');
  const save = f.store.save(key, asset);
  f.legacy.resolve(image('obsolete legacy file'));
  equal((await old)?.original, original, 'late legacy fetch yields the current original');
  equal((await other)?.cutout, cutout, 'every waiting editor sees the current cutout');
  await settle(); f.writes[0].completion.resolve(); await save;
}

// Missing optional cutout falls back to the actual original, never a broken image URL.
{
  const f = fixture();
  const save = f.store.save(key, { original, selection: 'cutout' });
  equal(f.urls[0], original, 'missing cutout falls back to original');
  await settle(); f.writes[0].completion.resolve(); await save;
  equal((await f.store.loadAsset(key))?.selection, 'original', 'fallback selection is normalized');
  let rejected = false;
  try { await f.store.save(key, { original: new Blob(), selection: 'original' }); } catch { rejected = true; }
  equal(rejected, true, 'empty assets are rejected before replacing a valid portrait');
  equal(f.store.getSource(key), 'blob:test-1', 'invalid save preserves the last portrait');
}

equal(key, 'decision-desk:portrait:D:Alex Example', 'candidate identity is compatible with existing uploads');
equal(portraitKey({ party: 'R', name: 'Alex Example' }) === key, false, 'same-named opponents have separate portraits');
console.log(`Portrait store: ${checks} checks passed`);
