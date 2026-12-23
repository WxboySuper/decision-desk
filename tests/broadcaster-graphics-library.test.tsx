import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { activateGraphic, BroadcasterGraphicsLibrary } from '../src/ui/BroadcasterGraphicsLibrary';
import { BOARD_LABEL } from '../src/ui/broadcast-graphics-types';
import { addFeedItem, currentFeedItem, emptyAutoFeed, resolveSource } from '../src/ui/broadcaster-autofeed';
import { toggleShelfItem } from '../src/ui/broadcaster-shelf';
import type { AutoFeedSource, CueAction, ShelfItem } from '../src/ui/broadcaster-types';

const noop = () => {};
const game = new Game(generateScenario({ seed: 'BCR-BIN-1', network: 'x', playMode: 'live', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } }));
game.t = Math.min(...game.contests.filter(contest => !contest.primary).map(contest => contest.closeT)) + 1;
const board = { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup', state: 'GA' } } as const;
const item = { label: 'Georgia results', entry: board };
const pins = toggleShelfItem([], item);
assert.equal(pins[0]?.label, 'Georgia results');
assert.deepEqual(toggleShelfItem(pins, { ...item, label: 'Different label' }), [], 'the same board and state toggle off');
const shelf: ShelfItem[] = [...pins, { id: 'banner', label: 'Saved banner', entry: { kind: 'banner', spec: { tag: 'LIVE', text: 'Votes are in', tone: 'first' } } }];
const shared = { game, shelf, onTogglePin: noop };
const cue = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" onCue={noop} heldCloseT={null} />);
const feed = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="autofeed" onAddToFeed={noop} />);

const pinned = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" initialFilter="★ Pinned" onCue={noop} heldCloseT={null} />);
const lower = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" initialFilter="Lower thirds" onCue={noop} heldCloseT={null} />);
const banners = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" initialFilter="Banners" onCue={noop} heldCloseT={null} />);
const races = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" initialFilter="Races" onCue={noop} heldCloseT={null} />);
const polls = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" initialFilter="Poll closings" onCue={noop} heldCloseT={null} />);

for (const html of [cue, feed]) {
  // The primary night board is only offered during a primary season.
  const primaryOnly = ['Primary night', 'Delegate count'];
  for (const label of Object.values(BOARD_LABEL).filter(label => !primaryOnly.includes(label))) assert.ok(html.includes(`>${label}<`), `lists ${label}`);
  assert.ok(!html.includes('>Primary night<'), 'an election night does not offer the primary night board');
  assert.ok(!html.includes('>Delegate count<'), 'an election night does not offer the delegate count');
  for (const label of ['Search graphics', 'State roundup state', 'Races to watch office', 'Closest races office', 'Pickups office', 'Pin As we stand', '★ Pinned']) assert.ok(html.includes(label), label);
  assert.match(html, /aria-pressed="true">Full screen/, 'starts on Full screen');
  assert.doesNotMatch(html, /aria-pressed="[^"]+">All<|Georgia results|Race status|Banner tag|Senate balance/, 'only the active category shows its contents');
}
assert.match(pinned, /aria-label="Unpin Georgia results"[^>]*aria-pressed="true"/);
assert.ok(pinned.includes('Saved banner'));
assert.ok(lower.includes('Auto loop') && lower.includes('Senate balance'));
assert.ok(banners.includes('Banner tag') && banners.includes('Banner text') && banners.includes('Saved banner'));
assert.ok(races.includes('Race status') && races.includes('Aired calls'));
assert.ok(polls.includes('Ready replay'));
for (const label of ['Closest race', 'Latest call', 'Race that just closed']) {
  assert.ok(feed.includes(`>${label}<`), `Auto feed shows the ${label} smart slot`);
  assert.ok(!cue.includes(`>${label}<`), `Director hides the ${label} smart slot`);
}

const additions: AutoFeedSource[] = [];
activateGraphic({ mode: 'autofeed', onAddToFeed: source => additions.push(source) }, board);
assert.equal(additions.length, 1);
assert.deepEqual(additions[0], board, 'adding a board uses the Auto feed callback with the picked state');
const playing = currentFeedItem(addFeedItem(emptyAutoFeed(), additions[0]!));
assert.deepEqual(resolveSource(game, playing!.source), board.shot, 'the playlist resolves the board unchanged');

const actions: CueAction[] = [];
const allOffices = { kind: 'shot', shot: { kind: 'board', board: 'watchlist' } } as const;
const senate = { kind: 'shot', shot: { kind: 'board', board: 'watchlist', office: 'SEN' } } as const;
const officePins = toggleShelfItem(toggleShelfItem([], { label: 'Races to watch', entry: allOffices }), { label: 'Races to watch · Senate', entry: senate });
assert.equal(officePins.length, 2, 'an office is a separate pin');
activateGraphic({ mode: 'cue', game, heldCloseT: null, onCue: action => actions.push(action) }, officePins[1].entry);
assert.deepEqual(actions.shift(), senate, 'a pin readies the selected office');
activateGraphic({ mode: 'autofeed', onAddToFeed: source => additions.push(source) }, officePins[1].entry);
const senateItem = currentFeedItem(addFeedItem(emptyAutoFeed(), additions.at(-1)!));
assert.deepEqual(resolveSource(game, senateItem!.source), senate.shot, 'the auto feed keeps the board office');
const closeT = game.contests[0]!.closeT;
activateGraphic({ mode: 'cue', game, heldCloseT: closeT, onCue: action => actions.push(action) }, { kind: 'pollClosing', closeT });
assert.deepEqual(actions[0]?.kind === 'overlay' && actions[0].overlay, { kind: 'closing', closeT, mode: 'live' }, 'a pinned closing uses the current countdown mode');

// The Graphics view opens on Lower thirds; the auto feed must still be reachable there, even with an empty loop.
const loop = { available: false, ready: false, onAir: false, onReady: noop, onEdit: noop };
for (const filter of ['Lower thirds', 'Banners', 'Full screen'] as const) {
  const html = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" initialFilter={filter} onCue={noop} heldCloseT={null} autoSource={loop} />);
  assert.equal(html.match(/>Auto feed</g)?.length, 1, `${filter} offers the auto feed once`);
  assert.match(html, />Edit loop</, `${filter} can open the auto feed loop`);
}

// The auto feed can be pinned like any other graphic, and the pin readies it.
const autoPins = toggleShelfItem([], { label: 'Auto feed', entry: { kind: 'autofeed' } });
const full = { available: true, ready: false, onAir: false, onReady: noop };
const withAuto = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} mode="cue" onCue={noop} heldCloseT={null} autoSource={full} />);
assert.match(withAuto, /aria-label="Pin Auto feed"/, 'the auto feed tile has a pin button');
const pinnedAuto = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...shared} shelf={autoPins} mode="cue" initialFilter="★ Pinned" onCue={noop} heldCloseT={null} autoSource={full} />);
assert.match(pinnedAuto, /aria-label="Unpin Auto feed"/, 'a pinned auto feed is listed under Pinned');
let readied = 0;
activateGraphic({ mode: 'cue', game, heldCloseT: null, onCue: () => assert.fail('not a cue action'), onReadyAuto: () => { readied++; } }, autoPins[0]!.entry);
assert.equal(readied, 1, 'the pin readies the auto feed');

console.log('broadcaster graphics library tests passed');
