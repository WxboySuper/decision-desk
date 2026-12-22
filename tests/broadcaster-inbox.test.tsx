import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { CueAction, FeedItem } from '../src/ui/broadcaster-types';
import type { NightEvent } from '../src/ui/broadcast-graphics-types';
import { BroadcasterInbox, deskFlagActions, inboxActions, type InboxEntry } from '../src/ui/BroadcasterInbox';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const game = new Game(generateScenario({ seed: 'BCR-INBOX-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const contest = game.contests.find(c => c.kind === 'SEN') ?? game.contests[0];
const house = game.contests.find(c => c.kind === 'HOU')!;
const call: FeedItem = { id: 'feed:call', t: 120, status: 'new', kind: 'call', contestId: house.id, cand: 0, tier: 'HOU', first: true, confidence: .95 };
const retraction: FeedItem = { id: 'feed:retraction', t: 110, status: 'new', kind: 'retraction', contestId: contest.id, cand: 0, tier: 'SEN', pulled: true };
const closing: FeedItem = { id: 'feed:closing', t: 100, status: 'new', kind: 'closing', closeT: 180, states: [] };
const rival: FeedItem = { id: 'feed:rival', t: 90, status: 'new', kind: 'rival', contestId: contest.id, cand: 0, network: 'North News', tier: 'SEN' };
const tooClose: FeedItem = { id: 'feed:close', t: 80, status: 'new', kind: 'tooClose', contestId: contest.id, tier: 'SEN' };
const event: NightEvent = { id: 'event:flip', t: 70, kind: 'flip', headline: 'REPUBLICAN PICKUP', detail: 'A seat changes hands.', contestId: contest.id, state: contest.state };
const vote: NightEvent = { id: 'event:vote', t: 60, kind: 'voteDrop', headline: 'VOTE DROP', detail: 'A large batch of votes arrived.', contestId: contest.id };
const deskFlag: NightEvent = { id: 'event:flag', t: 130, kind: 'deskFlag', headline: 'DESK FLAGS · SENATE', detail: 'The model projects a different winner.', contestId: contest.id, flag: 'flip' };
const entries: InboxEntry[] = [
  { id: call.id, t: call.t, channel: 'desk', read: false, done: false, feed: call },
  { id: retraction.id, t: retraction.t, channel: 'desk', read: false, done: false, feed: retraction },
  { id: closing.id, t: closing.t, channel: 'polls', read: true, done: false, feed: closing },
  { id: rival.id, t: rival.t, channel: 'rivals', read: false, done: false, feed: rival },
  { id: tooClose.id, t: tooClose.t, channel: 'rivals', read: false, done: false, feed: tooClose },
  { id: event.id, t: event.t, channel: 'events', read: true, done: false, event },
  { id: vote.id, t: vote.t, channel: 'votes', read: true, done: false, event: vote },
  { id: deskFlag.id, t: deskFlag.t, channel: 'desk', read: false, done: false, event: deskFlag },
  { id: 'done-call', t: 50, channel: 'desk', read: true, done: true, feed: { ...call, id: 'done-call', status: 'aired', method: 'graphic' } },
];
const noop = () => {};
const render = (props: Partial<React.ComponentProps<typeof BroadcasterInbox>> = {}) => renderToStaticMarkup(<BroadcasterInbox game={game} year={2024} station="Harbor Eleven" entries={entries} onRead={noop} onCue={noop} onSkip={noop} onPin={noop} onCutRace={noop} {...props} />);

const markup = render({ heldCloseT: closing.closeT });
ok(['All', 'Desk', 'Events', 'Votes', 'Rivals', 'Polls'].every(label => markup.includes(`>${label} <span`)), 'all channel tabs render with unread counts');
ok(markup.includes('All <span>5</span>') && markup.includes('Desk <span>3</span>') && markup.includes('Rivals <span>2</span>'), 'tabs show the unread count for each stream');
ok(markup.includes('Mark all read') && markup.includes('Unread only'), 'read controls render');
ok(markup.includes('Ready projection') && markup.includes('Ready crawl line') && markup.includes('Ready lower third') && markup.includes('Ready race') && markup.includes('Pin race') && markup.includes('Skip'), 'new calls offer their fitting graphics and controls');
ok(!markup.includes('Ready projection (alert card first)'), 'House calls offer the projection without a separate alert card option');
ok(markup.includes('Ready correction') && markup.includes('crawl only'), 'pulled calls offer correction and crawl');
ok(markup.includes('Ready countdown (polls close at :00)') && markup.includes('Ready Just closed board'), 'held closings offer a live countdown and the closing board');
ok(render().includes('Ready preview'), 'an upcoming closing offers a clock-neutral preview');
ok(markup.includes('Ready banner') && markup.includes('Dismiss'), 'rival and too-close items offer alert actions');
ok(markup.includes('Ready card') && markup.includes('Ready state roundup') && markup.includes('REPUBLICAN PICKUP'), 'night events offer event graphics and state boards');
ok(markup.includes('BATCH') || markup.includes('Ready N as one card'), 'House calls offer batch cueing');
const doneRow = markup.match(/<li class="bix-entry[^\"]*is-done[^\"]*"[\s\S]*?<\/li>/)?.[0] ?? '';
ok(doneRow.includes('Aired') && !doneRow.includes('bix-actions'), 'done items show an outcome without actions');

const flagRow = markup.split('</li>').find(row => row.includes(deskFlag.headline)) ?? '';
ok(flagRow.includes('bix-chip-desk') && flagRow.includes(deskFlag.detail), 'desk flags carry the Desk chip and the desk reason');
ok(flagRow.includes('class="bix-primary">Ready race') && !flagRow.includes('Ready card'), 'the flag primary button readies the race');
ok(['Ready lower third', 'Pin race', 'Cut to race', 'Ready Races to watch board'].every(label => flagRow.includes(label)), 'a desk flag offers all its secondary actions');
const cued: CueAction[] = [];
const pinned: string[] = [];
const cut: string[] = [];
const callbacks = {
  onCue: (action: CueAction) => cued.push(action),
  onPin: (id: string) => pinned.push(id),
  onCutRace: (id: string) => cut.push(id),
};
deskFlagActions(contest.id, false, callbacks).forEach(action => action.run());
assert.deepEqual(cued, [
  { kind: 'shot', shot: { kind: 'race', contestId: contest.id } },
  { kind: 'lowerThird', spec: { kind: 'race', contestId: contest.id } },
  { kind: 'shot', shot: { kind: 'board', board: 'watchlist' } },
]); checks++;
assert.deepEqual([pinned, cut], [[contest.id], [contest.id]]); checks++;
ok(deskFlagActions(contest.id, true, callbacks).map(action => action.label).join() === 'Ready race', 'a compact flag shows the ready action');

const compact = render({ compact: true, limit: 2 });
ok(compact.includes('bix-compact') && compact.includes('Ready race') && compact.includes('Ready projection'), 'compact mode shows primary buttons');
ok((compact.match(/class="bix-entry/g) ?? []).length === 2, 'compact mode respects the item limit');
ok(!/>Cue[ <]|>Cued</.test(markup), 'no visible text says Cue');
// Every call (House included) readies the projection by default.
ok(inboxActions({ id: call.id, t: call.t, channel: 'desk', read: false, done: false, feed: call }, { game, onCue: () => {}, onSkip: () => {}, heldCloseT: null }).find(a => a.primary)?.label === 'Ready projection', 'a House call defaults to its projection, not a banner');
// A closing that passed before it was run stays available as a replay pin without being labelled missed.
const missedClosing: InboxEntry = { id: 'missed-closing', t: -20, channel: 'polls', read: false, done: true, feed: { ...closing, id: 'missed-closing', closeT: -10, status: 'missed' } };
const missedMarkup = render({ entries: [missedClosing] });
ok(missedMarkup.includes('Ready replay'), 'a passed closing still offers the replay pin');
ok(!/>missed</.test(missedMarkup) && missedMarkup.includes('bix-outcome">Replay<'), 'a passed closing is offered as a replay, not labelled missed');
// A closing the director played through at its hold is handled, not a pinned replay prompt (#173).
const playedThrough: InboxEntry = { id: 'played-closing', t: -20, channel: 'polls', read: true, done: true, feed: { ...closing, id: 'played-closing', closeT: -10, status: 'skipped' } };
ok(inboxActions(playedThrough, { game, onCue: noop, onSkip: noop, heldCloseT: null }).length === 0, 'a played-through closing offers no replay action');
const playedMarkup = render({ entries: [playedThrough] });
ok(!playedMarkup.includes('Ready replay') && !playedMarkup.includes('bix-outcome">Replay<'), 'a played-through closing has no replay prompt or Replay label');
// Issue #159: the poll-close alert is stamped at the poll close time, not the 6:59 countdown minute.
const closeAlert: InboxEntry = { id: 'close-alert', t: 60 - 5 / 60, channel: 'polls', read: false, done: false, feed: { id: 'close-alert', t: 60 - 5 / 60, status: 'new', kind: 'closing', closeT: 60, states: [] } };
const closeMarkup = render({ entries: [closeAlert], year: 2028 });
const closeRow = closeMarkup.split('</li>').find(row => row.includes('close-alert') || row.includes('Polls close at 7:00 PM')) ?? closeMarkup;
ok(closeRow.includes('<time>7:00 PM</time>') && !closeRow.includes('<time>6:59 PM</time>'),
  'a poll-close alert is timestamped at the 7:00 PM close, not the 6:59 countdown');
// The inbox is rebuilt on every view switch, so "Unread only" has to be remembered outside it.
{
  const before = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (key: string) => key === 'decision-desk:broadcaster:unread-only' ? 'on' : null, setItem: () => {} };
  ok(/<input type="checkbox" checked=""\/>Unread only/.test(render()), 'a remembered "Unread only" comes back checked');
  (globalThis as { localStorage?: unknown }).localStorage = before;
}

console.log(`broadcaster inbox tests passed (${checks} checks)`);
