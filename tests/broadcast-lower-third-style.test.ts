// Lower-third style contract: the on-air bars must read at a distance. Figures use the heavy condensed display face,
// never the monospace face. Labels, figures and the ticker set readable sizes in the program stylesheet itself, and the
// rundown keeps a fixed height so the picture above it has a known size.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/bcr-studio-chyrons.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));

/** Declarations of every program rule whose selector names this class under the broadcast frame. */
const bodiesFor = (part: string) => rules.filter(r => r.selector.includes('.bcr-frame') && r.selector.includes(part)).map(r => r.body);

/** The font size, in rem, a rule set for this class. Read from `font` or `font-size`, the first rem value. */
const remFor = (part: string): number | null => {
  for (const body of bodiesFor(part)) {
    const font = /font(?:-size)?\s*:([^;]+)/.exec(body)?.[1];
    const size = font ? /([\d.]+)rem/.exec(font)?.[1] : undefined;
    if (size) return Number(size);
  }
  return null;
};

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

// Figures: every rule that sets them uses the display face. No rule sets the monospace face on a figure.
for (const part of ['.obr-pct', '.obr-votes', '.obr-side b', '.obr-note b', '.obr-clock i', '.obr-clock em', '.observer-ticker-crawl']) {
  const bodies = bodiesFor(part);
  ok(bodies.length > 0, `${part} has a rule in the program stylesheet`);
  ok(!bodies.some(body => body.includes('--sc-font-mono')), `${part} figures do not use the monospace face`);
  ok(bodies.some(body => body.includes('--sc-font-display')), `${part} figures use the heavy condensed display face`);
}

// Readable floors, in rem (16px = 1rem). The bars keep their footprint, so these are the floors of the set sizes.
const minimums: Record<string, number> = {
  '.obr-tag small': 0.9,
  '.obr-votes': 0.95,
  '.obr-name': 1.5,
  '.obr-pct': 2.75,
  '.obr-clock b': 0.95,
  '.observer-ticker-headline': 1.4,
  '.observer-ticker-crawl': 1.05,
};
for (const [part, min] of Object.entries(minimums)) {
  const size = remFor(part);
  ok(size !== null, `${part} sets its size in the program stylesheet`);
  ok((size ?? 0) >= min, `${part} is at least ${min}rem (it is ${size}rem)`);
}

// The lower area (rundown plus ticker) keeps the footprint the full-screen boards are sized for: at most 8rem (128px).
// A taller lower area clips the four-candidate primary board, which is not yet aware of the bars.
const heightOf = (selector: string) => {
  const rule = rules.find(r => r.selector === selector);
  const value = rule && /height\s*:\s*([\d.]+)rem/.exec(rule.body)?.[1];
  return value === undefined ? null : Number(value);
};
const rundown = heightOf('#root .bcr-frame .observer-rundown');
const ticker = heightOf('#root .bcr-frame .observer-ticker');
ok(rundown !== null && ticker !== null, 'the rundown and the ticker set fixed heights');
ok((rundown ?? 0) + (ticker ?? 0) <= 8, `the lower area stays within 8rem (it is ${(rundown ?? 0) + (ticker ?? 0)}rem)`);

console.log(`broadcast lower third style: ${checks} checks passed`);
