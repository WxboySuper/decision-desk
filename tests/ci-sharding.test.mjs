import assert from 'node:assert/strict';
import { parseShard, readShardArg, shardEntries } from '../scripts/shard.mjs';

// Balanced coverage: every entry lands in exactly one shard.
const entries = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const parts = [];
const seen = [];
for (let i = 1; i <= 4; i++) {
  const shard = parseShard(`${i}/4`);
  const part = shardEntries(entries, shard);
  parts.push(part.length);
  seen.push(...part);
}
assert.deepEqual(parts, [3, 3, 2, 2], 'four shards spread ten entries evenly');
assert.deepEqual([...seen].sort(), [...entries].sort(), 'shards cover every entry once');
assert.deepEqual(shardEntries(entries, parseShard('1/4')), ['a', 'e', 'i'], 'round-robin assignment spans the list');
assert.deepEqual(shardEntries(entries, parseShard('4/4')), ['d', 'h'], 'last shard takes the matching entries');
assert.deepEqual(shardEntries(entries, null), entries, 'no shard keeps the whole suite');
assert.deepEqual(shardEntries([], parseShard('1/8')), [], 'empty suites stay empty');

// Invalid specs fail loudly instead of silently skipping tests.
for (const bad of ['0/4', '5/4', '1/0', '1', 'x/y', '-1/4', '1/4/2']) {
  assert.throws(() => parseShard(bad), /Invalid shard/, `rejects ${bad}`);
}
assert.equal(parseShard(undefined), null);
assert.equal(parseShard(''), null);

assert.deepEqual(readShardArg(['--shard', '2/8']), { index: 2, total: 8 });
assert.deepEqual(readShardArg(['--shard=3/8']), { index: 3, total: 8 });
assert.equal(readShardArg([]), null);
assert.throws(() => readShardArg(['--other']), /Unknown argument/);
assert.throws(() => readShardArg(['--shard']), /Invalid shard/);

console.log('CI sharding: passed');
