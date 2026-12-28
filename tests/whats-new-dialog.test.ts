import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The What's new link sits in the start screen footer (9px, spaced-out text).
// The dialog must be portalled to <body> so it does not inherit that.
const source = readFileSync(new URL('../src/ui/WhatsNew.tsx', import.meta.url), 'utf8');
assert.match(source, /createPortal\([\s\S]*document\.body/, "What's new dialog must render into document.body");
console.log('whats-new-dialog: ok');
