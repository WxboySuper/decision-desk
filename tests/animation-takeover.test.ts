import { readFileSync } from 'node:fs';
import { fitFrame } from '../src/ui/fit-frame';

let checks = 0;
const ok = (value: boolean, message: string) => { checks++; if (!value) throw new Error(message); };
const viewer = readFileSync('src/ui/observer.css', 'utf8');
const program = readFileSync('src/ui/broadcaster.css', 'utf8');
for (const layer of ['.call-graphic', '.observer-leadin', '.observer-batch', '.observer-closing', '.primary-night-open-layer', '.ec-card']) {
  ok(new RegExp(`\\.observer-app:not\\(\\.bcr-frame\\) :is\\([^)]*\\${layer}[^)]*\\)\\{position:fixed;inset:var\\(--obs-top,0\\) 0 0 0;`).test(viewer), `viewer ${layer} fills the output, not the app header`);
  ok(program.includes(`:has(`) && program.split('\n').filter(line => line.startsWith('#root .bcr-frame:has(') || line.startsWith('.bcr-frame:has(')).every(line => line.includes(layer)), `program ${layer} drops the bottom bar`);
}
ok(viewer.includes('.observer-wipe{position:fixed;top:var(--obs-top,0);'), 'the transition wipe stays under the app header');
ok(readFileSync('src/ui/ObserverShell.tsx', 'utf8').includes('useOutputTop(appRef)'), 'the viewer measures where its output starts');
for (const [w, h] of [[1280, 720], [1920, 1200], [2560, 700], [700, 1200], [320, 200]] as const) {
  const fit = fitFrame(w, h);
  ok(fit.width / fit.height === 16 / 9, `${w}x${h} keeps a 16:9 canvas`);
  ok(fit.width * fit.scale <= w + 0.01 && fit.height * fit.scale <= h + 0.01, `${w}x${h} letterboxes, never crops`);
}
for (const file of ['BroadcasterDesk.tsx', 'BroadcastOutput.tsx']) ok(!/<Fit [^>]*fill/.test(readFileSync(`src/ui/${file}`, 'utf8')), `${file}: no output stretches the canvas`);
// A see-through backdrop lets the bottom bar show through the whole animation.
for (const [file, rule] of [['onair-cards.css', '#root .bcr-frame .observer-batch {'], ['studio-boards-base.css', '#root .observer-batch {'], ['bcr-studio-chyrons.css', '.bcr-frame .observer-batch {']]) {
  ok(readFileSync(`src/ui/${file}`, 'utf8').includes(`${rule} background: var(--sc-canvas); }`), `${file}: the races-called card covers the picture behind it`);
}
console.log(`animation takeover: ${checks} checks passed`);
// The studio chyrons style the rail with #root specificity, so the rule that hides it has to carry it too.
ok(/^#root \.bcr-frame:has\(.*\) > :is\(\.lower-rail, \.observer-chyron\)\{display:none\}/m.test(program), 'program hides the bottom bar over the studio styles');
