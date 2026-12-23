import { readFileSync } from 'node:fs';
import { fitFrame } from '../src/ui/fit-frame';

let checks = 0;
const ok = (value: boolean, message: string) => { checks++; if (!value) throw new Error(message); };
const viewer = readFileSync('src/ui/observer.css', 'utf8');
const program = readFileSync('src/ui/broadcaster.css', 'utf8');
for (const layer of ['.call-graphic', '.observer-leadin', '.observer-batch', '.observer-closing', '.primary-night-open-layer', '.ec-card']) {
  ok(new RegExp(`\\.observer-app:not\\(\\.bcr-frame\\) :is\\([^)]*\\${layer}[^)]*\\)\\{position:fixed;inset:0`).test(viewer), `viewer ${layer} covers the screen`);
  ok(program.includes(`:has(`) && program.split('\n').filter(line => line.startsWith('#root .bcr-frame:has(') || line.startsWith('.bcr-frame:has(')).every(line => line.includes(layer)), `program ${layer} drops the bottom bar`);
}
for (const [w, h] of [[1280, 720], [1920, 1200], [2560, 1440], [1000, 1000]] as const) {
  const fit = fitFrame(w, h, true);
  ok(Math.abs(fit.width * fit.scale - w) < 0.01 && Math.abs(fit.height * fit.scale - h) < 0.01, `output ${w}x${h} has no margins`);
}
ok(fitFrame(1920, 1200).height === 900, 'the normal picture stays 16:9');
console.log(`animation takeover: ${checks} checks passed`);
// The studio chyrons style the rail with #root specificity, so the rule that hides it has to carry it too.
ok(/^#root \.bcr-frame:has\(.*\) > :is\(\.lower-rail, \.observer-chyron\)\{display:none\}/m.test(program), 'program hides the bottom bar over the studio styles');
