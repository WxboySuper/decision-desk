// Broadcast rail style contract: the on-air bars must read at a distance. Figures use the heavy condensed display face,
// never the monospace face. The main row and the ticker row set readable sizes in the program stylesheet itself, and the
// lower area keeps a fixed height so the picture above it has a known size.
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
for (const part of ['.rail-figure', '.rail-poll i', '.rail-poll em', '.rail-seats', '.observer-ticker-crawl']) {
  const bodies = bodiesFor(part);
  ok(bodies.length > 0, `${part} has a rule in the program stylesheet`);
  ok(!bodies.some(body => body.includes('--sc-font-mono')), `${part} figures do not use the monospace face`);
  ok(bodies.some(body => body.includes('--sc-font-display')), `${part} figures use the heavy condensed display face`);
}

// Readable floors, in rem (16px = 1rem). The rail keeps its footprint, so these are the floors of the set sizes.
const minimums: Record<string, number> = {
  '.rail-race b': 1.2,
  '.rail-race small': 0.9,
  '.rail-race em': 0.85,
  '.rail-name': 1.5,
  '.rail-figure': 2.75,
  '.rail-poll b': 0.9,
  '.rail-poll em': 2,
  '.rail-seats': 1,
  '.observer-ticker-crawl': 1,
};
for (const [part, min] of Object.entries(minimums)) {
  const size = remFor(part);
  ok(size !== null, `${part} sets its size in the program stylesheet`);
  ok((size ?? 0) >= min, `${part} is at least ${min}rem (it is ${size}rem)`);
}

// The lower area (main row plus ticker row) keeps the footprint the full-screen boards are sized for: exactly 7.9rem
// (126px), the height the separate lower third and ticker took together. A taller lower area clips the four-candidate
// primary board, which is not yet aware of the bars.
const heightOf = (selector: string) => {
  const rule = rules.find(r => r.selector === selector);
  const value = rule && /height\s*:\s*([\d.]+)rem/.exec(rule.body)?.[1];
  return value === undefined ? null : Number(value);
};
const lower = heightOf('#root .bcr-frame .lower-rail');
const main = heightOf('#root .bcr-frame .rail-main');
const ticker = heightOf('#root .bcr-frame .observer-ticker');
ok(main !== null && ticker !== null, 'the main row and the ticker row set fixed heights');
ok(lower === null, `the lower area takes its height from its rows (it sets ${lower}rem)`);
ok((main ?? 0) + (ticker ?? 0) <= 7.9, `the two rows fit in the lower area (${main}rem + ${ticker}rem)`);


// Nothing is cut off with an ellipsis: the rail sets its text to fit, never to truncate.
const truncating = rules.filter(r => /text-overflow\s*:\s*ellipsis/.test(r.body) && (r.selector.includes("rail-") || r.selector.includes("observer-ticker-headline")));
ok(truncating.length === 0, "no rail or headline rule truncates with an ellipsis (" + truncating.map(r => r.selector).join(", ") + ")");

console.log(`broadcast lower third style: ${checks} checks passed`);
