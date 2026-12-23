// Race card fit contract (#97 review). A race title always shows whole: a desk mark or watch tag never takes its
// width. The tag stacks under the title in its own line, and the title wraps instead of being squeezed to nothing.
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

// The title cell stacks its tag under the title: a single column, not the title-and-tag pair the broadcast sheet uses.
const titleWithTag = bodiesFor('.bb-race-title:has(.bb-watch-tag)');
ok(/grid-template-columns\s*:\s*minmax\(0,\s*1fr\)\s*;/.test(titleWithTag) && !/auto/.test(titleWithTag.match(/grid-template-columns\s*:[^;]*/)?.[0] ?? ''), 'a race title with a desk mark or tag stacks in one column, not beside the tag');

// The title wraps rather than being cut off: no nowrap or ellipsis on the title itself.
const titleBody = bodiesFor('#root .bb-race-title');
ok(!/white-space\s*:\s*nowrap/.test(titleBody) && !/text-overflow\s*:\s*ellipsis/.test(titleBody), 'race titles wrap instead of truncating');

// The title cell can shrink in the row grid (min-width 0), so a long tag cannot push it to nothing.
ok(/min-width\s*:\s*0/.test(bodiesFor('#root .bb-race-row .bb-race-title')) || /min-width\s*:\s*0/.test(titleWithTag), 'the title cell can shrink in the row');

console.log(`broadcast race card fit style: ${checks} checks passed`);
