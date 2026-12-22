import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Candidate, Contest } from '../src/sim/types';
import { CallPresentationQueue, presidentialCalledVotes, presidentialCandidateKey } from '../src/ui/presidential-projection';

let checks = 0;
function ok(value: unknown, message: string): asserts value {
  checks++;
  if (!value) throw new Error(message);
}
function equal(actual: unknown, expected: unknown, message: string) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
const nominees: Candidate[] = [
  { party: 'D', name: 'Dana Example', last: 'Example' },
  { party: 'R', name: 'Robin Sample', last: 'Sample' },
  { party: 'I', name: 'Indy One', last: 'One' },
  { party: 'I', name: 'Indy Two', last: 'Two' },
];
const scenario = generateScenario({ seed: 'PRESIDENTIAL-PROJECTION', modes: { pres: true, sen: false, hou: false }, assist: 'analyst', network: 'Test Desk' });
function fixture(spec: { id: string; ev: number; kind?: Contest['kind'] }[]) {
  const source = structuredClone(scenario);
  const base = source.contests[0];
  source.contests = spec.map(({ id, ev, kind = 'PRES' }) => ({ ...structuredClone(base), id, ev, kind, cands: structuredClone(nominees), closeT: 0 }));
  return new Game(source);
}
function call(game: Game, id: string, candidate = 0) {
  ok(game.call(id, candidate).ok, `call ${id} succeeds`);
}
const plan = (queue: CallPresentationQueue) => queue.entries.map(entry => `${entry.kind}:${entry.contestId}`);

// 269 is not a win. The split district's one electoral vote must produce exactly 270.
{
  const game = fixture([{ id: 'A', ev: 269 }, { id: 'ME-1', ev: 1, kind: 'PRES_CD' }, { id: 'SEN-X', ev: 40, kind: 'SEN' }]);
  game.byId.get('ME-1')!.cands[0] = { party: 'D', name: 'Different District Name', last: 'Name' };
  const queue = new CallPresentationQueue(game);
  call(game, 'A'); queue.present(['A']);
  equal(plan(queue), ['race:A'], '269 only queues the state call');
  queue.dismiss();
  call(game, 'SEN-X'); queue.present(['SEN-X']);
  equal(plan(queue), ['race:SEN-X'], 'Senate never contributes electoral votes');
  queue.dismiss();
  call(game, 'ME-1'); queue.present(['ME-1']);
  equal(plan(queue), ['race:ME-1', 'president:ME-1'], 'decisive split district precedes presidential projection');
  const announcement = queue.entries[1];
  ok(announcement.kind === 'president', 'presidential announcement exists');
  equal(announcement.announcement.electoralVotes, 270, 'exactly 270 triggers a projection');
  equal(announcement.announcement.candidate.name, nominees[0].name, 'district call is attributed to its national presidential nominee');
  queue.present(['ME-1']);
  equal(queue.entries.length, 2, 'duplicate callbacks do not repeat announcements');
  queue.dismiss();
  equal(plan(queue), ['president:ME-1'], 'winner remains after decisive-state screen closes');
  queue.dismiss();
  equal(queue.entries.length, 0, 'winner screen can finish normally');
}

// Multiple simultaneous committed calls must be processed in order, with no extra winner popup.
{
  const game = fixture([{ id: 'A', ev: 250 }, { id: 'B', ev: 10 }, { id: 'C', ev: 15 }, { id: 'D', ev: 5 }]);
  call(game, 'A');
  const queue = new CallPresentationQueue(game);
  call(game, 'B'); call(game, 'C'); call(game, 'D');
  queue.present(['B', 'C', 'D']);
  equal(plan(queue), ['race:B', 'race:C', 'president:C', 'race:D'], 'batch projection follows the decisive call, before later states');
  const winner = queue.entries[2];
  ok(winner.kind === 'president', 'batch contains winner announcement');
  equal(winner.announcement.electoralVotes, 275, 'winner graphic records the decisive tally');
  queue.present(['B', 'C', 'D']);
  equal(queue.entries.length, 4, 're-delivered MP announcements do not replay');
}

// Loading old saves/replaying rooms above 270 is silent, including subsequent same-winner calls.
{
  const game = fixture([{ id: 'A', ev: 270 }, { id: 'B', ev: 5 }]);
  call(game, 'A');
  const queue = new CallPresentationQueue(game);
  equal(queue.entries.length, 0, 'a loaded winning game starts silently');
  queue.present(['A']);
  equal(queue.entries.length, 0, 'historical call callbacks remain silent');
  call(game, 'B'); queue.present(['B']);
  equal(plan(queue), ['race:B'], 'additional electoral votes above 270 do not replay the victory');
}

