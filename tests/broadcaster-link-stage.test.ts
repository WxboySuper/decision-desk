import { airsItself, opsForStage, opToSteps, takeToOp } from '../src/ui/broadcaster-link';
import { inboxActions, type InboxEntry } from '../src/ui/BroadcasterInbox';
import { CycleGame } from '../src/sim/cycle-game';
import { defaultCycleOptions } from '../src/ui/CycleSetupFields';
import { validBroadcastOp } from '../src/worker/broadcast-validation';
import type { BroadcastAcceptedOp } from '../src/shared/broadcast';
import type { FeedItem } from '../src/ui/broadcaster-types';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }

const op = (revision: number, kind: string): BroadcastAcceptedOp => ({
  revision, effectiveMs: revision, t: revision, memberId: 'm1', opId: `op${revision}`,
  op: { kind } as BroadcastAcceptedOp['op'],
});
const log = [op(1, 'go-live'), op(2, 'take'), op(3, 'next-stage'), op(4, 'take'), op(5, 'play')];
ok(opsForStage(log, 'primaries').map(entry => entry.revision).join(',') === '1,2', 'primaries replay only the ops before next-stage');
ok(opsForStage(log, 'night').map(entry => entry.revision).join(',') === '4,5', 'election night replays only the ops after next-stage');
ok(opsForStage([op(1, 'take')], 'primaries').length === 1, 'primaries before the switch replay the whole log so far');
ok(opsForStage([op(1, 'take'), op(2, 'play')], 'night').map(entry => entry.revision).join(',') === '1,2', 'a plain night room replays the whole log');
ok(opsForStage([], 'night').length === 0 && opsForStage([], 'primaries').length === 0, 'an empty log stays empty in both stages');
const lateLog = [op(7, 'take'), op(9, 'next-stage'), op(10, 'take')];
ok(opsForStage(lateLog, 'night')[0]!.op.kind === 'take', 'a late joiner on election night starts after the stage switch');
const cycleLog = [op(1, 'take'), op(2, 'next-stage'), op(3, 'next-stage'), op(4, 'next-stage'), op(5, 'take')];
ok(opsForStage(cycleLog, 'primaries').map(entry => entry.revision).join() === '1', 'primaries stop before the first stage change');
ok(opsForStage(cycleLog, 'convention').length === 0 && opsForStage(cycleLog, 'recap').length === 0, 'interludes replay no program actions');
ok(opsForStage(cycleLog, 'night').map(entry => entry.revision).join() === '5', 'night starts after the last stage change');

// Crew can pitch the primary shot and the night and nomination cards; only the director airs them itself.
ok(airsItself('director', 'shot') && airsItself('director', 'overlay'), 'the director airs primary shots and cards itself');
ok(!airsItself('graphics', 'shot') && !airsItself('graphics', 'overlay') && airsItself('graphics', 'lowerThird'), 'graphics pitches shots and cards, airs its own lower third');
ok(!airsItself('producer', 'shot') && !airsItself('producer', 'overlay') && airsItself('producer', 'banner'), 'the producer pitches shots and cards, airs its own banner');

const bases = { picture: 0, graphics: 0, producer: 0, desk: 0, clock: 0, crew: 0 };
const pitched = takeToOp([
  { kind: 'shot', shot: { kind: 'primary', view: 'delegates', party: 'D' } },
  { kind: 'overlay', overlay: { kind: 'night', date: '2028-02-10', feedId: 'night:2028-02-10' } },
  { kind: 'overlay', overlay: { kind: 'nomination', party: 'R', index: 1, feedId: 'nominee:R' } },
], { transition: 'wipe', overlayTx: () => 'wipe', eventFor: () => undefined })!;
ok(validBroadcastOp({ type: 'broadcast-op', epoch: 'epoch1', opId: 'op1', bases, op: pitched }), 'a take with the delegate shot and both cards validates for the room');
const back = opToSteps(pitched);
ok(back.steps[0]?.kind === 'shot' && back.steps[1]?.kind === 'overlay' && back.steps[2]?.kind === 'overlay', 'the op turns back into the same primary steps');

// The inbox offers the night and nomination cards on a primary game, ready to cue (and pitch in a room).
const game = CycleGame.start({
  seed: 'BCR-LINK-STAGE', cycle: defaultCycleOptions(), modes: { pres: true, sen: false, hou: false },
  network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } },
}).primary;
const nightFeed: FeedItem = { id: 'night:2028-02-10', t: 10, status: 'new', kind: 'night', date: '2028-02-10', openT: 10, closeT: 40 };
const nominationFeed: FeedItem = { id: 'nominee:D', t: 20, status: 'new', kind: 'nomination', party: 'D', index: 0 };
const cued: string[] = [];
const props = {
  game, onCue: (action: { kind: string }) => { cued.push(action.kind); },
  onSkip: () => {},
};
const nightEntry: InboxEntry = { id: nightFeed.id, t: 10, channel: 'polls', read: false, done: false, feed: nightFeed };
const nightActions = inboxActions(nightEntry, props);
nightActions.find(action => action.primary)?.run();
ok(nightActions[0]?.label === 'Ready night card' && cued.join() === 'overlay', 'the inbox readies the night card on a primary game');
const nominationEntry: InboxEntry = { id: nominationFeed.id, t: 20, channel: 'desk', read: false, done: false, feed: nominationFeed };
const nominationActions = inboxActions(nominationEntry, props);
nominationActions.find(action => action.primary)?.run();
ok(nominationActions[0]?.label === 'Ready nomination graphic' && cued.join() === 'overlay,overlay', 'the inbox readies the nomination graphic on a primary game');

console.log(`broadcaster link stage: ${checks} checks passed`);
