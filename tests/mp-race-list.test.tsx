import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Ctx } from '../src/ui/store';
import { LiveSidebar } from '../src/ui/LiveSidebar';

// The multiplayer race list must show only what the room has revealed: a rival network's call
// appears in the row only after the turn that made it has been applied to this client's game.
// Rows carry no call actions, and spectators get none of the desk's call controls.

const noop = () => {};

function makeGame() {
  const game = new Game(generateScenario({
    seed: 'MP-RACE-LIST', network: 'North', humanRivals: ['South'], aiRivalCount: 0,
    modes: { pres: true, sen: false, hou: false, gov: false }, assist: 'rookie', playMode: 'turn', turnMinutes: 10,
  }));
  // Every race has closed, so the default "Polls closed" filter lists them all.
  game.t = Math.max(...game.contests.map(c => c.closeT));
  return game;
}

function render(game: Game, mp: unknown) {
  return renderToStaticMarkup(
    <Ctx.Provider value={{ game, mp, selected: null, select: noop, inspectRace: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop } as never}>
      <LiveSidebar game={game} side="right" />
    </Ctx.Provider>,
  );
}

const host = { you: 'a', spectating: false, host: true };
const guest = { you: 'b', spectating: false, host: false };
const spectator = { you: 'c', spectating: true, host: false };

let checks = 0;
const check = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

// 1. The race list renders for every role, with rows.
for (const [name, mp] of [['host', host], ['guest', guest], ['spectator', spectator]] as const) {
  const game = makeGame();
  const html = render(game, mp);
  check(html.includes('aria-label="Race list"'), `${name} sees the race list`);
  check(html.includes('class="live-row'), `${name} sees race rows`);
}

// 2. Privacy: a rival network's call stays out of every row until this client's game applies it.
for (const [name, mp] of [['host', host], ['guest', guest], ['spectator', spectator]] as const) {
  const game = makeGame();
  const race = game.contests.find(c => c.kind === 'PRES')!;
  const before = render(game, mp);
  check(!before.includes('rival call'), `${name}: no rival call shown before the turn is applied`);
  check(!before.includes('CALLED'), `${name}: no called badge before the turn is applied`);

  game.applyRemoteCalls(0, [{ contestId: race.id, cand: 0 }]);
  const after = render(game, mp);
  check(after.includes('1 rival call'), `${name}: the revealed rival call appears once applied`);
}

// 3. Spectators get no call actions on rows: no call buttons, no call controls.
{
  const game = makeGame();
  const html = render(game, spectator);
  check(!/aria-label="[^"]*\bcall\b/i.test(html), 'spectator rows have no call-labelled controls');
  check(!/<button[^>]*>\s*(Call|Lock|Stage|Project)/i.test(html), 'spectator rows have no call buttons');
}

console.log(`mp race list: ${checks} checks passed`);
