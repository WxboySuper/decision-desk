// The save manager's list, search, copies and export files.
import assert from 'node:assert/strict';
import type { SetupOptions, GameSnapshot } from '../src/sim/types';
import type { SyncSaveMeta } from '../src/shared/sync';
import { buildEntries, contentsOf, copyName, copyOf, exportFileName, exportText, parseSaveFile, queryEntries, type SaveQuery } from '../src/ui/save-library';
import type { SaveMeta, SaveRecord } from '../src/ui/saves';

const setup = { seed: 'ABC', network: 'DDN', assist: 'analyst', modes: { pres: true, sen: true, gov: false, hou: false }, difficulty: 'hard' } as unknown as SetupOptions;
const meta = (id: string, over: Partial<SaveMeta> = {}): SaveMeta => ({ id, name: id, savedAt: 100, auto: false, clock: '8:30 PM', turn: null, points: 10, calls: 2, mode: 'live', seed: 'ABC', setup, ...over });
const cloud = (m: SaveMeta): SyncSaveMeta => ({ ...m, setup: m.setup as unknown as Record<string, unknown>, etag: 'e', size: 1 });

assert.equal(contentsOf(meta('a')), 'President, Senate · Live clock · Hard difficulty · DDN');
assert.match(contentsOf(meta('a', { mode: 'turn', turn: 4, cycle: true })), /^Full election cycle · Turn-based, turn 4/);
assert.equal(contentsOf(meta('b', { broadcast: { state: {} as never, primaries: true } })), 'Broadcast · Primaries', 'a broadcast lists no placeholder races');

const entries = buildEntries(
  [meta('same'), meta('newer', { savedAt: 300 }), meta('renamed', { name: 'Mine' }), meta('here', { points: 50 })],
  [{ seed: 'S1', name: 'Autosave · Election night', savedAt: 50, clock: '7 PM', primaries: false }],
  [cloud(meta('same')), cloud(meta('newer', { savedAt: 200 })), cloud(meta('renamed', { name: 'Theirs' })), cloud(meta('away', { savedAt: 400 }))],
);
const where = Object.fromEntries(entries.map((e) => [e.key, e.where]));
assert.deepEqual(where, { same: 'synced', newer: 'differs', renamed: 'differs', here: 'device', away: 'account', 'session:S1': 'device' });
assert.equal(entries.length, 6, 'a save in both places is listed once');

const q: SaveQuery = { search: '', kind: 'all', place: 'all', sort: 'newest' };
const keys = (over: Partial<SaveQuery>) => queryEntries(entries, { ...q, ...over }).map((e) => e.key);
assert.equal(keys({})[0], 'away');
assert.equal(keys({ sort: 'oldest' })[0], 'session:S1');
assert.equal(keys({ sort: 'points' })[0], 'here');
assert.equal(keys({ sort: 'points' }).at(-1), 'session:S1', 'broadcasts have no score and sort last');
assert.deepEqual(keys({ kind: 'broadcast' }), ['session:S1']);
assert.ok(!keys({ place: 'device' }).includes('away'));
assert.deepEqual(keys({ place: 'account' }).sort(), ['away', 'newer', 'renamed', 'same']);
assert.deepEqual(keys({ search: 'mine senate' }), ['renamed']);
assert.deepEqual(keys({ search: 'nothing' }), []);

assert.equal(copyName('Night', ['Night']), 'Night (copy)');
assert.equal(copyName('Night (copy)', ['Night', 'Night (copy)']), 'Night (copy 2)');
assert.ok(copyName('x'.repeat(60), []).length <= 60);

const rec: SaveRecord = { ...meta('orig', { name: 'Big Night!' }), snapshot: { t: 1 } as unknown as GameSnapshot };
const copy = copyOf(rec, 'Big Night! (copy)', 999);
assert.notEqual(copy.id, rec.id);
assert.equal(rec.name, 'Big Night!', 'the original is untouched');
assert.equal(copy.savedAt, 999);

assert.equal(exportFileName([rec]), 'decision-desk-abc-big-night.json');
assert.equal(exportFileName([rec, copy], Date.UTC(2026, 11, 23)), 'decision-desk-saves-2026-12-23.json');
for (const list of [[rec], [rec, copy]]) {
  const read = parseSaveFile(exportText(list));
  assert.equal(read.records.length, list.length);
  assert.equal(read.skipped, 0);
  assert.ok(read.records.every((r) => r.id !== rec.id && r.id !== copy.id), 'imports never reuse an id');
  assert.deepEqual(read.records[0].snapshot, rec.snapshot);
}
assert.equal(new Set(parseSaveFile(exportText([rec, rec, rec]), 5).records.map((r) => r.id)).size, 3);
assert.equal(parseSaveFile(JSON.stringify({ app: 'decision-desk', version: 1, saves: [rec, { name: 'broken' }] })).skipped, 1);
assert.throws(() => parseSaveFile('not json'), /not a Decision Desk save/);
assert.throws(() => parseSaveFile('{"app":"other"}'), /not a Decision Desk save/);
assert.throws(() => parseSaveFile('{"app":"decision-desk","saves":[]}'), /no saves/);
assert.doesNotThrow(() => contentsOf(meta('odd', { setup: { difficulty: 5, network: {}, modes: 'x' } as never })), 'odd settings in a file never break the list');
console.log('save library: ok');
