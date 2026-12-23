import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/map-results.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rule = css.match(/\.bc-map-results \.mr-location h1\s*\{([^}]*)\}/)?.[1] ?? '';
assert.match(rule, /font-size\s*:\s*min\(var\(--mr-title-size,[^)]*\),\s*5\.2cqw\)/,
  'the House/state heading stays below the ultrawide header band height');
const raceRule = css.match(/\.mr-race \.mr-location h1\s*\{([^}]*)\}/)?.[1] ?? '';
assert.match(raceRule, /font-size\s*:\s*min\(var\(--mr-title-size\),\s*5\.2cqw\)/,
  'the race-specific heading rule keeps the same band height cap');

console.log('map results header fit: 2 checks passed');
