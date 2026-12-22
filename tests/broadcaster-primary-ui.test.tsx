import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { BroadcasterInbox, inboxActions, inboxHeadline, type InboxEntry } from '../src/ui/BroadcasterInbox';
import { BroadcasterPrep } from '../src/ui/BroadcasterPrep';
import { BroadcasterGraphicsLibrary } from '../src/ui/BroadcasterGraphicsLibrary';
import { BroadcasterDesk } from '../src/ui/BroadcasterDesk';
import { primaryNights } from '../src/ui/primary-schedule';
import { delegateCountLabel } from '../src/ui/broadcaster-cue';
import { shelfLabel } from '../src/ui/broadcaster-shelf';
import type { CueAction, FeedItem } from '../src/ui/broadcaster-types';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

const game = CycleGame.start({ seed: 'BCR-UI', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, modes: { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {} }).primary;
ok(game.contests.some(c => c.primary), 'built game is a primary season');

const nights = primaryNights(game);
ok(nights.length > 0, 'primary calendar has nights');
const firstNight = nights[0]!;

// Prep shows the primary calendar instead of the empty general-election watch lists.
const prepHtml = renderToStaticMarkup(<BroadcasterPrep
  game={game} deskWatch={[]} shelf={[]} onShelf={noop}
  autoFeed={{ items: [], index: 0, seq: 1 }} onAddToFeed={noop} onOpenAutoFeed={noop}
  onToggleWatch={noop} live={false} onGoLive={noop}
/>);
ok(prepHtml.includes('Primary calendar'), 'prep shows the primary calendar');
ok(prepHtml.includes(firstNight.date), 'prep calendar lists the first night date');
ok(prepHtml.includes(`${firstNight.states.length} state`), 'prep calendar shows the states count');
ok(prepHtml.includes(firstNight.states.join(', ')), 'prep calendar names the states');
ok(prepHtml.includes('Tonight'), 'prep calendar marks tonight');
const calendarText = prepHtml.match(/<ul class="bpr-calendar-list">([\s\S]*?)<\/ul>/)?.[1]?.replace(/<[^>]+>/g, '') ?? '';
ok(calendarText.includes(`${firstNight.date} · ${firstNight.states.length} ${firstNight.states.length === 1 ? 'state' : 'states'}`),
  'prep calendar separates the date from the state count');
ok(prepHtml.includes('Delegate count'), 'prep offers the delegate count shot');
ok(prepHtml.includes('Delegate count · Democratic') && prepHtml.includes('Delegate count · Republican'), 'prep offers one delegate count per party');

// Inbox shows night and nomination items with their ready actions.
const nightFeed: FeedItem = { id: `night:${firstNight.date}`, t: 10, status: 'new', kind: 'night', date: firstNight.date, openT: firstNight.closeT - 30, closeT: firstNight.closeT };
const candidate = game.scenario.cycleSeason!.rosters.D[0]!;
const nominationFeed: FeedItem = { id: 'nominee:D', t: 20, status: 'new', kind: 'nomination', party: 'D', index: 0 };
const nightEntry: InboxEntry = { id: nightFeed.id, t: nightFeed.t, channel: 'polls', read: false, done: false, feed: nightFeed };
const nominationEntry: InboxEntry = { id: nominationFeed.id, t: nominationFeed.t, channel: 'desk', read: false, done: false, feed: nominationFeed };
ok(inboxHeadline(nightEntry, game, 2028) === `Primary night · ${firstNight.date}`, 'night headline names the date');
ok(inboxHeadline(nominationEntry, game, 2028) === `${candidate.name} clinches the Democratic nomination`, 'nomination headline names the candidate and party');

const skipped: string[] = [];
const cued: CueAction[] = [];
const inboxProps = { game, onCue: (action: CueAction) => { cued.push(action); }, onSkip: (ids: string[]) => { skipped.push(...ids); }, heldCloseT: null };
const nightActions = inboxActions(nightEntry, inboxProps);
ok(nightActions.find(a => a.primary)?.label === 'Ready night card', 'night item offers the night card');
nightActions.find(a => a.primary)?.run();
assert.deepEqual(cued.at(-1), { kind: 'overlay', overlay: { kind: 'night', date: firstNight.date, feedId: nightFeed.id }, label: `Night card · ${firstNight.date}` }); checks++;
const nominationActions = inboxActions(nominationEntry, inboxProps);
ok(nominationActions.find(a => a.primary)?.label === 'Ready nomination graphic', 'nomination item offers the nomination graphic');
nominationActions.find(a => a.primary)?.run();
assert.deepEqual(cued.at(-1), { kind: 'overlay', overlay: { kind: 'nomination', party: 'D', index: 0, feedId: nominationFeed.id }, label: 'Nomination · Democratic' }); checks++;
nightActions.find(a => a.label === 'Skip')?.run();
nominationActions.find(a => a.label === 'Skip')?.run();
assert.deepEqual(skipped, [nightFeed.id, nominationFeed.id]); checks++;
ok(inboxActions({ ...nightEntry, feed: { ...nightFeed, status: 'missed' } }, inboxProps).length === 0, 'a missed night card has no actions');

const inboxHtml = renderToStaticMarkup(<BroadcasterInbox
  game={game} year={2028} station="Test" entries={[nightEntry, nominationEntry]}
  onRead={noop} onCue={noop} onSkip={noop}
/>);
ok(inboxHtml.includes(`Primary night · ${firstNight.date}`), 'inbox renders the night headline');
ok(inboxHtml.includes(firstNight.states.join(', ')), 'inbox renders the night states as detail');
ok(inboxHtml.includes('Ready night card'), 'inbox renders the night card action');
ok(inboxHtml.includes(`${candidate.name} clinches the Democratic nomination`), 'inbox renders the nomination headline');
ok(inboxHtml.includes('Ready nomination graphic'), 'inbox renders the nomination action');
ok(inboxHtml.includes('Skip'), 'inbox items are skippable');

// Shelf and cue labels for the delegate shot go through the caller label callback.
ok(shelfLabel({ kind: 'shot', shot: { kind: 'primary', view: 'delegates' } }, () => '') === 'Delegate count', 'shelf label falls back to Delegate count');
ok(shelfLabel({ kind: 'shot', shot: { kind: 'primary', view: 'delegates', party: 'R' } }, shot => shot.kind === 'primary' ? delegateCountLabel(shot.party) : '') === 'Delegate count · Republican', 'shelf label uses the caller callback for a party delegate shot');

// Graphics library swaps chamber and balance entries for delegate shots in a primary game.
const libProps = { game, shelf: [], onTogglePin: noop };
const fullScreenHtml = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...libProps} mode="cue" onCue={noop} heldCloseT={null} />);
ok(fullScreenHtml.includes('Delegate count') && fullScreenHtml.includes('Delegate count · Democratic') && fullScreenHtml.includes('Delegate count · Republican'), 'full screen offers delegate counts for both parties and each party');
const firstContest = game.contests.find(c => c.primary) ?? game.contests[0]!;
const lowerHtml = renderToStaticMarkup(<BroadcasterGraphicsLibrary {...libProps} mode="cue" initialFilter="Lower thirds" onCue={noop} heldCloseT={null} program={{ kind: 'race', contestId: firstContest.id }} />);
ok(lowerHtml.includes('Delegate count'), 'lower thirds list offers the delegate shot instead of balances');
ok(!lowerHtml.includes('President balance') && !lowerHtml.includes('Senate balance'), 'lower thirds list has no balance entries in a primary game');
ok(lowerHtml.includes('Race on air'), 'race on air lower third still shows for a primary contest');

