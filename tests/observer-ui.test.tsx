import { renderToStaticMarkup } from 'react-dom/server';
import { Game, POLLS_COUNTDOWN_MINUTES } from '../src/sim/engine';
import { closingsAt } from '../src/ui/election-bulletins';
import { generateScenario } from '../src/sim/generate';
import { ObserverDesk } from '../src/ui/ObserverDesk';
import { ObserverPrimaryDesk } from '../src/ui/ObserverPrimaryDesk';
import { mapObserverFeedEvents, useObserverFeed } from '../src/ui/observer-hooks';
import type { PartyControls } from '../src/ui/observer-party';
import type { ObserverEvent } from '../src/sim/observer-types';
import { CycleGame } from '../src/sim/cycle-game';
import { defaultCycleOptions } from '../src/ui/CycleSetupFields';
import { RaceDetail } from '../src/ui/RaceDetail';
import { Setup } from '../src/ui/Setup';
import { Ctx } from '../src/ui/store';
import { ObserverLeadIn, leadInText } from '../src/ui/ObserverLeadIn';
import { needsLeadIn } from '../src/ui/observer-stage';
import { batchBurst, itemsFromEvents, orderBurst, rotationViews, type DirectorItem } from '../src/ui/observer-director';
import { bannerFor, ObserverChyron } from '../src/ui/ObserverChyron';
import { CallPresentationQueue } from '../src/ui/presidential-projection';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'OBS-UI-1', network: 'ignored', modes: { pres: true, sen: true, hou: false, gov: true }, assist: 'analyst', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } }));
ok(game.scenario.network === 'Harbor Eleven', 'observer graphics use the station name as the network');

ok(game.t < 0, 'an observer night opens before the first polls close');
ok(game.observerEvents(0).events.length === 0, 'nothing has happened before the opening closing');
const opening = new Game(generateScenario({ seed: 'OBS-UI-5', network: 'x', modes: { pres: true, sen: true, hou: false }, assist: 'analyst', observer: {} }));
for (let guard = 0; guard < 50 && !opening.observerEvents(0).events.some(e => e.kind === 'pollsClosing'); guard++) opening.stepNextBatch();
const [first, second] = opening.observerEvents(0).events;
ok(first?.kind === 'pollsCountdown' && Math.abs(first.t + POLLS_COUNTDOWN_MINUTES) < 1e-9 && first.closeT === 0, 'the first thing on air is the countdown, five sim seconds before 6:00 PM');
ok(second?.kind === 'pollsClosing' && second.t === 0, 'the polls close at 6:00 PM right after the countdown');
ok(closingsAt(opening, 0).length > 0, 'the countdown graphic knows which states close');

const markup = renderToStaticMarkup(<ObserverDesk game={game} onNew={noop} />);
ok(markup.includes('Harbor Eleven'), 'the station bug shows the station name');
ok(markup.includes('Broadcast') && markup.includes('Explore'), 'viewers can switch between broadcast and explore');
ok(markup.includes('--station:#0a6cff'), 'the station color themes the desk');
ok(!markup.includes('Analyze &amp; call') && !markup.includes('Calls &amp; score'), 'there is no calling UI');

