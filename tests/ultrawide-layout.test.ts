import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raceCss = readFileSync('src/ui/studio-boards-base.css', 'utf8');
const raceRule = raceCss.match(/#root \.mr-race \.mr-candidates\s*\{([^}]*)\}/)?.[1] ?? '';
assert.doesNotMatch(raceRule, /overflow\s*:\s*auto\b/, 'race results must not introduce a scrollbar');
assert.match(raceRule, /overflow\s*:\s*(?:visible|hidden)\b/, 'race results keep both rows in the visible broadcast area');

const governorCss = readFileSync('src/ui/governor.css', 'utf8');
assert.match(governorCss, /\.governor-heading h2\{[^}]*font-size:min\(/, 'governor title size is capped to the graphic height on ultrawide frames');
assert.match(governorCss, /\.governor-total>b\{[^}]*font-size:min\(/, 'governor count size is capped to the graphic height on ultrawide frames');
console.log('Ultrawide broadcast layout checks passed.');
