import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const css = readFileSync(fileURLToPath(new URL('../src/ui/observer.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
assert.match(css, /\.observer-closing-frame\s*\{[^}]*width\s*:\s*100%[^}]*height\s*:\s*100%[^}]*aspect-ratio\s*:\s*auto/s, 'viewer closing artwork fills the output area without preserving a crop ratio');
console.log('observer closing fit: 1 check passed');
