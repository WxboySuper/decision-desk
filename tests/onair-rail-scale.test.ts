// The lower bar is sized in rem, so in a small window the candidate blocks ran out of room. It must scale with the picture.
import { readFileSync } from 'node:fs';
import assert from 'node:assert';

const css = readFileSync('src/ui/onair-polish.css', 'utf8');
assert.match(css, /\.bcr-frame\s*\{\s*container-type:\s*inline-size/, 'the frame is the sizing reference');
assert.match(css, /\.lower-rail, \.observer-chyron\)\s*\{\s*zoom:\s*min\(1,\s*tan\(atan2\(100cqw,\s*1440px\)\)\)/, 'the lower bar scales down with a narrow picture');
assert.match(css, /\.observer-batch-card, \.primary-delegates, \.primary-retraction\)\s*\{\s*zoom/, 'fixed-size cards scale down with a narrow picture');
assert.match(css, /\.bcr-night-finale\s*\{\s*zoom:\s*min\(1,\s*tan\(atan2\(100cqw,\s*1600px\)\)\)/, 'the finale scales from its 1600px design');
assert.match(css, /nth-child\(4\)\) \.mr-projected-banner\s*\{[^}]*justify-self:\s*end/, 'the winner tag leaves the figure clear in a crowded field');
assert.match(css, /\.ec-flip \.ec-content > \.ec-candidate \.ec-portrait\s*\{\s*width:\s*12cqw/, 'the pickup candidate block fits under the headline');
console.log('onair rail scale: ok');
assert.match(css, /\.primary-map-frame > \.house-district-map\s*\{[^}]*position:\s*absolute/, 'the district map stays above the primary calendar');
assert.match(css, /\.state-call-intro::before,\s*#root \.bcr-frame \.state-call-intro::after\s*\{[^}]*width:\s*auto[^}]*height:\s*2\.3%/, 'the intro keeps its top and bottom colour bars, not a grey stub');
