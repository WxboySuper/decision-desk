import { Game, POLLS_COUNTDOWN_MINUTES } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { SOLO_GENERATION_VERSION } from '../src/ui/lab';
import { closingAt, fastForwardStop, FAST_FORWARD_SPEED, nextClosingStop, speedAfterFastForward, stepClock } from '../src/ui/broadcaster-clock';
import { makeOnAir, snapshotOnAir } from '../src/ui/broadcaster-onair';
import { deskStatus } from '../src/ui/desk-marks';
import { watchlist } from '../src/ui/broadcast-graphics';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const night = (seed: string) => new Game(generateScenario({ seed, network: 'Decision Desk', assist: 'analyst', playMode: 'live', modes: { pres: true, sen: true, gov: true, hou: true }, observer: {}, generationVersion: SOLO_GENERATION_VERSION, houseGeographyVersion: 2 } as Parameters<typeof generateScenario>[0]));
const FAST = 7; // 60×, the fast-forward speed
const closings = (g: Game) => [...new Set(g.contests.filter(c => !c.primary).map(c => c.closeT))].sort((a, b) => a - b);

// 1. Hold for poll closings at full fast-forward speed: the clock stops at every closing's countdown moment, paused,
//    before the polls close, and the countdown event is there to air.
for (const seed of ['DEMO-1', 'BCR-CLOCK-2']) {
  const g = night(seed);
  const released = new Set<number>();
  const expected = closings(g);
  const seen: number[] = [];
  g.setSpeed(FAST); g.setPlaying(true);
  for (let frame = 0; frame < 200_000 && !g.isFinished() && seen.length < expected.length; frame++) {
    const step = stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt: null });
    if (step !== 'held') { ok(step === 'ran', `${seed}: the clock runs between holds (got ${step} at ${g.t})`); continue; }
    const closeT = closingAt(g, released);
    ok(closeT !== null, `${seed}: a hold sits on a closing's countdown moment (t=${g.t})`);
    ok(Math.abs(g.t - (closeT! - POLLS_COUNTDOWN_MINUTES)) < 1e-9, `${seed}: held exactly 5 sim seconds before ${closeT}`);
    ok(!g.playing, `${seed}: the hold pauses the night in the same step`);
    ok(g.contests.every(c => c.closeT !== closeT || g.t < c.closeT), `${seed}: polls at ${closeT} are still open while held`);
    const events = g.observerEvents(0).events;
    ok(events.some(e => e.kind === 'pollsCountdown' && e.closeT === closeT), `${seed}: the countdown for ${closeT} is ready to air`);
    ok(!events.some(e => e.kind === 'pollsClosing' && e.t >= closeT!), `${seed}: the closing at ${closeT} has not happened yet`);
    // A paused clock at a hold doesn't move until released.
    ok(stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt: null }) === 'idle', `${seed}: paused at a hold stays put`);
    seen.push(closeT!);
    released.add(closeT!); // the producer runs the countdown or skips it
    g.setPlaying(true);
  }
  ok(JSON.stringify(seen) === JSON.stringify(expected), `${seed}: held at every closing in order (${seen} vs ${expected})`);
}

// 2. Playing at a hold without releasing it would re-hold immediately, so the UI must release on Play.
{
  const g = night('DEMO-1');
  g.setSpeed(FAST); g.setPlaying(true);
  const released = new Set<number>();
  while (stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt: null }) !== 'held');
  g.setPlaying(true);
  ok(stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt: null }) === 'held', 'an unreleased hold holds again');
  released.add(closingAt(g, released)!);
  g.setPlaying(true);
  ok(stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt: null }) === 'ran', 'a released hold lets the night continue');
}

// 3. Fast-forward "until the next poll closing" with the hold off still stops at the countdown moment, playing.
{
  const g = night('DEMO-1');
  g.setSpeed(FAST); g.setPlaying(true);
  const stopAt = nextClosingStop(g, new Set());
  let step = 'ran';
  for (let i = 0; i < 100_000 && step === 'ran'; i++) step = stepClock(g, 0.25, { holdAt: null, stopAt });
  ok(step === 'stopped' && Math.abs(g.t - stopAt!) < 1e-9 && g.playing, 'fast-forward stops at the next countdown moment and keeps playing');
}

// 3b. Fast-forward "until the next votes" stops exactly on the first vote batch, not after it.
{
  const g = night('DEMO-1');
  g.setSpeed(FAST_FORWARD_SPEED); g.setPlaying(true);
  const released = new Set<number>();
  let step = 'ran';
  for (let i = 0; i < 200_000; i++) {
    const before = g.contests.reduce((n, c) => n + c.total, 0);
    step = stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt: fastForwardStop(g, 'votes', released) });
    if (step === 'held') { released.add(closingAt(g, released)!); g.setPlaying(true); continue; }
    const after = g.contests.reduce((n, c) => n + c.total, 0);
    if (after > before) {
      ok(step === 'stopped', `the first votes arrive on a fast-forward stop (got ${step} at ${g.t})`);
      ok(g.nextVoteTime() === null || g.nextVoteTime()! > g.t, 'the stop is exactly at the batch that landed');
      break;
    }
  }
  ok(g.contests.some(c => c.total > 0), 'votes were reached');
}
// 3c. "until the desk's next call" stops on the call's time.
{
  const g = night('DEMO-1');
  g.setSpeed(FAST_FORWARD_SPEED); g.setPlaying(true);
  const released = new Set<number>();
  const callsBefore = () => g.observerEvents(0).events.filter(e => e.kind === 'deskCall').length;
  let stopped = false;
  for (let i = 0; i < 400_000 && !stopped; i++) {
    const n = callsBefore();
    const stopAt = fastForwardStop(g, 'call', released);
    const step = stepClock(g, 0.25, { holdAt: nextClosingStop(g, released), stopAt });
    if (step === 'held') { released.add(closingAt(g, released)!); g.setPlaying(true); continue; }
    if (callsBefore() > n) { ok(step === 'stopped' && stopAt !== null && Math.abs(g.t - stopAt) < 1e-9, `the first desk call lands on the stop (step ${step}, t ${g.t}, stop ${stopAt})`); stopped = true; }
  }
  ok(stopped, 'a desk call was reached');
}

