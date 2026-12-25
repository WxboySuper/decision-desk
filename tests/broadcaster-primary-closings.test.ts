import { CycleGame } from '../src/sim/cycle-game';
import { POLLS_COUNTDOWN_MINUTES, SPEEDS } from '../src/sim/engine';
import { applyEvents, emptyFeed } from '../src/ui/broadcaster-feed';
import { closingAt, earliestStop, nextClosingStop, stepClock } from '../src/ui/broadcaster-clock';
import { linkSkipCap, nextNightStop, nightAt, skipDeadTime } from '../src/ui/broadcaster-primary';
import { releaseHoldForPlay } from '../src/ui/broadcaster-play';
import type { FeedItem } from '../src/ui/broadcaster-types';

let checks = 0;
function ok(condition: unknown, message: string) { checks++; if (!condition) throw new Error(message); }

/** A produced primary season, as the solo control room runs it: observer on, full cycle, both parties. */
function makeSeason(seed: string) {
  return CycleGame.start({
    seed,
    cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    modes: { pres: true, sen: false, hou: false },
    network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {},
  }).primary;
}

const primaryCloses = (game: ReturnType<typeof makeSeason>) =>
  [...new Set(game.contests.filter(contest => contest.primary).map(contest => contest.closeT))].sort((a, b) => a - b);

// 1. The clock holds at every primary poll closing's countdown moment, and deals with the feed the way the desk does.
{
  const game = makeSeason('PRIMARY-CR-HOLDS');
  const expected = primaryCloses(game);
  game.setSpeed(SPEEDS.length - 1);
  game.setPlaying(true);
  const released = new Set<number>();
  const nights = new Set<string>();
  let feed = emptyFeed();
  const holds: { closeT: number; t: number }[] = [];
  for (let guard = 0; !game.isFinished() && guard < 500_000; guard++) {
    const step = stepClock(game, 0.25, { holdAt: earliestStop(nextNightStop(game, nights), nextClosingStop(game, released)), stopAt: null });
    feed = applyEvents(feed, game.observerEvents().events, game, 'Test desk');
    if (step === 'held') {
      const closeT = closingAt(game, released);
      if (closeT !== null) { holds.push({ closeT, t: game.t }); released.add(closeT); }
      const night = nightAt(game, nights);
      if (night) nights.add(night.date);
      game.setPlaying(true);
    }
    if (game.playing && !game.isFinished()) skipDeadTime(game, nights, released);
  }
  ok(game.isFinished(), 'the primary season plays to the end');
  ok(JSON.stringify(holds.map(hold => hold.closeT)) === JSON.stringify(expected),
    `the clock holds at every primary poll closing, in order (${holds.map(hold => hold.closeT)} vs ${expected})`);
  ok(holds.every(hold => Math.abs(hold.t - (hold.closeT - POLLS_COUNTDOWN_MINUTES)) < 1e-6),
    'each primary closing hold sits on its countdown moment, five seconds before the polls close');

  // The countdown animation needs a closing feed item for each hold, labelled with the party's primary.
  for (const hold of holds) {
    const item = feed.items.find((entry): entry is Extract<FeedItem, { kind: 'closing' }> => entry.kind === 'closing' && entry.closeT === hold.closeT);
    ok(item !== undefined, `the primary closing at ${hold.closeT} has a closing feed item for the countdown`);
    ok(item!.states.every(state => state.offices.length > 0 && state.offices.every(office => /primary$/.test(office))),
      `the primary closing at ${hold.closeT} is labelled by party primary`);
  }
}

// 2. Play at a primary closing hold plays through it; the clock runs on to the next stop instead of pausing again.
{
  const game = makeSeason('PRIMARY-CR-PLAY');
  const expected = primaryCloses(game);
  game.setSpeed(SPEEDS.length - 1);
  game.setPlaying(true);
  const released = new Set<number>();
  const nights = new Set<string>();
  let held: number | null = null;
  for (let guard = 0; guard < 500_000 && held === null && !game.isFinished(); guard++) {
    const step = stepClock(game, 0.25, { holdAt: earliestStop(nextNightStop(game, nights), nextClosingStop(game, released)), stopAt: null });
    if (step === 'held') {
      const night = nightAt(game, nights);
      if (night) { nights.add(night.date); game.setPlaying(false); held = -1; break; }
      held = closingAt(game, released);
    }
    if (game.playing && !game.isFinished()) skipDeadTime(game, nights, released);
  }
  ok(held !== null, 'the clock reaches a primary hold before the first closing');
  // A night hold is released by Play too.
  if (held === -1) {
    const heldAt = game.t;
    releaseHoldForPlay(game, released, nights);
    game.setPlaying(!game.playing);
    stepClock(game, 0.25, { holdAt: earliestStop(nextNightStop(game, nights), nextClosingStop(game, released)), stopAt: null });
    ok(game.t > heldAt + 1e-9, 'Play at a primary night opening lets the night run on past that opening');
  } else {
    const closeT = held!;
    ok(expected.includes(closeT), 'the hold is on a primary closing');
    const heldAt = game.t;
    releaseHoldForPlay(game, released, nights);
    ok(released.has(closeT), 'Play releases the primary closing it is holding');
    game.setPlaying(!game.playing);
    stepClock(game, 0.25, { holdAt: earliestStop(nextNightStop(game, nights), nextClosingStop(game, released)), stopAt: null });
    ok(game.t > heldAt + 1e-9, 'Play at a primary closing lets the night run on, not pause again at once');
  }
}

// 3. A room director's manual skip to the next closing is sent as the countdown moment, not the close itself.
{
  const game = makeSeason('PRIMARY-CR-SKIP');
  const [first, second] = primaryCloses(game);
  const none = new Set<number>();
  const openT = nextNightStop(game, new Set())!;
  ok(linkSkipCap(game, 'closing', game.t, none) === openT, 'before the first night a skip goes to its opening card');
  ok(linkSkipCap(game, 'closing', openT, none) === first! - POLLS_COUNTDOWN_MINUTES, 'on a night, skip to closing sends the countdown moment');
  ok(linkSkipCap(game, 'closing', first! - POLLS_COUNTDOWN_MINUTES, new Set([first!]))! <= second! - POLLS_COUNTDOWN_MINUTES,
    'after a released closing the skip goes to the next stop');
}

console.log(`Primary control-room closings: ${checks} checks passed.`);
