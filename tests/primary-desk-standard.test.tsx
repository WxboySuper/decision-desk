// Primary desk standard look (PR 3): the toolbar and call dock keep every control and label after the restyle, and
// every rule in the primary stylesheet is scoped to `.primary-desk` so it cannot restyle the election desk.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { defaultPrimaryOptions } from '../src/sim/primary';
import { PrimaryDecisionDock, PrimaryToolbar } from '../src/ui/PrimaryControls';

const noop = () => {};
const primary = { ...defaultPrimaryOptions(), candidates: ['Miranda', 'Payne', 'Walton'] };
const game = new Game(generateScenario({ seed: 'PRIMPR3', network: 'Decision Desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: 'live', turnMinutes: 15, primary }));

// 1. Toolbar: National map is a pressed toggle when no state is open, and the race-list and follow controls stay.
const toolbar = renderToStaticMarkup(createElement(PrimaryToolbar, { game, selected: null, select: noop, mp: null, raceList: false, showRaceList: noop }));
assert.match(toolbar, /class="kit-tabbar primary-toolbar"/);
assert.match(toolbar, /aria-pressed="true"[^>]*>National map</, 'National map is pressed with no state open');
assert.ok(toolbar.includes('Race list'), 'the race list button is still there');

// 2. Dock: the labelled call dock with its guidance and the key hint text.
const dock = renderToStaticMarkup(createElement(PrimaryDecisionDock, { game, contest: undefined, mp: null, paused: false, call: noop, analyze: noop }));
assert.match(dock, /<section class="kit-call-dock primary-call-dock" aria-label="Make a primary call">/);
assert.match(dock, /primary-decision-guidance/, 'the call guidance is shown');
assert.match(dock, /primary-decision-state/, 'the decision state is shown');

// 3. Scope: each selector in the primary stylesheet starts with `.primary-desk` (media queries wrap them).
const css = readFileSync(new URL('../src/ui/primary-desk.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const selectors = [...css.matchAll(/(^|\})\s*([^{}]+)\{/g)].map(m => m[2].trim()).filter(sel => sel && !sel.startsWith('@'));
assert.ok(selectors.length > 20, 'the stylesheet has rules');
// Split on commas that sit outside parentheses, so :is(h1, h2) stays one selector.
function topLevel(sel: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
for (const sel of selectors) {
  for (const part of topLevel(sel)) {
    assert.ok(part.startsWith('.primary-desk') || part.startsWith('#root .primary-desk'), `"${part}" is scoped to .primary-desk`);
  }
}

console.log('primary desk standard: ok');
