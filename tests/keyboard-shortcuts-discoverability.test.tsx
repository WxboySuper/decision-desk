import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ShortcutCheatSheet } from '../src/ui/BroadcasterShortcuts';

const html = renderToStaticMarkup(createElement(ShortcutCheatSheet, {
  open: true,
  onClose: () => {},
  keymap: { playPause: 'Space' } as never,
  groups: [{ title: 'Playback', rows: [{ label: 'Play or pause', key: 'Space' }, { label: 'Playback speed', key: '1–9' }] }],
}));
assert.match(html, /Keyboard shortcuts/);
assert.match(html, /Play or pause/);
assert.match(html, /Playback speed/);
assert.match(html, /<kbd[^>]*>Space<\/kbd>/);
assert.doesNotMatch(html, /TAKE everything/);
