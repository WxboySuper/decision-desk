import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ShortcutCheatSheet } from '../src/ui/BroadcasterShortcuts';
import { modeShortcuts } from '../src/ui/ShortcutHelp';

const keys = (mode: Parameters<typeof modeShortcuts>[0], room = false) => modeShortcuts(mode, room)[0].rows.map(row => row.key);
assert.deepEqual(keys('live'), ['Space', '→', '1–9', 'N', 'V', 'Ctrl/⌘ + S', 'Esc', '?']);
assert.deepEqual(keys('turn', true), ['Space / Enter', 'V', 'Esc', '?']);
assert.deepEqual(keys('viewer'), ['Space', '1–9', 'V', 'Ctrl/⌘ + S', 'Esc', '?']);
assert.deepEqual(keys('primary'), ['V', 'Ctrl/⌘ + S', 'Esc', '?']);
const html = renderToStaticMarkup(createElement(ShortcutCheatSheet, { open: true, onClose: () => {}, rows: modeShortcuts('viewer') }));
assert.match(html, /Keyboard shortcuts/);
assert.match(html, /Playback speed/);
assert.doesNotMatch(html, /Next returns/);
console.log('keyboard shortcuts: ok');
