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

// Readable sizes, in rem (16px = 1rem).
const minimums: Record<string, number> = {
  '.obr-tag small': 1.2,
  '.obr-votes': 1.2,
  '.obr-name': 2,
  '.obr-pct': 4,
  '.obr-clock b': 1.2,
  '.observer-ticker-headline': 1.6,
  '.observer-ticker-crawl': 1.3,
};
for (const [part, min] of Object.entries(minimums)) {
  const size = remFor(part);
  ok(size !== null, `${part} sets its size in the program stylesheet`);
  ok((size ?? 0) >= min, `${part} is at least ${min}rem (it is ${size}rem)`);
}

// The rundown has a fixed, taller height than the old 4.3rem strip.
const rundownHeight = rules.find(r => r.selector.includes('.bcr-frame') && r.selector.endsWith('.observer-rundown'));
const height = rundownHeight && /height\s*:\s*([\d.]+)rem/.exec(rundownHeight.body)?.[1];
ok(height !== undefined && Number(height) >= 8, `the rundown is at least 8rem tall (it is ${height ?? 'unset'}rem)`);

console.log(`broadcast lower third style: ${checks} checks passed`);
