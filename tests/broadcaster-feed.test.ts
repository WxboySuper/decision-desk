import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import * as feedModule from '../src/ui/broadcaster-feed';
import { applyEvents, emptyFeed, expireClosings, markAired, markSkipped, pending, pendingCalls, recap, shouldHold } from '../src/ui/broadcaster-feed';
import type { FeedState, FeedItem } from '../src/ui/broadcaster-types';
import type { ObserverEvent } from '../src/sim/observer-types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const makeGame = (seed: string, reckless = false) => new Game(generateScenario({ seed, network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: { reckless } }));

let discovered = new Set<string>();
let observed = emptyFeed();
let nonRecklessRetraction = false;
for (const seed of ['BCR-FEED-1', 'BCR-FEED-2', 'BCR-FEED-3', 'BCR-FEED-4']) {
  const game = makeGame(seed, seed !== 'BCR-FEED-1');
  for (let guard = 0; !game.isFinished() && guard < 20000; guard++) {
    game.stepNextBatch();
    const events = game.observerEvents().events;
    for (const event of events) { discovered.add(event.kind); if (seed === 'BCR-FEED-1' && event.kind === 'deskRetraction') nonRecklessRetraction = true; }
    observed = applyEvents(observed, events, game, 'Test Desk');
    if (seed !== 'BCR-FEED-1') observed = markAired(observed, events.filter(event => event.kind === 'deskCall').map(event => event.id), 'auto', game.t);
  }
}
for (const kind of ['deskCall', 'deskRetraction', 'pollsCountdown', 'pollsClosing']) ok(discovered.has(kind), `seed run finds ${kind}`);
ok(!discovered.has('rivalCall') && !discovered.has('raceTooClose'), 'a broadcast never has rival networks');
ok(observed.items.some(item => item.kind === 'retraction' && item.pulled), 'reckless desk can retract an aired call');
const game = makeGame('BCR-FEED-1');
const sourceCall = observed.items.find((item): item is Extract<FeedItem, { kind: 'call' }> => item.kind === 'call')!;
const retract: ObserverEvent = { id: 'test-retract', t: sourceCall.t + 1, kind: 'deskRetraction', contestId: sourceCall.contestId, cand: sourceCall.cand, tier: sourceCall.tier };
const sourceEvent: ObserverEvent = { id: sourceCall.id, t: sourceCall.t, kind: 'deskCall', contestId: sourceCall.contestId, cand: sourceCall.cand, tier: sourceCall.tier, first: sourceCall.first, confidence: sourceCall.confidence };
const withdrawn = applyEvents(applyEvents(emptyFeed(), [sourceEvent], game, 'Test Desk'), [retract], game, 'Test Desk');
const pulled = applyEvents(markAired(applyEvents(emptyFeed(), [sourceEvent], game, 'Test Desk'), [sourceCall.id], 'graphic', sourceCall.t + .5), [retract], game, 'Test Desk');
ok(withdrawn.items.some(item => item.kind === 'call' && item.status === 'withdrawn') && withdrawn.items.some(item => item.kind === 'retraction' && !item.pulled && item.status === 'skipped'), 'unbroadcast calls are withdrawn without an on-air correction');
ok(pulled.items.some(item => item.kind === 'retraction' && item.pulled && item.status === 'new'), 'aired calls produce a pending correction');
ok(observed.closedHeadlines.length <= 8 && observed.closedHeadlines.length > 0, 'poll-closing headlines are retained up to eight');
console.log(`retractions without reckless: ${nonRecklessRetraction ? 'yes' : 'no'}`);