const race = game.contests.find(c => c.kind === 'SEN')!;
const detail = renderToStaticMarkup(<Ctx.Provider value={{ game, mp: null, selected: race.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><RaceDetail game={game} id={race.id} /></Ctx.Provider>);
ok(!detail.includes('callbox'), 'race detail hides the call panel on observer nights');
const normal = new Game(generateScenario({ seed: 'OBS-UI-2', network: 'Test', modes: { pres: true, sen: true, hou: false }, assist: 'analyst' }));
const normalDetail = renderToStaticMarkup(<Ctx.Provider value={{ game: normal, mp: null, selected: normal.contests.find(c => c.kind === 'SEN')!.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><RaceDetail game={normal} id={normal.contests.find(c => c.kind === 'SEN')!.id} /></Ctx.Provider>);
ok(normalDetail.includes('callbox'), 'normal games still show the call panel');

const run = new Game(generateScenario({ seed: 'OBS-UI-3', network: 'x', modes: { pres: true, sen: true, hou: false }, assist: 'analyst', observer: {} }));
run.finishAll();
ok(run.contests.every(c => run.calls.has(c.id) || run.deskCallFor(c.id) === null), 'desk calls appear in game.calls so maps and tallies show them');
ok(run.contests.some(c => run.calls.has(c.id)), 'at least one desk call is mirrored into game.calls');

const setup = renderToStaticMarkup(<Setup onStart={noop} busy={false} initialTab="broadcast"/>);
ok(setup.includes('Broadcast') && setup.includes('Start broadcast'), 'setup offers watching a station broadcast');

const item = (id: string, tier: DirectorItem['tier']): DirectorItem => ({ id, kind: 'call', contestId: id, cand: 0, tier, first: false });
const order = orderBurst([item('h1', 'HOU'), item('g1', 'GOV'), item('p1', 'PRES'), item('h2', 'HOU'), item('s1', 'SEN')]).map(i => i.id);
ok(order.join() === 'p1,s1,g1,h1,h2', 'big races air first and equal tiers keep the desk order');
ok(rotationViews(game).join() === 'president,senate,governors', 'rotation covers only the chambers on the ballot');
const houses = [item('a', 'HOU'), item('b', 'HOU'), item('c', 'HOU')];
ok(batchBurst(houses, 'each').length === 3, 'every-call mode keeps one graphic per race');
const batched = batchBurst([item('s', 'SEN'), ...houses], 'batch');
ok(batched.length === 2 && batched[0].kind === 'call' && batched[1].kind === 'batch' && batched[1].kind === 'batch' && (batched[1] as Extract<DirectorItem, { kind: 'batch' }>).contestIds.join() === 'a,b,c', 'batch mode folds simultaneous House calls into one card and leaves big races alone');
ok(batchBurst([item('s', 'SEN'), item('a', 'HOU')], 'batch').length === 2, 'a single House call is never batched');
ok(markup.includes('observer-ticker') && markup.includes('Batch minor calls'), 'the ticker and the call-mode setting are on the desk');

const night = new Game(generateScenario({ seed: 'OBS-UI-4', network: 'x', modes: { pres: true, sen: true, hou: true }, assist: 'analyst', observer: {} }));
const queue = new CallPresentationQueue(night);
// Walk the night the way the broadcast does: poll the desk's events after every step.
const items: DirectorItem[] = [];
const events: ReturnType<Game['observerEvents']>['events'] = [];
for (let guard = 0; !night.isFinished() && guard < 20000; guard++) {
  night.stepNextBatch();
  const fresh = night.observerEvents().events;
  events.push(...fresh);
  items.push(...itemsFromEvents(fresh, queue, closeT => closingsAt(night, closeT)));
}
const tail = night.observerEvents().events;
events.push(...tail); items.push(...itemsFromEvents(tail, queue, closeT => closingsAt(night, closeT)));
ok(items.filter(i => i.kind === 'call').length === events.filter(e => e.kind === 'deskCall').length, 'every desk call becomes an on-air item');
ok(items.filter(i => i.kind === 'closing').length === events.filter(e => e.kind === 'pollsCountdown').length && items.some(i => i.kind === 'closing'), 'every polls-closing countdown becomes an on-air item');
ok(items.find(i => i.kind === 'closing')?.id === events.find(e => e.kind === 'pollsCountdown')?.id, 'the opening countdown airs first');
ok(items.filter(i => i.kind === 'closing').length === events.filter(e => e.kind === 'pollsCountdown').length && items.some(i => i.kind === 'closing'), 'every polls-closing countdown becomes an on-air item');
ok(items.find(i => i.kind === 'closing')?.id === events.find(e => e.kind === 'pollsCountdown')?.id, 'the opening countdown airs first');
ok(items.filter(i => i.kind === 'retraction').length === events.filter(e => e.kind === 'deskRetraction').length, 'every retraction becomes an on-air item');
ok(items.filter(i => i.kind === 'president').length <= 2 + items.filter(i => i.kind === 'retraction').length && items.filter(i => i.kind === 'president').every(i => i.tier === 'PRES'), 'a presidential call item only follows a presidential race');

const chyron = renderToStaticMarkup(<ObserverChyron banners={[bannerFor('x', 'FIRST TO CALL', 'Harbor Eleven PROJECTS: test', 'first', Date.now() + 60_000)]} />);
ok(chyron.includes('FIRST TO CALL') && chyron.includes('Harbor Eleven PROJECTS'), 'banners show their tag and text');
ok(renderToStaticMarkup(<ObserverChyron banners={[bannerFor('y', 'OLD', 'expired', 'rival', Date.now() - 20_000)]} />) === '', 'expired banners disappear');

const callItem: DirectorItem = { id: 'c1', kind: 'call', contestId: game.contests.find(c => c.kind === 'SEN')!.id, cand: 0, tier: 'SEN', first: false };
ok(!needsLeadIn(item('s', 'SEN')) && !needsLeadIn(item('p', 'PRES')) && !needsLeadIn(item('g', 'GOV')) && !needsLeadIn(item('h', 'HOU')), 'individual calls go straight into their projection animations');
ok(needsLeadIn({ ...callItem, kind: 'retraction' }) && needsLeadIn({ id: 'b', kind: 'batch', contestIds: ['a', 'b'], tier: 'HOU' }), 'corrections and House batches keep the alert card');
ok(!needsLeadIn({ id: 'p', kind: 'closing', closeT: 0, states: [], tier: 'PRES' }), 'the polls-closing graphic has its own intro');
const sen = game.byId.get(callItem.contestId as string)!;
const lead = leadInText(game, callItem, 'Harbor Eleven');
ok(lead.headline.includes('SENATE') && lead.kicker.includes('HARBOR ELEVEN') || lead.kicker.includes('Harbor Eleven'), 'the alert card names the race and the station');
ok(!lead.headline.includes(sen.cands[0].last.toUpperCase()) && !lead.kicker.includes(sen.cands[0].last), 'the alert card never reveals the winner');
ok(renderToStaticMarkup(<ObserverLeadIn game={game} item={callItem} station="Harbor Eleven" onDone={() => {}} />).includes('observer-leadin-band'), 'the alert card renders');

// Watch-party play button labels match across general and primary observer desks for host and non-host viewers.
const primaryCycle = CycleGame.start({
  seed: 'OBS-PRIMARY-PARTY',
  cycle: defaultCycleOptions(),
  modes: { pres: true, sen: false, hou: false },
  network: 'ignored',
  assist: 'analyst',
  playMode: 'turn',
  turnMinutes: 10,
  observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } },
});
const makeParty = (overrides: Partial<PartyControls>): PartyControls => ({
  isHost: false,
  playing: true,
  speedIdx: 0,
  votes: null,
  viewers: 4,
  targetT: () => 0,
  setPlaying: noop,
  setSpeed: noop,
  hold: noop,
  release: noop,
  ...overrides,
});

const viewerPlaying = makeParty({ isHost: false, playing: true, votes: { playing: false, count: 1, needed: 2 }, viewers: 4 });
const generalViewerPlaying = renderToStaticMarkup(<ObserverDesk game={game} onNew={noop} party={viewerPlaying} />);
const primaryViewerPlaying = renderToStaticMarkup(<ObserverPrimaryDesk game={primaryCycle.primary} onNew={noop} room={viewerPlaying} />);
for (const [label, html] of [['general', generalViewerPlaying], ['primary', primaryViewerPlaying]] as const) {
  ok(html.includes('Ⅱ Vote to pause'), `${label} observer shows Vote to pause for non-host playing`);
  ok(html.includes('1/2 voted to pause'), `${label} observer shows open pause vote count`);
  ok(html.includes('👥 4'), `${label} observer shows viewer count`);
  ok(html.includes('Only the host sets the speed'), `${label} observer locks speed selector for non-host`);
}

const viewerPaused = makeParty({ isHost: false, playing: false, votes: { playing: true, count: 2, needed: 3 }, viewers: 5 });
const generalViewerPaused = renderToStaticMarkup(<ObserverDesk game={game} onNew={noop} party={viewerPaused} />);
const primaryViewerPaused = renderToStaticMarkup(<ObserverPrimaryDesk game={primaryCycle.primary} onNew={noop} room={viewerPaused} />);
for (const [label, html] of [['general', generalViewerPaused], ['primary', primaryViewerPaused]] as const) {
  ok(html.includes('▶ Vote to resume'), `${label} observer shows Vote to resume for non-host paused`);
  ok(html.includes('2/3 voted to resume'), `${label} observer shows open resume vote count`);
}

const hostPlaying = makeParty({ isHost: true, playing: true, viewers: 3 });
const hostPaused = makeParty({ isHost: true, playing: false, viewers: 3 });
ok(renderToStaticMarkup(<ObserverPrimaryDesk game={primaryCycle.primary} onNew={noop} room={hostPlaying} />).includes('Ⅱ Pause'), 'primary observer host sees Pause when playing');
ok(renderToStaticMarkup(<ObserverPrimaryDesk game={primaryCycle.primary} onNew={noop} room={hostPaused} />).includes('▶ Play'), 'primary observer host sees Play when paused');

// Shared event-to-ticker and chyron banner mapping pipeline.
const sampleEvents: ObserverEvent[] = [
  { id: 'e-first', t: 10, kind: 'deskCall', contestId: sen.id, cand: 0, tier: 'SEN', first: true, confidence: 0.99 },
  { id: 'e-second', t: 12, kind: 'deskCall', contestId: sen.id, cand: 0, tier: 'SEN', first: false, confidence: 0.99 },
  { id: 'e-rival', t: 14, kind: 'rivalCall', contestId: sen.id, cand: 1, network: 'Rival News', tier: 'SEN' },
  { id: 'e-close', t: 16, kind: 'raceTooClose', contestId: sen.id, tier: 'SEN' },
];
const mapped = mapObserverFeedEvents(game, sampleEvents, 'Harbor Eleven', 1_000);
ok(mapped.items.length === 4, 'every ticker-producing observer event maps to a ticker item');
ok(mapped.banners.length === 3, 'only first deskCall, rivalCall, and raceTooClose produce chyron banners');
ok(mapped.banners[0].tag === 'FIRST TO CALL' && mapped.banners[0].tone === 'first' && mapped.banners[0].id === 'e-first', 'first deskCall maps to FIRST TO CALL banner');
ok(mapped.banners[1].tag === 'RIVAL CALL' && mapped.banners[1].tone === 'rival' && mapped.banners[1].id === 'e-rival', 'rivalCall maps to RIVAL CALL banner');
ok(mapped.banners[2].tag === 'TOO CLOSE' && mapped.banners[2].tone === 'close' && mapped.banners[2].id === 'e-close', 'raceTooClose maps to TOO CLOSE banner');
function FeedProbe() {
  const feed = useObserverFeed(game, 'Harbor Eleven');
  return <span>{feed.recent.length}:{feed.banners.length}:{typeof feed.pushEvents}</span>;
}
ok(renderToStaticMarkup(<FeedProbe />) === '<span>0:0:function</span>', 'useObserverFeed initializes empty feed state and pushEvents callback');

console.log(`observer ui tests passed (${checks} checks)`);
