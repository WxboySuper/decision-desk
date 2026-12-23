// Race card fit contract (#97 review). A race title always shows whole: a desk mark or watch tag never takes its
// width. The mark takes only leftover room on the title line, and the title wraps instead of being squeezed to nothing.
// Read from the Studio Command board stylesheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/studio-boards-base.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const bodiesFor = (selector: string) => rules.filter(r => r.selector.includes(selector)).map(r => r.body).join(';');

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

// The desk mark sits after the title and only takes leftover room (flex basis 0), so it cannot squeeze the title.
const titleWithTag = bodiesFor('.bb-race-title:has(.bb-watch-tag)');
ok(/display\s*:\s*flex/.test(titleWithTag), 'a race title with a desk mark lays out on one line');
ok(/flex\s*:\s*1 1 0\s*;/.test(bodiesFor('#root .bb-race-title .bb-watch-tag')), 'the desk mark only takes the room the title leaves');

// The title wraps rather than being cut off: no nowrap or ellipsis on the title itself.
const titleBody = rules.filter(r => /\.bb-race-title( > b)?$/.test(r.selector)).map(r => r.body).join(';');
ok(!/white-space\s*:\s*nowrap/.test(titleBody) && !/text-overflow\s*:\s*ellipsis/.test(titleBody), 'race titles wrap instead of truncating');

// The title cell can shrink in the row grid (min-width 0), so a long tag cannot push it to nothing.
ok(/min-width\s*:\s*0/.test(bodiesFor('#root .bb-race-row .bb-race-title')) || /min-width\s*:\s*0/.test(titleWithTag), 'the title cell can shrink in the row');

console.log(`broadcast race card fit style: ${checks} checks passed`);
