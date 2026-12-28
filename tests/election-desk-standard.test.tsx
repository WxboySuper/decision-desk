// Election desk standard look (PR 2): the pill tabs' keyboard rule, their markup, and that the desk's top bar keeps
// every control in both play modes. Static markup only; the Controls and Game menus open on click, so their items are
// checked through the same TopBar code path in the smoke test and in the screenshots.
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Ctx } from '../src/ui/store';
import { TopBar } from '../src/ui/TopBar';
import { AppTopBar, CallDock, nextPillTabId, PillTabs, type PillTab } from '../src/ui/kit/components';

const noop = () => {};
const tabs: PillTab<'a' | 'b' | 'c'>[] = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C', count: 2 }];

// 1. Arrow keys, Home and End move the selection the way the ARIA tab pattern asks; other keys do nothing.
assert.equal(nextPillTabId(tabs, 'a', 'ArrowRight'), 'b');
assert.equal(nextPillTabId(tabs, 'c', 'ArrowRight'), 'a', 'Right wraps from the last tab to the first');
assert.equal(nextPillTabId(tabs, 'a', 'ArrowLeft'), 'c', 'Left wraps from the first tab to the last');
assert.equal(nextPillTabId(tabs, 'b', 'Home'), 'a');
assert.equal(nextPillTabId(tabs, 'a', 'End'), 'c');
assert.equal(nextPillTabId(tabs, 'b', 'Enter'), null, 'other keys are left to the page');
assert.equal(nextPillTabId(tabs, 'x' as 'a', 'ArrowRight'), null, 'a value that is not a tab moves nothing');
assert.equal(nextPillTabId([], 'a', 'ArrowRight'), null);

// 2. Markup: real tabs, the selected one marked and in the Tab order, the others reached with arrow keys.
const tabMarkup = renderToStaticMarkup(createElement(PillTabs, { label: 'Main views', tabs, value: 'b', onChange: noop }));
assert.match(tabMarkup, /role="tablist"/);
assert.equal((tabMarkup.match(/role="tab"/g) ?? []).length, 3);
assert.match(tabMarkup, /data-tab-id="b"[^>]*aria-selected="true"[^>]*tabindex="0"|data-tab-id="b"[^>]*tabindex="0"[^>]*aria-selected="true"/);
assert.match(tabMarkup, /data-tab-id="a"[^>]*tabindex="-1"/);
assert.match(tabMarkup, /<span class="kit-pill-tab-count">2<\/span>/, 'a count shows in its tab');
// When the value matches no tab, the first one stays reachable.
const orphanMarkup = renderToStaticMarkup(createElement(PillTabs, { label: 'Main views', tabs, value: 'x' as 'a', onChange: noop }));
assert.match(orphanMarkup, /data-tab-id="a"[^>]*tabindex="0"/);

// 3. The top bar is a kit header, and hides with the attribute in full screen.
const bar = renderToStaticMarkup(createElement(AppTopBar, { label: 'Decision Desk', className: 'election-topbar', hidden: true, start: 'brand', middle: 'middle', end: 'end' }));
assert.match(bar, /<header[^>]*class="kit-topbar election-topbar"[^>]*hidden=""/);
const dock = renderToStaticMarkup(createElement(CallDock, { label: 'On the board', children: 'calls' }));
assert.match(dock, /kit-call-dock-label">On the board</);
assert.match(dock, /kit-call-dock-body">calls</);

// 4. The desk's top bar keeps its controls. Turn mode: next turn and skip. Live mode: play, speed and next returns.
const ctx = { game: null as unknown as Game, selected: null, select: noop, view: 'broadcast' as const, setView: noop, openReport: noop, openSaves: noop, openHelp: noop, mp: null };
function topBar(playMode: 'turn' | 'live') {
  const game = new Game(generateScenario({ seed: 'DESKPR2', modes: { pres: true, sen: true, hou: true }, network: 'T', assist: 'rookie', playMode, turnMinutes: 2 }));
  return renderToStaticMarkup(createElement(Ctx.Provider, { value: { ...ctx, game } }, createElement(TopBar, { game, onNew: noop })));
}
const turn = topBar('turn');
for (const label of ['DECISION DESK', 'Next turn', 'Skip to next vote', 'Controls', 'Game', 'POINTS', 'Dark mode', 'Keyboard shortcuts']) {
  assert.ok(turn.includes(label), `turn mode top bar shows "${label}"`);
}
assert.ok(turn.includes('aria-label="Decision Desk"'), 'the header keeps its landmark label');
assert.ok(!turn.includes('Next returns'), 'turn mode has no next-returns button');

const live = topBar('live');
for (const label of ['Play', 'Simulation speed', 'Next returns', 'Controls', 'Game', 'POINTS']) {
  assert.ok(live.includes(label), `live mode top bar shows "${label}"`);
}
assert.ok(!live.includes('Next turn'), 'live mode has no next-turn button');
assert.ok(!live.includes('Skip to next vote'), 'live mode has no skip-to-vote button');

console.log('election desk standard: ok');
