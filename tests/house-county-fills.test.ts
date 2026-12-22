import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Not-yet-reporting counties use the same dark fill on the statewide map and the House county map.

const statewide = readFileSync('src/ui/bcr-studio-maps.css', 'utf8').match(/\.bcr-frame \.geomap\.geomap-broadcast path\[fill="#67717f"\] \{\s*fill:\s*([^;]+?)\s*!important/);
assert.ok(statewide, 'the statewide map has a dark fill for unreporting counties');
const house = readFileSync('src/ui/house-county-results.css', 'utf8').match(/\.bc-map-results \.house-county-view\{[^}]*--house-county-unavailable:\s*([^;}]+)/);
assert.ok(house, 'the House county map sets its unreporting fill');
assert.equal(house[1].trim(), statewide[1].trim(), 'the House county map uses the statewide dark fill for unreporting counties');

console.log('house county fills: 2 checks passed');
