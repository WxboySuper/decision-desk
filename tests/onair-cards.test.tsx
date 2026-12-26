import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { ObserverBatchCard } from '../src/ui/ObserverBatchCard';

// On-air cards (#95): the races-called card shows no desk control, the banner stack only takes
// board room while it is up, and every figure uses the display face instead of monospace.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const css = readFileSync(fileURLToPath(new URL('../src/ui/onair-cards.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const bodiesFor = (fragment: string) => rules.filter(r => r.selector.includes(fragment)).map(r => r.body);

// No monospace figures on air: the only monospace assignment maps it to the display face.
const monoRules = rules.filter(r => /--sc-font-mono\s*:/.test(r.body));
ok(monoRules.length === 1, `only the event card sets the monospace variable (${monoRules.length})`);
ok(/--sc-font-mono\s*:\s*var\(--sc-font-display\)/.test(monoRules[0]?.body ?? ''), 'event card figures inherit the display face');
ok(!rules.some(r => /font(?:-family)?\s*:\s*[^;]*--sc-font-mono/.test(r.body)), 'no card rule sets the monospace face');

// Party blocks are solid party fills with white figures.
ok(bodiesFor('.ec-versus .ec-candidate').some(body => /background/.test(body) && /--ec-party/.test(body)), 'candidate blocks carry the party fill');
ok(bodiesFor('.ec-split-halves section').some(body => /background/.test(body) && /--ec-party/.test(body)), 'split-ticket blocks carry the party fill');
ok(bodiesFor('.ec-versus .ec-candidate').some(body => /color\s*:\s*#fff/.test(body)), 'candidate blocks use white ink');

// The banner stack reserves board room only while 2 or 3 banners are up (single banner fits the base band).
ok(bodiesFor('.observer-chyron-banner:nth-child(2)').some(body => /grid-template-rows/.test(body)), 'two banners grow the board band');
ok(bodiesFor('.observer-chyron-banner:nth-child(3)').some(body => /grid-template-rows/.test(body)), 'three banners grow the board band');
ok(!rules.some(r => /chyron/.test(r.selector) && /display\s*:\s*none/.test(r.body)), 'the banner is never hidden on air');

// Poll-closing labels stay readable from a distance.
const officeSizes = bodiesFor('.poll-closing-state-list p').map(body => Number(/font-size\s*:\s*([\d.]+)cqw/.exec(body)?.[1] ?? 0));
ok(officeSizes.some(size => size >= 1.3), `poll-closing office labels are at least 1.3cqw (${officeSizes.join(', ')})`);

// The on-air batch card has no clickable desk control; the modal copy keeps its Continue button.
const game = new Game(generateScenario({
  seed: 'ONAIR-CARDS', network: 'Test', modes: { pres: true, sen: true, hou: true }, assist: 'analyst', playMode: 'live', turnMinutes: 10,
} as never));
const ids = game.contests.slice(0, 3).map(contest => contest.id);
ok(renderToStaticMarkup(<ObserverBatchCard game={game} contestIds={ids} station="Test" embedded />) === '', 'a batch with no standing calls airs no card');
for (const id of ids) game.calls.set(id, { contestId: id, cand: 0, t: game.t, pctIn: 0, verdict: 'pending', points: 0 });
const onAir = renderToStaticMarkup(<ObserverBatchCard game={game} contestIds={ids} station="Test" embedded onDone={() => {}} />);
ok(onAir.includes('races called'), 'the on-air batch card renders its races');
ok(!onAir.includes('Continue'), 'the on-air batch card shows no Continue button');
ok(!onAir.includes('<button'), 'the on-air batch card has no clickable control at all');
const desk = renderToStaticMarkup(<ObserverBatchCard game={game} contestIds={ids} station="Test" onDone={() => {}} />);
ok(desk.includes('Continue'), 'the desk batch dialog keeps its Continue button');

console.log(`onair cards: ${checks} checks passed`);
