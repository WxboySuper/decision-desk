import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';

function ok(value: unknown, message: string) { if (!value) throw new Error(message); }
function equal(a: unknown, b: unknown, message: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${message}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}
const options = (seed: string, reckless = false) => ({
  seed, network: 'Observer', assist: 'analyst' as const,
  modes: { pres: true, sen: false, hou: false }, observer: { reckless },
});
function timeline(seed: string, reckless = false) {
  const scenario = generateScenario(options(seed, reckless));
  const game = new Game(scenario);
  game.finishAll();
  return { scenario, game, events: game.observerEvents().events };
}

const first = timeline('OBS-ENGINE-1');
equal(first.events, timeline('OBS-ENGINE-1').events, 'same observer seed repeats its event timeline');
ok(JSON.stringify(first.events) !== JSON.stringify(timeline('OBS-ENGINE-2').events), 'different observer seeds have different timelines');
ok(first.scenario.contests.every(c => first.game.deskCallFor(c.id)), 'every contest gets a desk call');
equal(first.game.score(), { points: 0, correct: 0, miscalls: 0, retracted: 0, pending: 0, scoops: 0, uncalled: 0 }, 'observer mode has no score');
ok(first.game.call(first.scenario.contests[0].id, 0).ok === false, 'observer mode rejects player calls');
const turnSetup = generateScenario({ ...options('OBS-LIVE-CLOCK'), playMode: 'turn' });
const liveObserver = new Game(turnSetup);
equal(liveObserver.scenario.playMode, 'live', 'observer mode always uses the live clock');

// The desk stores the exact reporting percentage from the update that led it to call.
for (const contest of first.scenario.contests) {
  const call = first.game.deskCallFor(contest.id)!;
  const expected = contest.units.reduce((total, unit) => {
    const done = unit.batches.filter(batch => batch.t <= call.decisionT);
    const reported = done.reduce((n, batch) => n + batch.votes.reduce((x, y) => x + y, 0), 0);
    const count = done.length;
    const unitAmount = count === unit.batches.length ? unit.expected : Math.min(reported, 0.99 * unit.expected);
    return total + unitAmount;
  }, 0) / Math.max(1, contest.units.reduce((n, unit) => n + unit.expected, 0));
  const allDone = contest.units.every(unit => unit.batches.every(batch => batch.t <= call.decisionT));
  equal(call.pctIn, allDone ? 1 : Math.min(0.99, expected), `desk call uses data reported by decision time for ${contest.id}`);
}

function runFrames(seed: string, frames: number[]) {
  const game = new Game(generateScenario(options(seed)));
  game.setSpeed(8);
  game.setPlaying(true);
  let frame = 0;
  let steps = 0;
  while (!game.isFinished() && steps++ < 500000) game.tick(frames[frame++ % frames.length]);
  ok(game.isFinished(), 'frame stepping reaches the end of observer night');
  return game.observerEvents().events;
}
equal(runFrames('OBS-FRAMES', [0.003]), runFrames('OBS-FRAMES', [0.4, 0.017, 1.1]), 'frame sizes do not change observer timeline');

const saveScenario = generateScenario(options('OBS-RESTORE'));
const uninterrupted = new Game(saveScenario);
uninterrupted.setSpeed(8); uninterrupted.setPlaying(true);
for (let i = 0; i < 4; i++) uninterrupted.tick(0.5);
const prefix = uninterrupted.observerEvents();
const saved = uninterrupted.snapshot();
const resumed = Game.restore(generateScenario(options('OBS-RESTORE')), saved);
resumed.setSpeed(8); resumed.setPlaying(true);
let steps = 0;
while (!resumed.isFinished() && steps++ < 500000) resumed.tick(0.25);
const full = new Game(generateScenario(options('OBS-RESTORE')));
full.finishAll();
equal([...prefix.events, ...resumed.observerEvents().events], full.observerEvents(0).events, 'save and restore resumes from the saved event cursor');

let sawRetraction = false;
for (let seed = 0; seed < 30 && !sawRetraction; seed++) {
  const run = timeline(`OBS-RECKLESS-${seed}`, true);
  sawRetraction = run.events.some(event => event.kind === 'deskRetraction');
}
ok(sawRetraction, 'reckless seed sweep includes a desk retraction');

const nonObserver = new Game(generateScenario({ seed: 'OBS-NORMAL', modes: { pres: true, sen: false, hou: false }, network: 'Normal', assist: 'analyst' }));
ok(nonObserver.observerEvents().events.length === 0 && nonObserver.deskCallFor('missing') === null, 'ordinary games have no observer state');

console.log('observer engine tests passed');
