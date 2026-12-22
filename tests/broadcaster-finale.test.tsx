import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcasterDesk } from '../src/ui/BroadcasterDesk';
import type { DeskLink } from '../src/ui/broadcaster-link';
import type { BroadcastRole } from '../src/shared/broadcast';
import { nightOverState, shouldOpenRecap } from '../src/ui/broadcaster-finale';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const make = (seed: string) => new Game(generateScenario({
  seed, generationVersion: 5, network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', playMode: 'live', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } },
}));

const live = make('BCR-FINALE-1');
ok(nightOverState(live) === null, 'a night still counting has no night-over state');
ok(shouldOpenRecap({ finished: false, busy: false, alreadyShown: false }) === false, 'the recap waits for the count to finish');
ok(shouldOpenRecap({ finished: true, busy: false, alreadyShown: false }) === true, 'the recap opens when the count completes, even with un-aired desk items waiting in the feed');
ok(shouldOpenRecap({ finished: true, busy: false, alreadyShown: true }) === false, 'the recap auto-opens only once');
ok(shouldOpenRecap({ finished: true, busy: true, alreadyShown: false }) === false, 'the recap waits while an on-air graphic is still playing');

live.finishAll();
ok(live.isFinished(), 'the finished night reports complete');
const state = nightOverState(live);
if (!state) throw new Error('a finished election night has a night-over state');
ok(state.over, 'a finished election night has a night-over state');
ok(state.finalVotes.reduce((sum, candidate) => sum + candidate.ev, 0) === 538, 'final electoral votes sum to 538');
ok(state.finalVotes.length >= 2 && state.finalVotes[0]!.ev >= state.finalVotes[1]!.ev, 'final electoral votes are ranked');
if (state.outcome === 'president') ok(state.winnerVotes >= 270, 'an electoral winner has at least 270 votes');
else ok(state.outcome === 'contingent' || state.outcome === 'deadlock', 'a night with no 270 winner is decided by the House');
ok(state.headline.trim().length > 0, 'the night-over state carries a plain result headline');

const render = (role: BroadcastRole) => {
  const link: DeskLink = {
    role, send: noop, ops: [], logReady: true, targetT: () => live.t, playoutNow: () => Date.now(),
    live: true, playing: false, speedIdx: 3,
  };
  return renderToStaticMarkup(<BroadcasterDesk game={live} onNew={noop} link={link} roomBar={<span>crew</span>} />);
};

for (const role of ['director', 'producer', 'graphics'] as const) {
  const html = render(role);
  ok(html.includes('bcr-night-finale'), `${role}: the on-air program is the night-over finale`);
  ok(html.includes('FINAL ELECTORAL VOTES') && html.includes(String(state.winnerVotes)), `${role}: the finale shows the winner's final electoral votes`);
  if (state.winner) ok(html.includes(state.winner.name.split(/\s+/).at(-1)!), `${role}: the finale names the winner`);
  ok(!html.includes('RACES CALLED'), `${role}: the live mid-count map and its race counter are gone`);
  ok(html.includes('Count complete'), `${role}: the clock and finale say the count is complete`);
  ok(html.includes('Recap'), `${role}: the end-of-night banner offers the recall of the recap`);
}

// No 270 winner: the House decides, and the finale still names the result instead of a live map.
const deadlock = make('SHAKEUP32');
deadlock.finishAll();
const house = nightOverState(deadlock);
if (!house) throw new Error('a 269-269 night has a night-over state');
ok(house.outcome === 'contingent', 'a 269-269 night reports a contingent outcome');
ok(house.viaHouse && house.headline.trim().length > 0, 'the contingent finale explains the House decides');

console.log(`broadcaster finale: ${checks} checks passed`);
