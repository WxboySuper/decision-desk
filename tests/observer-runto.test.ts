import { Game, SPEEDS } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';

function ok(value: unknown, message: string) { if (!value) throw new Error(message); }
function equal(a: unknown, b: unknown, message: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(message);
}

const options = (seed: string) => ({
  seed, network: 'Observer', assist: 'analyst' as const,
  modes: { pres: true, sen: false, hou: false }, observer: { reckless: false },
});
const create = (seed: string) => new Game(generateScenario(options(seed)));
function state(game: Game) {
  return {
    contests: game.contests.map(c => ({ votes: c.votes, total: c.total, pctIn: c.pctIn, unitsDone: c.unitsDone, drops: c.drops })),
    calls: [...game.calls.values()],
    events: game.observerEvents(0).events,
  };
}
function tickToEnd(seed: string, frames: number[]) {
  const game = create(seed);
  game.setSpeed(SPEEDS.length - 1);
  game.setPlaying(true);
  let frame = 0, steps = 0;
  while (!game.isFinished() && steps++ < 500_000) game.tick(frames[frame++ % frames.length]);
  ok(game.isFinished(), 'tick stepping finishes observer night');
  return state(game);
}

const seed = 'OBS-RUNTO-EQUIVALENCE';
const expected = tickToEnd(seed, [0.003]);
equal(tickToEnd(seed, [0.4, 0.017, 1.1]), expected, 'tick frame sizes preserve the timeline');
for (const chunk of [0.1, 3, 37, 900]) {
  const game = create(seed);
  while (!game.isFinished()) game.runTo(game.t + chunk);
  equal(state(game), expected, `runTo chunks of ${chunk} match tick stepping`);
}
const bulk = create(seed);
bulk.setPlaying(true);
bulk.fastForward(Number.MAX_SAFE_INTEGER);
ok(bulk.playing, 'fastForward does not pause a game when it finishes');
equal(state(bulk), expected, 'one fastForward matches tick stepping');
equal(bulk.observerEvents(0).events, expected.events, 'fastForward keeps the event log readable from index zero');

const boundaryGame = create('OBS-RUNTO-BOUNDARY');
while (!boundaryGame.isFinished()) {
  const before = boundaryGame.t;
  const boundary = boundaryGame.nextObserverEventTime();
  const result = boundaryGame.runTo(Number.MAX_SAFE_INTEGER);
  ok(result.t >= before, 'runTo never moves backward');
  ok(result.t <= Number.MAX_SAFE_INTEGER, 'runTo never passes its target');
  if (boundary !== null && !boundaryGame.isFinished()) {
    equal(result, { t: boundary, blocked: true }, 'runTo blocks at the next observer event boundary');
  }
}

const fast = create('OBS-RUNTO-CONTINUE');
fast.fastForward(1200);
const stepped = create('OBS-RUNTO-CONTINUE');
stepped.setSpeed(SPEEDS.length - 1);
stepped.setPlaying(true);
while (stepped.t < fast.t && !stepped.isFinished()) stepped.tick((fast.t - stepped.t) / SPEEDS.at(-1)!);
equal(state(fast), state(stepped), 'continued fast-forward state matches normal stepping at the same time');
while (!fast.isFinished()) fast.runTo(fast.t + 17);
while (!stepped.isFinished()) stepped.tick(17 / SPEEDS.at(-1)!);
equal(state(fast), state(stepped), 'fast-forwarded game continues identically');

console.log('observer runTo tests passed');
