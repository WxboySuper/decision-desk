import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raceCss = readFileSync('src/ui/map-results.css', 'utf8');
const raceRule = raceCss.match(/\.mr-race \.mr-candidates\s*\{([^}]*)\}/)?.[1] ?? '';
assert.doesNotMatch(raceRule, /overflow\s*:\s*auto\b/, 'race results must not introduce a scrollbar');
assert.match(raceRule, /overflow\s*:\s*(?:visible|hidden)\b/, 'race results keep both rows in the visible broadcast area');
const candidateCss = readFileSync('src/ui/studio-boards-base.css', 'utf8');
const candidateRule = candidateCss.match(/#root \.mr-race \.mr-candidate,\s*#root \.mr-race \.mr-has-others \.mr-candidate:first-child,\s*#root \.mr-race \.mr-has-others \.mr-candidate:nth-child\(2\)\s*\{([^}]*)\}/)?.[1] ?? '';
assert.match(candidateRule, /flex:\s*1 1 0/, 'race cards share the scoreboard height');
assert.match(candidateRule, /min-height:\s*0/, 'race cards can shrink to fit ultrawide height');

const governorCss = readFileSync('src/ui/governor.css', 'utf8');
assert.match(governorCss, /\.governor-heading h2\{[^}]*font:[^;]*min\(/, 'governor title size is capped to the graphic height on ultrawide frames');
assert.match(governorCss, /\.governor-total>b\{[^}]*font:[^;]*min\(/, 'governor count size is capped to the graphic height on ultrawide frames');
console.log('Ultrawide broadcast layout checks passed.');


