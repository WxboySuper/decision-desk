import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The Prep view's disabled fields (scenario seed, station name, dropdowns) must read in both themes.
// Their rule must take its colours from the theme tokens. A hard-coded dark-set colour on a light
// field is what made the text nearly invisible in light mode.
const css = readFileSync(new URL('../src/ui/bcr-prep-view.css', import.meta.url), 'utf8');
const rule = css.match(/\.bpr-night\s+:is\(input,select\):disabled\s*\{([^}]*)\}/);
assert.ok(rule, 'the Prep view has a disabled-field rule');
const body = rule[1];

const hardColour = body.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [];
assert.deepEqual(hardColour, [], `the disabled-field rule uses no hard-coded colours (found ${hardColour.join(', ')})`);
assert.match(body, /color:\s*var\(--sc-text-secondary\)/, 'disabled text takes the secondary text token');
assert.match(body, /-webkit-text-fill-color:\s*var\(--sc-text-secondary\)/, 'disabled text fill follows the same token');

console.log('control room disabled fields: 3 checks passed');
