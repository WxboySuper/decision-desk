import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The projection card's name strip stacks the surname over the vote count. When the strip is shorter than that stack,
// the surname (which hides overflow, so flexbox may squash it) is cut off behind the votes.
const css = readFileSync(new URL('../src/ui/studio-boards-calls.css', import.meta.url), 'utf8');
const tsx = readFileSync(new URL('../src/ui/PresidentialStateResults.tsx', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const line = css.split('\n').find(l => l.startsWith(`${selector} {`));
  assert.ok(line, `missing rule ${selector}`);
  return line;
};
const num = (text: string, pattern: RegExp) => {
  const match = text.match(pattern);
  assert.ok(match, `${pattern} not found in ${text}`);
  return Number(match[1]);
};

const strip = num(rule('#root .pres-state-stat'), /height: ([\d.]+)cqw/);
const name = rule('#root .pres-state-name');
const stack = num(tsx, /fitNameCqw\(person\.last, ([\d.]+),/)
  + num(rule('#root .pres-state-name > span'), /font-size: ([\d.]+)cqw/)
  + num(name, /gap: ([\d.]+)cqw/)
  + 2 * num(name, /padding: ([\d.]+)cqw/);
assert.ok(strip >= stack, `name strip is ${strip}cqw tall but the surname and votes need ${stack.toFixed(2)}cqw`);
assert.match(rule('#root .pres-state-name strong'), /flex-shrink: 0/, 'the surname must never be squashed');
console.log('projection name strip test passed');