// 4. Fast-forward hands back the speed you had unless you chose another.
ok(speedAfterFastForward(-3, 'mine') === -3, 'real time comes back as real time');
ok(speedAfterFastForward(-3, 3) === 3, 'a chosen speed wins');

// Status reads use the same night and clock as the control room.
{
  const g = night('DEMO-1');
  const onAir = makeOnAir(g);
  const frozen = snapshotOnAir(onAir.game);
  g.setSpeed(FAST); g.setPlaying(true);
  let sampled = 0;
  let testedAiring = false;
  for (let frame = 0; frame < 100_000 && !g.isFinished(); frame++) {
    const before = g.t;
    stepClock(g, 0.25, { holdAt: null, stopAt: null });
    if (g.t <= before) throw new Error(`The DEMO-1 clock stopped before the night finished at ${g.t}`);
    for (const contest of g.contests) {
      if (g.t < contest.closeT || onAir.isAired(contest.id)) continue;
      const status = deskStatus(g, contest, onAir.isAired);
      if (!status.label || !status.detail || !status.tone) throw new Error(`Missing status for ${contest.id} at ${g.t}`);
      sampled++;
      const call = g.deskCallFor(contest.id);
      if (!call || testedAiring) continue;
      const winner = contest.cands[call.cand];
      ok(status.key === 'deskCalled' && status.detail.includes(winner.name), 'a held desk call identifies the projected winner');
      ok(!watchlist(g, onAir.game, [contest.id]).rows[0].called && watchlist(g, onAir.game, [contest.id]).rows[0].status !== 'CALLED', 'the on-air watchlist hides a held desk call');
      onAir.air([contest.id]);
      const aired = deskStatus(g, contest, onAir.isAired);
      ok(aired.key === 'called' && aired.label === `Called · ${winner.last}`, 'airing updates the label to the projected winner');
      ok(watchlist(g, onAir.game, [contest.id]).rows[0].status === 'CALLED', 'the watchlist updates when the call airs');
      ok(!frozen.deskCallFor(contest.id), 'a frozen preview preserves the earlier desk call state');
      testedAiring = true;
    }
  }
  ok(g.isFinished() && sampled > g.contests.length && testedAiring, `DEMO-1 finishes with every closed race checked throughout the night (t=${g.t}, ${sampled} statuses)`);
}

{
  const g = night('DEMO-1');
  const c = g.contests.find(c => c.model)!;
  const model = c.model!;
  const status = () => deskStatus(g, c, () => false);
  const returns = (counted: number, confidence: number, leaderVotes = 520) => {
    c.total = 1000;
    c.votes = c.cands.map((_, index) => index === 0 ? leaderVotes : index === 1 ? 1000 - leaderVotes : 0);
    c.pctIn = counted;
    c.model = { ...model, pLeader: confidence, winner: 1, p: 0.2, callConfidence: 0.2 };
  };
  ok(status().key === 'closedPolls', 'polls open before closing');
  g.t = c.closeT;
  ok(status().key === 'awaiting', 'the race awaits votes at poll close');
  const threshold = g.deskCallThreshold!;
  returns(0.049, 0.99);
  ok(status().key === 'early', 'a race under 5% counted is too early even with high confidence');
  returns(0.05, 0.599);
  ok(status().key === 'early', 'model confidence under 60% is too early');
  returns(0.05, 0.6);
  ok(status().label === `Leaning ${c.cands[1].last} · 60%`, 'the lean names the model leader at the 60% boundary');
  returns(0.3, 0.85);
  ok(status().key === 'almost', '85% confidence is almost ready');
  returns(0.3, threshold - 0.001);
  ok(threshold < 0.85 || status().detail.includes('call threshold'), 'almost ready explains the desk’s own threshold');
  returns(0.3, threshold);
  ok(status().key === 'almost' && status().detail.includes('has yet to issue a call'), 'reaching the threshold still waits for a desk call');
  returns(0.499, 0.7, 504);
  ok(status().key === 'close', 'a narrow margin before half is counted is close');
  returns(0.5, 0.7, 504);
  ok(status().key === 'tooClose', 'under 2 points at half counted with the model under 75% is too close to call');
  returns(0.5, 0.8, 504);
  ok(status().key === 'close', 'a confident model keeps a tight race at close, not too close');
  returns(0.5, 0.7, 510);
  ok(status().key === 'close', 'a margin of exactly two points is close');
  returns(0.3, 0.55, 600);
  ok(status().key === 'close', 'an unsure model with 30% counted reads close, not too early');
  returns(0.29, 0.55, 600);
  ok(status().key === 'early', 'an unsure model under 30% counted is too early');
}

console.log(`broadcaster clock tests passed (${checks} checks)`);
