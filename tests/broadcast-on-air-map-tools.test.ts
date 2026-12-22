import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// The on-air map frame shows no desk controls: no "← National results", map or tiles switch, or
// President / Senate / House switcher. Checked on the source that builds the frame, since static markup
// omits the map (see broadcast-on-air-controls for the same limit).

const broadcast = readFileSync('src/ui/Broadcast.tsx', 'utf8');
const mapResults = readFileSync('src/ui/MapResults.tsx', 'utf8');

assert.ok(broadcast.includes('modes={clean ? null : modeSwitcher}'), 'on air the mode switcher (President, Senate, House) is not drawn');
assert.ok(/\{clean \? null : <div className="mr-map-tools">/.test(mapResults), 'on air the map tools (← National results and the map or tiles switch) are not drawn');
console.log('broadcast on-air map tools: 2 checks passed');
