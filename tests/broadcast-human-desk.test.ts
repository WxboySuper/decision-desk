import { createHash } from 'node:crypto';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { applyEvents, emptyFeed } from '../src/ui/broadcaster-feed';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const seed = 'BCR-HUMAN-1';
const make = (mode?: 'ai' | 'human') => generateScenario({ seed, network: 'Observer', assist: 'analyst', modes: { pres: true, sen: true, hou: false, gov: true }, observer: { stationMode: mode } } as Parameters<typeof generateScenario>[0]);
/** runTo can stop at an engine boundary short of the target; keep going (the room client does the same). */
const runTo = (game: Game, t: number) => { for (let i = 0; i < 500 && game.t < t - 1e-9; i++) { const before = game.t; game.runTo(t); if (game.t <= before) break; } };
const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The AI desk is untouched: a night with stationMode omitted and one with 'ai' log the same events.
const ai = new Game(make()); ai.finishAll();
const aiExplicit = new Game(make('ai')); aiExplicit.finishAll();
const aiEvents = ai.observerEvents(0).events;
ok(hashOf(aiEvents) === hashOf(aiExplicit.observerEvents(0).events), 'AI mode is the default and unchanged');
ok(aiEvents.some(e => e.kind === 'deskCall'), 'the AI desk calls races');

// A human desk: the AI never calls, the returns and rival networks are the same night.
const decisions: { t: number; id: string; decision: Parameters<Game['applyStationDecision']>[1] }[] = [];
const human = new Game(make('human'));
const general = human.contests.filter(c => !c.primary).sort((a, b) => a.closeT - b.closeT);
const first = general[0]!;
runTo(human, first.closeT - 1);
ok(!human.applyStationDecision('early', { contestId: first.id, cand: 0 }).ok, 'a call before the polls close is rejected');
runTo(human, first.closeT + 30);
const call = (id: string, decision: Parameters<Game['applyStationDecision']>[1]) => {
  const result = human.applyStationDecision(id, decision);
  if (result.ok) decisions.push({ t: human.t, id, decision });
  return result;
};
ok(call('one', { contestId: first.id, cand: 0 }).ok, 'the desk calls a closed race');
ok(human.deskCallFor(first.id)?.cand === 0 && human.deskCallFor(first.id)?.callId === 'one', 'the call is the station call, with its decision id');
ok(human.observerEvents(0).events.some(e => e.kind === 'deskCall' && e.contestId === first.id), 'it reaches the observer log as a desk call');
ok(!call('dup', { contestId: first.id, cand: 1 }).ok, 'a called race cannot be called again');
ok(!call('bad-retract', { contestId: first.id, retractCallId: 'nope' }).ok, 'a retraction must name the current call');
ok(call('ret', { contestId: first.id, retractCallId: 'one' }).ok, 'the desk retracts its call');
ok(human.deskCallFor(first.id) === null, 'the retracted call is gone');
ok(call('two', { contestId: first.id, cand: 1 }).ok, 'and can call the race again');
const second = general.find(c => c.id !== first.id && c.closeT <= human.t);
if (second) {
  const before = human.observerEvents(0).events.length;
  const result = call('tc', { contestId: second.id, tooClose: true });
  if (result.ok) {
    const tooClose = human.observerEvents(0).events.slice(before).find(e => e.kind === 'deskTooClose');
    ok(tooClose, 'too close to call is logged for the feed');
    const feed = applyEvents(emptyFeed(), [tooClose!], human, 'Station');
    ok(feed.items.some(item => item.kind === 'tooClose' && item.contestId === second.id), 'and becomes a feed item');
  }
}

// Snapshots keep the mode and the calls.
const restored = Game.restore(make('human'), human.snapshot());
ok(restored.deskCallFor(first.id)?.callId === 'two', 'a restored night keeps the desk call and its id');
ok(!restored.applyStationDecision('x', { contestId: first.id, cand: 0 }).ok, 'and stays in human mode with the race called');

// Replaying the same decisions at the same minutes gives the same night (every browser in a room does this).
const replay = new Game(make('human'));
for (const d of decisions) { runTo(replay, d.t); ok(replay.applyStationDecision(d.id, d.decision).ok, `replayed ${d.id}`); }
runTo(replay, human.t);
ok(hashOf(replay.observerEvents(0).events) === hashOf(human.observerEvents(0).events), 'a replay logs exactly the same events');

// The rest of the night: no AI calls; same vote batches and rival calls as the AI night; it ends uncalled.
human.finishAll();
const humanEvents = human.observerEvents(0).events;
ok(!humanEvents.some(e => e.kind === 'deskCall' && !['one', 'two'].includes(human.deskCallFor(e.contestId)?.callId ?? 'two')), 'no AI desk calls');
ok(humanEvents.filter(e => e.kind === 'deskCall').every(e => e.contestId === first.id), 'only the desk\'s own calls');
const rivals = (events: typeof aiEvents) => JSON.stringify(events.filter(e => e.kind === 'rivalCall' || e.kind === 'raceTooClose' || e.kind === 'pollsClosing'));
ok(rivals(humanEvents) === rivals(aiEvents), 'rival networks and closings are the same night');
ok(human.isFinished(), 'the night ends with races uncalled');

console.log(`human broadcaster desk tests passed (${checks} checks)`);
