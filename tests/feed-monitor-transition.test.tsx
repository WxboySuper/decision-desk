import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { TransitionedPicture } from '../src/ui/BroadcasterParts';

// The auto feed monitor draws its picture on a transition stage, with the same covers the program uses.
const markup = renderToStaticMarkup(<TransitionedPicture shot={{ kind: 'chamber', view: 'president' }} how="stinger" station="Harbor Eleven">{() => <b>picture</b>}</TransitionedPicture>);
assert.match(markup, /class="bcr-stage bcr-monitor-stage tx-\w+ is-idle"/);
assert.match(markup, /class="bcr-layer"[^>]*><b>picture<\/b>/);
assert.match(markup, /observer-wipe/);
assert.match(markup, /bcr-stinger[\s\S]*Harbor Eleven/);
console.log('feed monitor transition test passed');
