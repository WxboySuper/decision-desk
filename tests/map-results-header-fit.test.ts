import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The studio skin's #root rule wins in the app, so the height cap has to live there.
const css = readFileSync('src/ui/studio-boards-base.css', 'utf8');
assert.match(css, /#root \.mr-race \.mr-location h1 \{[^}]*font-size:\s*min\(var\(--mr-title-size\),\s*10\.5vh\)/, 'race title is capped by height on ultrawide');
console.log('Race header fit checks passed.');
