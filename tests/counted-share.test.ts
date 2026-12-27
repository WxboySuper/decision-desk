// Counted-share wording on the desk: a share that is above zero but below half a percent must not read as "0%".
// The map and race list say "0.2% IN"; the dock and the turn recap footer used to round that to "0% counted" while
// thousands of votes were in.
import assert from 'node:assert/strict';
import { fmtCounted } from '../src/ui/format';

assert.equal(fmtCounted(0), '0%', 'nothing counted reads 0%');
assert.equal(fmtCounted(0.002), '<1%', 'a tiny share above zero reads <1%, not 0%');
assert.equal(fmtCounted(0.0049), '<1%', 'just under half a percent still reads <1%');
assert.equal(fmtCounted(0.02), '2%', 'shares of 1% and up round to whole percent as before');
assert.equal(fmtCounted(0.5), '50%', 'ordinary shares are unchanged');
assert.equal(fmtCounted(1), '100%', 'a fully counted race reads 100%');

console.log('counted share: 6 checks passed');
