// Turn recap layout contract: the recap card scrolls when the "biggest new vote drops" table is long (1440x900 and
// shorter screens). The footer with "Continue to turn N" must stay visible at the bottom of the card, so the primary
// action is never hidden below the fold. Styles come from the program stylesheet the dialog uses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/ui/sc-dialogs.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));

const footerRules = rules.filter((r) => /\.turnmodal\b/.test(r.selector) && /\.mfoot\b/.test(r.selector));
assert.ok(footerRules.length > 0, 'the turn recap footer has a rule under .turnmodal');

const sticky = footerRules.some((r) => /position\s*:\s*sticky/.test(r.body) && /(^|[;\s])bottom\s*:\s*0(px)?\s*[;]?/.test(r.body));
assert.ok(sticky, 'the recap footer is sticky to the bottom of the scrolling card (position: sticky; bottom: 0)');

const opaque = footerRules.some((r) => /position\s*:\s*sticky/.test(r.body) && /background(-color)?\s*:/.test(r.body));
assert.ok(opaque, 'the sticky recap footer has its own background, so scrolled text does not show through the button');

// A sticky footer stops at the card's 24px bottom padding, so the scrolled table showed through under it.
const covers = footerRules.some((r) => /box-shadow\s*:\s*0 24px 0 var\(--sc-surface\)/.test(r.body));
assert.ok(covers, 'the recap footer also covers the card padding below it');

console.log('turn recap footer: 4 checks passed');
