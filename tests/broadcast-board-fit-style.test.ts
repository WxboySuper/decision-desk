// Full-screen board fit contract (#58 PR 2, #94). With the lower bars on air, a board must fit the space above them:
// it leaves a band at the bottom for the banner, its page number sits in that band (not on the kicker), and its figures
// use the heavy condensed display face, never the monospace face. Read from the Studio Command board stylesheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/studio-boards-base.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const bodiesFor = (selector: string) => rules.filter(r => r.selector === selector).map(r => r.body);

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

// Figures: the board's monospace variable resolves to the display face, so every figure on air inherits it.
ok(bodiesFor('#root .bb-stage').some(body => /--sc-font-mono\s*:\s*var\(--sc-font-display\)/.test(body)), 'boards on air set the monospace variable to the display face (no monospace digits)');

// Bars on: the layout keeps a bottom band (third grid row) for the banner, so content never runs under it.
ok(bodiesFor('#root .bb-frame.bb-bars-on .bb-layout').some(body => /grid-template-rows\s*:\s*13cqh\s+minmax\(0,\s*1fr\)\s+[\d.]+cqh/.test(body)), 'with the bars on, the board keeps a bottom band for the banner');

// Bars on: the page number moves into that band, off the kicker and the header.
const floating = bodiesFor('#root .bb-frame.bb-bars-on .bb-page-floating').join(';');
ok(/top\s*:\s*auto/.test(floating) && /bottom\s*:\s*[\d.]+cqh/.test(floating), 'with the bars on, the page number sits in the bottom band, not on the header');

console.log(`broadcast board fit style: ${checks} checks passed`);
