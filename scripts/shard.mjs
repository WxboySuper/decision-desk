// Splits a suite from tests/suites.json across parallel CI jobs.
// Shards are 1-based and assigned round-robin so slow and fast tests spread across jobs.

/** Parses a "index/total" shard spec (for example "2/8"). Returns null when no shard was asked for. */
export function parseShard(spec) {
  if (spec === undefined || spec === null || spec === '') return null;
  const match = /^(\d+)\/(\d+)$/.exec(String(spec).trim());
  if (!match) throw new Error(`Invalid shard "${spec}"; expected index/total such as 2/8.`);
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isInteger(index) || !Number.isInteger(total) || total < 1 || index < 1 || index > total) {
    throw new Error(`Invalid shard "${spec}"; index must be between 1 and total.`);
  }
  return { index, total };
}

/** Returns the entries that belong to one shard. */
export function shardEntries(entries, shard) {
  if (!shard) return entries;
  return entries.filter((_, i) => i % shard.total === shard.index - 1);
}

/** Reads --shard <spec> or --shard=<spec> from argv. */
export function readShardArg(args) {
  let spec;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--shard') {
      if (i + 1 >= args.length) throw new Error(`Invalid shard "": --shard needs index/total.`);
      spec = args[++i];
    } else if (arg.startsWith('--shard=')) {
      spec = arg.slice('--shard='.length);
    } else if (spec === undefined) {
      throw new Error(`Unknown argument "${arg}".`);
    } else {
      throw new Error(`Unknown argument "${arg}".`);
    }
  }
  return parseShard(spec);
}
