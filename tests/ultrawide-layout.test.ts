import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raceCss = readFileSync('src/ui/studio-boards-base.css', 'utf8');
assert.match(raceCss, /\.mr-candidates:not\(\.mr-has-others\) \.mr-candidate\s*\{\s*flex:\s*1 1 0;\s*min-height:\s*0;/, 'two race cards share the scoreboard height');
assert.match(raceCss, /\.mr-race \.mr-candidates\s*\{[^}]*overflow:\s*auto/, 'longer fields can still be scrolled');
assert.match(raceCss, /min-height:\s*7\.6cqw/, 'longer fields keep readable rows');

const governorCss = readFileSync('src/ui/governor.css', 'utf8');
assert.match(governorCss, /\.governor-heading h2\{[^}]*font:[^;]*min\(/, 'governor title size is capped to the graphic height on ultrawide frames');
assert.match(governorCss, /\.governor-total>b\{[^}]*font:[^;]*min\(/, 'governor count size is capped to the graphic height on ultrawide frames');
console.log('Ultrawide broadcast layout checks passed.');