// Independent candidates are distinct, rather than sharing the engine's combined Other bucket.
{
  const game = fixture([{ id: 'A', ev: 200 }, { id: 'B', ev: 100 }, { id: 'C', ev: 70 }]);
  const queue = new CallPresentationQueue(game);
  call(game, 'A', 2); call(game, 'B', 3);
  queue.present(['A', 'B']);
  equal(plan(queue), ['race:A', 'race:B'], '300 combined independent EV are not one candidate victory');
  call(game, 'C', 2); queue.present(['C']);
  const entry = queue.entries.at(-1)!;
  ok(entry.kind === 'president', 'a single independent nominee reaching 270 is projected');
  equal(entry.announcement.candidate.name, 'Indy One', 'independent winner identity is preserved');
}

// A retraction cancels a queued winner; a new committed call can validly cross 270 again.
{
  const game = fixture([{ id: 'A', ev: 260 }, { id: 'B', ev: 10 }]);
  call(game, 'A');
  const queue = new CallPresentationQueue(game);
  call(game, 'B'); queue.present(['B']);
  game.retract('B');
  ok(queue.prune(), 'retraction changes the queue');
  equal(queue.entries.length, 0, 'retracted state and now-invalid presidential win are removed');
  call(game, 'B'); queue.present(['B']);
  equal(plan(queue), ['race:B', 'president:B'], 're-call crossing 270 presents again');
  game.calls.get('A')!.verdict = 'miscall';
  queue.prune();
  equal(plan(queue), ['race:B'], 'a resolved incorrect call cannot sustain a queued presidential winner');
}

// Live leaders, uncommitted/staged picks, and other networks are never counted.
{
  const game = fixture([{ id: 'A', ev: 538 }]);
  game.contests[0].total = 100;
  game.contests[0].votes = [100, 0, 0, 0];
  game.contests[0].rivalCalls = [{ t: 0, cand: 0 }];
  const queue = new CallPresentationQueue(game);
  queue.present(['A']);
  equal(queue.entries.length, 0, 'no successful user call means no projection');
  equal(presidentialCalledVotes(game).size, 0, 'leading and rival results do not supply called EV');
}

// Reconnect history can arrive silently before the next live call; its EV still count correctly.
{
  const game = fixture([{ id: 'A', ev: 260 }, { id: 'B', ev: 10 }]);
  const queue = new CallPresentationQueue(game);
  call(game, 'A'); // replayed history: deliberately no presentation event
  call(game, 'B'); queue.present(['B']);
  equal(plan(queue), ['race:B', 'president:B'], 'silent replay history contributes without replaying old graphics');
  equal(presidentialCalledVotes(game).get(presidentialCandidateKey(nominees[0]))?.electoralVotes, 270, 'current tally remains accurate');
}

// Real engine returns are captured at the call, not when a queued animation eventually opens.
{
  const source = generateScenario({ seed: 'CALL-MOMENT-RETURNS', modes: { pres: true, sen: false, hou: false }, assist: 'analyst', network: 'Snapshot Desk', playMode: 'live' });
  source.contests = source.contests.filter(contest => contest.id === 'PRES-OH');
  const game = new Game(source);
  const contest = game.contests[0];
  game.jumpTo(contest.closeT + 45);
  ok(contest.total > 0 && contest.pctIn < 1, 'the snapshot fixture has genuinely partial engine returns');
  ok(contest.model !== null, 'the live desk has a model estimate');
  const atCall = {
    votes: [...contest.votes], total: contest.total, pctIn: contest.pctIn,
    expected: contest.total + contest.model.remaining, remaining: contest.model.remaining,
  };
  const queue = new CallPresentationQueue(game);
  call(game, contest.id, contest.cands.findIndex(candidate => candidate.party === 'D'));
  queue.present([contest.id]);
  const entry = queue.entries[0];
  ok(entry.kind === 'race', 'the state call contains a result snapshot');
  equal(entry.results, atCall, 'queued projection values equal the actual engine values at the accepted call');
  ok(entry.results.votes !== contest.votes, 'a snapshot never shares the mutable live votes array');
  ok(Object.isFrozen(entry.results) && Object.isFrozen(entry.results.votes), 'snapshot and candidate totals are immutable');
  game.finishAll();
  ok(contest.total > atCall.total && contest.pctIn === 1, 'later engine returns genuinely change the race');
  equal(entry.results, atCall, 'finishing the count does not replace the projection with final results');
  contest.votes[0] += 999;
  equal(entry.results, atCall, 'in-place mutation of live votes cannot change the call-time card');
}
console.log(`Presidential projection checks passed (${checks} assertions).`);
