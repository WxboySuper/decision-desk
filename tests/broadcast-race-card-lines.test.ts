// Race card overlap contract. Each candidate is one line (name, bar, share), so a bar can never run into the next
// name, and the header kicker stays on one line. Read from the Studio Command board stylesheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/studio-boards-base.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const bodies = (selector: string) => rules.filter(r => r.selector.split(',').map(s => s.trim()).includes(selector)).map(r => r.body).join(';');

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const meter = bodies('#root .bb-race-row .bb-candidate .bb-meter');
ok(/grid-area\s*:\s*1\s*\/\s*2/.test(meter), 'the vote bar sits between the name and the share, on their line');
ok(/grid-area\s*:\s*1\s*\/\s*1/.test(bodies('#root .bb-race-row .bb-candidate > b')), 'the name is first on the line');
ok(/grid-area\s*:\s*1\s*\/\s*3/.test(bodies('#root .bb-race-row .bb-candidate > span')), 'the share is last on the line');
ok(/min-height\s*:\s*0/.test(bodies('#root .bb-race-list')), 'the card list shrinks to the space above the banner');
ok(/white-space\s*:\s*nowrap/.test(bodies('#root .bb-kicker')), 'the header kicker never leaves a word on its own line');

console.log(`broadcast race card lines: ${checks} checks passed`);
