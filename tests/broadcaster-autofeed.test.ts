import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { addFeedItem, currentFeedItem, emptyAutoFeed, jumpTo, moveFeedItem, removeFeedItem, resolveSource, slotLabel, stepFeed, updateFeedItem } from '../src/ui/broadcaster-autofeed';
import type { AutoFeedState, AutoFeedSource, Shot } from '../src/ui/broadcaster-types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
  }
  return value;
};
const source = (contestId: string): AutoFeedSource => ({ kind: 'shot', shot: { kind: 'race', contestId } });

let state = emptyAutoFeed();
ok(state.items.length === 0 && state.index === 0 && state.seq === 1, 'empty playlist starts with the first id');
const initial = freeze(state);
state = addFeedItem(initial, source('race-a'));
state = addFeedItem(freeze(state), { kind: 'slot', slot: 'closest' }, { seconds: 22, transition: 'wipe' });
state = addFeedItem(freeze(state), source('race-c'), { seconds: 0 });
ok(state.items.map(item => item.id).join(',') === 'feed-1,feed-2,feed-3' && state.seq === 4, 'items append with sequential ids');
ok(state.items[0]?.seconds === 15 && state.items[1]?.seconds === 22 && state.items[1]?.transition === 'wipe', 'defaults and options are applied');
ok(state.items[2]?.seconds === 0, 'add preserves supplied dwell for the update operation');
state = updateFeedItem(freeze(state), 'feed-3', { seconds: 1, transition: 'cut' });
ok(state.items[2]?.seconds === 3 && state.items[2]?.transition === 'cut', 'updates clamp dwell to the lower limit');
state = updateFeedItem(freeze(state), 'feed-3', { seconds: 900 });
ok(state.items[2]?.seconds === 600, 'updates clamp dwell to the upper limit');
state = jumpTo(freeze(state), 'feed-2');
ok(currentFeedItem(state)?.id === 'feed-2', 'jump selects an item');
state = moveFeedItem(freeze(state), 'feed-2', 1);
ok(state.items[2]?.id === 'feed-2' && currentFeedItem(state)?.id === 'feed-2', 'moving the playing item keeps it selected');
state = moveFeedItem(freeze(state), 'feed-1', 1);
ok(state.items[0]?.id === 'feed-3' && currentFeedItem(state)?.id === 'feed-2', 'moving a neighbour preserves the playing item');
state = removeFeedItem(freeze(state), 'feed-3');
ok(state.index === 1 && currentFeedItem(state)?.id === 'feed-2', 'removing an earlier item shifts the playing index');
state = removeFeedItem(freeze(state), 'feed-2');
ok(state.index === 0 && currentFeedItem(state)?.id === 'feed-1', 'removing the playing item keeps its position and clamps');
state = stepFeed(freeze(state));
ok(currentFeedItem(state)?.id === 'feed-1', 'step wraps at the end');
ok(stepFeed(freeze(emptyAutoFeed())).items.length === 0 && stepFeed(emptyAutoFeed()).index === 0, 'step leaves an empty playlist unchanged');
ok(moveFeedItem(state, 'feed-1', -1) === state && jumpTo(state, 'missing') === state && removeFeedItem(state, 'missing') === state, 'missing and boundary operations are no-ops');
ok(slotLabel('closest') === 'Closest race' && slotLabel('latestCall') === 'Latest call' && slotLabel('justClosed') === 'Race that just closed', 'slot labels are readable');

const game = new Game(generateScenario({ seed: 'BCR-AUTO-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const slots: AutoFeedSource[] = [
  { kind: 'slot', slot: 'closest' },
  { kind: 'slot', slot: 'latestCall' },
  { kind: 'slot', slot: 'justClosed' },
];
ok(game.t < 0 && slots.every(item => resolveSource(game, item) === null), 'all smart slots are empty before six');
for (let guard = 0; (game.calls.size === 0 || !game.contests.some(contest => contest.closeT <= game.t)) && !game.isFinished() && guard < 20000; guard++) game.stepNextBatch();
ok(game.calls.size > 0 && game.contests.some(contest => contest.closeT <= game.t), 'seed advances to calls and closed polls');
const closest = resolveSource(game, slots[0]!);
const latestCall = resolveSource(game, slots[1]!);
const justClosed = resolveSource(game, slots[2]!);
ok(closest?.kind === 'race' && game.byId.has(closest.contestId), 'closest resolves a spotlight race');
ok(latestCall?.kind === 'race' && game.calls.has(latestCall.contestId), 'latest call resolves an existing call');
ok(justClosed?.kind === 'race' && game.byId.has(justClosed.contestId), 'just closed resolves a race');
if (closest?.kind === 'race') {
  const avoided = resolveSource(game, slots[0]!, closest);
  ok(avoided?.kind === 'race' && avoided.contestId !== closest.contestId, 'closest excludes its current race');
}
if (justClosed?.kind === 'race') {
  const otherClosed = game.contests.some(contest => contest.closeT <= game.t && !contest.primary && contest.id !== justClosed.contestId);
  const avoided = resolveSource(game, slots[2]!, justClosed);
  ok(avoided?.kind === 'race' && (!otherClosed || avoided.contestId !== justClosed.contestId), 'just closed prefers a different race when available');
}
const direct: Shot = { kind: 'chamber', view: 'senate' };
ok(resolveSource(game, { kind: 'shot', shot: direct }) === direct, 'fixed shot sources resolve unchanged');
console.log(`broadcaster autofeed tests passed (${checks} checks)`);