// Issue #158: every primary call card, graphic and pitch names its party so both parties' primaries stay distinct.
const demPres = game.contests.find(contest => contest.kind === 'PRES' && contest.primary?.cycle?.party === 'D'
  && game.contests.some(other => other.kind === 'PRES' && other.state === contest.state && other.primary?.cycle?.party === 'R'))!;
const repPres = game.contests.find(contest => contest.kind === 'PRES' && contest.state === demPres.state && contest.primary?.cycle?.party === 'R')!;
const presCall = (contest: typeof demPres, id: string): FeedItem => ({ id, t: 100, status: 'new', kind: 'call', contestId: contest.id, cand: 0, tier: 'PRES', first: true, confidence: .99 });
const demCall = presCall(demPres, 'call-dem');
const repCall = presCall(repPres, 'call-rep');
const demEntry: InboxEntry = { id: demCall.id, t: demCall.t, channel: 'desk', read: false, done: false, feed: demCall };
const repEntry: InboxEntry = { id: repCall.id, t: repCall.t, channel: 'desk', read: false, done: false, feed: repCall };
const demHeadline = inboxHeadline(demEntry, game, 2028);
const repHeadline = inboxHeadline(repEntry, game, 2028);
ok(demHeadline !== repHeadline && /DEMOCRATIC/.test(demHeadline) && /REPUBLICAN/.test(repHeadline),
  'primary call cards name their party instead of showing two identical PRESIDENT cards');
