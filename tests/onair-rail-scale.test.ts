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

// The watch-only screen is not a .bcr-frame: its toolbar, name bar and ticker must fit a small window too.
assert.match(css, /\.studio-app\.observer-app:not\(\.bcr-frame\)\s*\{[^}]*min-height:\s*0/, 'the watch screen never grows taller than the window');
assert.match(css, /\.observer-bar \.desk-timeline\s*\{[^}]*flex-wrap:\s*wrap/, 'the watch toolbar wraps instead of scrolling sideways');
assert.match(css, /> :is\(\.observer-main:not\(:has\(\.observer-explore-body\)\), \.observer-rundown, \.observer-ticker\)\s*\{\s*zoom:/, 'the watch picture scales with the window');
assert.match(css, /> :is\(\.observer-rundown, \.observer-ticker\)\s*\{\s*flex-shrink:\s*0/, 'the name bar is never squeezed');
assert.match(css, /\.obr-clock\s*\{[^}]*white-space:\s*nowrap/, 'the poll-closing time stays on one line');
assert.match(css, /body:has\(\.studio-app\.observer-app\) \.du-root\s*\{[^}]*top:/, 'the updates button stays off the ticker');
assert.match(css, /\.observer-main > \.observer-explore-body\s*\{[^}]*align-self:\s*stretch/, 'Explore fills the screen, so its map is visible');
assert.match(css, /\.mr-race\s*\{\s*grid-template-rows:\s*max\(17%,\s*7cqw\)/, 'the state name is not cut on a wide, short watch screen');

// Boards with no band of their own squeeze back above the banner stack, further for each banner, and only while one is up (#95).
const cards = readFileSync('src/ui/onair-cards.css', 'utf8');
const squeeze = [...cards.matchAll(/:has\(> \.observer-chyron \.observer-chyron-banner[^\n]*?> \.bcr-layer:not\(:has\(\.bb-frame,[^\n]*?> :first-child \{ transform: scale\(([\d.]+)\)/g)].map(m => Number(m[1]));
assert.deepEqual(squeeze, [0.91, 0.845, 0.78], 'one, two and three banners each get their own room');
console.log('onair banner room: ok');