const contest = game.contests[0]!;
game.byId.set(contest.id, { ...contest, rivalCalls: [] });
const call: ObserverEvent = { id: 'call', t: 5, kind: 'deskCall', contestId: contest.id, cand: 0, tier: 'SEN', first: true, confidence: .99 };
const closing: ObserverEvent = { id: 'closing', t: 6, kind: 'pollsCountdown', closeT: contest.closeT, units: [], weight: 1 };
let state = applyEvents(emptyFeed(), [call, closing], game, 'Test Desk');
ok(pending(state).map(x => x.id).join(',') === 'call,closing' && pendingCalls(state).length === 1, 'pending items are oldest first and calls can be filtered');
ok(shouldHold(state, { closings: true, major: false, all: false }), 'closing hold rule catches countdowns');
state = { ...state, items: state.items.filter(item => item.kind !== 'closing') };
ok(shouldHold(state, { closings: false, major: true, all: false }), 'major hold rule catches PRES, SEN and GOV calls');
ok(shouldHold(state, { closings: false, major: false, all: true }), 'all hold rule catches any call');
const house = { ...call, id: 'house', tier: 'HOU' as const };
const minor = applyEvents(emptyFeed(), [house], game, 'Test Desk');
ok(!shouldHold(minor, { closings: false, major: true, all: false }) && !shouldHold(minor, { closings: false, major: false, all: false }), 'House calls do not hold under the major rule');
const expired = expireClosings(applyEvents(emptyFeed(), [closing], game, 'Test Desk'), contest.closeT + 1);
ok(expired.items[0]?.status === 'missed', 'expired countdowns are marked missed');
// A closing the room released at its hold (played through) is handled at once and never expires into a
// missed/replay prompt (#173).
{
  const fresh = applyEvents(emptyFeed(), [closing], game, 'Test Desk');
  const release = (feedModule as unknown as { releaseClosings?: (state: FeedState, closeTs: Iterable<number>) => FeedState }).releaseClosings;
  const released = release?.(fresh, [contest.closeT]);
  ok(released?.items[0]?.status === 'skipped', 'a released closing is marked played through');
  const closed: ObserverEvent = { id: 'closing-done', t: contest.closeT, kind: 'pollsClosing', units: [], weight: 1 };
  const afterClose = applyEvents(released ?? fresh, [closed], game, 'Test Desk');
  ok(afterClose.items.find(item => item.kind === 'closing')?.status === 'skipped', 'a played-through closing is not marked missed at its close');
  ok(expireClosings(afterClose, contest.closeT + 5).items.find(item => item.kind === 'closing')?.status === 'skipped', 'it stays handled after its close time');
  const missedFirst = expireClosings(fresh, contest.closeT + 1);
  ok(missedFirst.items[0]?.status === 'missed', 'the closing is missed before its release arrives');
  ok(release?.(missedFirst, [contest.closeT]).items[0]?.status === 'skipped', 'a release arriving after the close still plays it through instead of leaving it missed');
}
const aired = markAired(minor, ['house'], 'banner', 7);
const skipped = markSkipped(aired, ['house']);
ok(aired.items[0]?.status === 'aired' && aired.items[0]?.airedT === 7 && aired.items[0]?.method === 'banner' && skipped.items[0]?.status === 'aired', 'airing records method and time, and later actions leave resolved items alone');

let report: FeedState = { items: [
  { id: 'a', t: 10, kind: 'call', contestId: contest.id, cand: 0, tier: 'SEN', first: true, confidence: .9, status: 'aired', airedT: 12, method: 'graphic' },
  { id: 'b', t: 14, kind: 'call', contestId: game.contests[1]!.id, cand: 0, tier: 'GOV', first: false, confidence: .8, status: 'aired', airedT: 20, method: 'banner' },
  { id: 'r', t: 21, kind: 'retraction', contestId: contest.id, cand: 0, tier: 'SEN', pulled: true, status: 'aired' },
  { id: 'w', t: 22, kind: 'call', contestId: game.contests[2]!.id, cand: 0, tier: 'HOU', first: false, confidence: .7, status: 'withdrawn' },
  { id: 'c', t: 0, kind: 'closing', closeT: 1, states: [], status: 'aired' },
], closedHeadlines: [] };
const shotLog = [contest.id, contest.id, game.contests[1]!.id, game.contests[2]!.id, game.contests[2]!.id, game.contests[2]!.id, game.contests[3]!.id, game.contests[3]!.id, game.contests[3]!.id, game.contests[3]!.id, game.contests[3]!.id, game.contests[3]!.id, game.contests[4]!.id].map((contestId, i) => ({ t: i, shot: { kind: 'race' as const, contestId } }));
const summary = recap(report, game, shotLog, 4);
ok(summary.callsAired === 2 && summary.callsByMethod.graphic === 1 && summary.callsByMethod.banner === 1 && summary.callsByMethod.auto === 0, 'recap counts aired calls by method with zero defaults');
ok(summary.medianDelayMin === 4 && summary.correctionsAired === 1 && summary.savedByWaiting === 1 && summary.countdownsRun === 1, 'recap reports delay, corrections, saved calls and countdowns');
ok(summary.topRaces.length === 5 && summary.topRaces[0]?.contestId === game.contests[3]!.id && summary.bannersWritten === 4, 'recap findss and ranks the five most shown races');

console.log(`broadcaster feed tests passed (${checks} checks)`);
