// On-air primary graphics style contract. The primary race view, the state and nomination projections, the retraction and
// the night opener must fit the 1600x900 program picture: nothing scrolls, nothing is cut off, no empty band is left,
// no figure uses the monospace face, and no desk control shows. Read from the on-air primary stylesheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/onair-primary.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const main = readFileSync(fileURLToPath(new URL('../src/main.tsx', import.meta.url)), 'utf8');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const bodies = (fragment: string) => rules.filter(r => r.selector.includes(fragment)).map(r => r.body).join(';');

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

ok(/onair-primary\.css/.test(main), 'the on-air primary stylesheet is loaded by the app');
ok(!/--sc-font-mono\s*:/.test(css) || /--sc-font-mono\s*:\s*var\(--sc-font-display\)/.test(css), 'the on-air primary sheet never swaps the mono token for a monospace face');
ok(!rules.some(r => /font(?:-family)?\s*:[^;]*var\(--sc-font-mono\)/.test(r.body)), 'no on-air primary rule sets a figure in the monospace face');

// Scrolling: the on-air boards never scroll; the desk's scrolling panels are not used on air.
ok(!rules.some(r => /overflow(?:-y)?\s*:\s*(auto|scroll)/.test(r.body)), 'no on-air primary panel scrolls');
ok(/overflow\s*:\s*hidden/.test(bodies('#root .bcr-stage .primary-delegate-projection-results')), 'the delegate standings do not scroll on air');

// Race view: the candidate name line is sized to its card, so the surname is not cut in half (#primary-race-statewide).
ok(/line-height\s*:\s*0?\.9[0-9]?/.test(bodies('.primary-bc-name strong')), 'the candidate surname line fits inside its card');
ok(/min-height\s*:\s*0/.test(bodies('.primary-bc-candidate')), 'race-view candidate cards may shrink to the panel');

// Projections: the candidate cards share the panel, with no fixed 10cqw minimum that runs off the picture (#overlay-primary-state).
ok(/min-height\s*:\s*0/.test(bodies('.primary-map-results .mr-candidates > .mr-candidate')), 'projection candidate cards shrink to the panel');
ok(/max-height\s*:\s*none/.test(bodies('.primary-map-results .mr-candidates > .mr-candidate')), 'projection candidate cards drop the race card cap');

// Retraction: the banner, the results and the sentence each get their own row, so nothing is cut at top or bottom (#overlay-primary-retraction).
const retraction = bodies('#root .bcr-stage .primary-retraction');
ok(/display\s*:\s*grid/.test(retraction) && /grid-template-rows\s*:\s*auto\s+minmax\(0,\s*1fr\)\s+auto/.test(retraction), 'the retraction stacks banner, results and sentence in fixed rows');
ok(/position\s*:\s*absolute/.test(bodies('.primary-nomination-projection')), 'the projections fill the picture instead of centring past its edges');

// Delegate standings: every candidate row shares the board height, so the list fits and does not run off the screen (#overlay-nomination).
const cards = bodies('.primary-delegate-cards');
ok(/grid-template-rows\s*:\s*repeat\(var\(--field-count/.test(cards), 'the delegate rows share the board height');
ok(/minmax\(0,\s*1fr\)/.test(cards), 'the delegate rows can shrink to fit');

// Night opener: the columns fill the picture; the row cap that centred a short list is gone on air (#overlay-night).
ok(/max-height\s*:\s*none/.test(bodies('#root .bcr-stage .primary-night-open .pno-party ol')), 'the night opener lists fill their columns');
ok(/width\s*:\s*100%/.test(bodies('.primary-night-open')), 'the night opener fills the picture width');

// No desk control on air: the call-graphic footer (Replay, Show results, Return, Continue) is hidden for every primary graphic.
ok(/display\s*:\s*none\s*!important/.test(bodies('.call-graphic-controls')), 'call graphic controls are hidden on air');

console.log(`on-air primary style: ${checks} checks passed`);
