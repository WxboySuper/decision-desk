import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.tsx', 'utf8');
const app = readFileSync('src/ui/App.tsx', 'utf8');

// Imports inside App.tsx land ahead of every stylesheet main.tsx imports after App,
// so the on-air skin must be imported by main.tsx, after the studio styles it restyles.
assert.ok(!app.includes('onair-cards.css'), 'App.tsx must not import the on-air skin');
const skin = main.indexOf("'./ui/onair-cards.css'");
assert.ok(skin > main.lastIndexOf("'./ui/studio-boards"), 'on-air skin must load after the studio board styles');
assert.ok(skin > main.lastIndexOf("'./ui/bcr-studio"), 'on-air skin must load after the studio styles');
console.log('onair css order: ok');
