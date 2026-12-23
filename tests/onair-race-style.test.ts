// On-air race view style contract. Figures on air use the display face, never the monospace face; the call and
// projection screens fill with the broadcast field instead of black; and no desk control is shown on the program.
// Read from the on-air stylesheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/onair-race.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const bodies = (selector: string) => rules.filter(r => r.selector.split(',').map(s => s.trim()).includes(selector)).map(r => r.body).join(';');

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

ok(/--sc-font-mono\s*:\s*var\(--sc-font-display\)/.test(bodies('#root .bcr-stage')), 'on air, every figure that reads the mono token uses the display face');
ok(!/font(?:-family)?\s*:[^;]*var\(--sc-font-mono\)/.test(css), 'no on-air race rule sets a figure in the monospace face');

const hidden = bodies('#root .bcr-stage button');
ok(/display\s*:\s*none\s*!important/.test(hidden), 'no button is shown on the program stage');
ok(/display\s*:\s*none\s*!important/.test(bodies('#root .bcr-stage .call-graphic-controls')), 'the call graphic controls never show on air');
ok(/display\s*:\s*none\s*!important/.test(bodies('#root .bcr-stage .mr-map-tools')), 'the map tools never show on air');

const screen = bodies('#root .bcr-stage .call-graphic-screen');
ok(/var\(--sc-broadcast-field\)/.test(screen) && !/var\(--sc-canvas\)/.test(screen), 'the call screen margins take the broadcast field, not black');
ok(/var\(--sc-broadcast-field\)/.test(bodies('#root .bcr-stage .pres-projection-screen')), 'the projection screen margins take the broadcast field, not black');

ok(/flex\s*:\s*1\s*1\s*0/.test(bodies('#root .bcr-stage .bc-map-results .mr-candidates > .mr-candidate')), 'candidate cards share the panel height, so no empty band under them');

console.log(`on-air race style: ${checks} checks passed`);
