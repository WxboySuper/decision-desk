import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const css = readFileSync(fileURLToPath(new URL('../src/ui/call-graphic.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
assert.match(css, /\.call-graphic-screen \.bc-stage\.bc-clean\s*\{[^}]*width\s*:\s*100%[^}]*height\s*:\s*100%[^}]*aspect-ratio\s*:\s*auto/s, 'call picture fills the available output area at wide and laptop ratios');
console.log('call graphic fit: 1 check passed');
