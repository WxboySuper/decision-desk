import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { CallEntrance } from '../src/ui/CallEntrance';
import { COVER_MS, REVEAL_MS, TransitionedPicture } from '../src/ui/BroadcasterParts';

// The auto feed monitor draws its picture on a transition stage, with the same covers the program uses.
const markup = renderToStaticMarkup(<TransitionedPicture shot={{ kind: 'chamber', view: 'president' }} how="stinger" station="Harbor Eleven">{() => <b>picture</b>}</TransitionedPicture>);
assert.match(markup, /class="bcr-stage bcr-monitor-stage tx-\w+ is-idle"/);
assert.match(markup, /class="bcr-layer"[^>]*><b>picture<\/b>/);
assert.match(markup, /observer-wipe/);
assert.match(markup, /bcr-stinger[\s\S]*Harbor Eleven/);
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
try {
  assert.equal(renderToStaticMarkup(<CallEntrance station="Desk">result</CallEntrance>), 'result');
} finally { Reflect.deleteProperty(globalThis, 'window'); }

assert.ok(COVER_MS.stinger >= 1000 && REVEAL_MS.stinger >= 800);
for (const reduced of [false, true]) {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setTimeout, matchMedia: () => ({ matches: reduced }) } });
  try {
    const enter = (embedded: boolean) => renderToStaticMarkup(<CallEntrance embedded={embedded} station="Harbor Eleven"><b>result</b></CallEntrance>);
    assert.equal(enter(true), '<b>result</b>');
    const standalone = enter(false);
    assert.equal(standalone.includes('bcr-stinger is-cover'), !reduced);
    assert.equal(standalone.includes('result'), reduced);
  } finally { Reflect.deleteProperty(globalThis, 'window'); }
}
// Program takes mutate the board and headlines when they run. Even the first
// call needs a cover before those mutations, without a second entrance.
const desk = readFileSync('src/ui/BroadcasterDesk.tsx', 'utf8');
assert.doesNotMatch(desk, /if \(!presentedRef.current\) \{ pending.run\(\)/);
assert.match(desk, /items.forEach\(item => txFor.current.set\(item.id, tx\)\)/);

console.log('feed monitor transition test passed');