const demCues: CueAction[] = [];
const repCues: CueAction[] = [];
inboxActions(demEntry, { game, onCue: action => demCues.push(action), onSkip: noop, heldCloseT: null }).find(action => action.label === 'Ready projection')?.run();
inboxActions(repEntry, { game, onCue: action => repCues.push(action), onSkip: noop, heldCloseT: null }).find(action => action.label === 'Ready projection')?.run();
ok(demCues[0]?.kind === 'overlay' && repCues[0]?.kind === 'overlay'
  && demCues[0].label.includes('DEMOCRATIC') && repCues[0].label.includes('REPUBLICAN'),
  'primary projection action and pitch labels name the party');
const partyInboxHtml = renderToStaticMarkup(<BroadcasterInbox
  game={game} year={2028} station="Test" entries={[demEntry, repEntry]}
  onRead={noop} onCue={noop} onSkip={noop}
/>);
ok(partyInboxHtml.includes('DEMOCRATIC PRIMARY') && partyInboxHtml.includes('REPUBLICAN PRIMARY')
  && partyInboxHtml.includes('PRESIDENT SOUTH CAROLINA · DEMOCRATIC PRIMARY') && partyInboxHtml.includes('PRESIDENT SOUTH CAROLINA · REPUBLICAN PRIMARY'),
  'the feed lists both primaries with distinct party labels');
const readyDesk = renderToStaticMarkup(<BroadcasterDesk game={game} onNew={noop} initialView="director"
  initialState={{
    view: 'director', live: true, holdKey: 'closings', feed: { items: [demCall, repCall], closedHeadlines: [] },
    nightEvents: [], readEntries: {}, tracker: { leaders: {}, leadChanges: {}, pctIn: {}, margins: {}, seen: [] }, deskMarks: {},
    cue: { shot: { kind: 'race', contestId: demPres.id }, lowerThird: null, banner: null, overlays: [], crawl: null, seq: 1 },
    program: { kind: 'race', contestId: repPres.id }, source: 'manual', shots: [], lt: { kind: 'auto' }, crawlAuto: true,
    crawlLines: [], bannersWritten: 0, autoFeed: { items: [], index: 0, seq: 1 }, aired: [], released: [], tooCloseSeen: [], honored: [],
  }}/>);
ok(readyDesk.includes('SHOT ·') && readyDesk.includes('DEMOCRATIC PRIMARY'),
  'readied race and pitch labels name the primary party');

// A full cycle's House primaries share a district label, so the party must be on those cards too.
const houseGame = CycleGame.start({ seed: 'BCR-UI-H', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, modes: { pres: true, sen: false, hou: true, gov: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {} }).primary;
const houseDem = houseGame.contests.find(contest => contest.kind === 'HOU' && contest.primary?.downBallotParty === 'D'
  && houseGame.contests.some(other => other.kind === 'HOU' && other.label === contest.label && other.state === contest.state && other.primary?.downBallotParty === 'R'));
ok(!!houseDem, 'cycle fixture has a House primary in both parties');
if (houseDem) {
  const houseRep = houseGame.contests.find(contest => contest.kind === 'HOU' && contest.label === houseDem.label && contest.state === houseDem.state && contest.primary?.downBallotParty === 'R')!;
  const houseHeadline = (contest: typeof houseDem, id: string) => inboxHeadline({ id, t: 100, channel: 'desk', read: false, done: false, feed: { id, t: 100, status: 'new', kind: 'call', contestId: contest.id, cand: 0, tier: 'HOU', first: false, confidence: .9 } }, houseGame, 2028);
  const dHouse = houseHeadline(houseDem, 'house-dem');
  const rHouse = houseHeadline(houseRep, 'house-rep');
  ok(dHouse !== rHouse && /DEMOCRATIC/.test(dHouse) && /REPUBLICAN/.test(rHouse), 'House primary cards name their party');
}

console.log(`broadcaster primary ui tests passed (${checks} checks)`);
