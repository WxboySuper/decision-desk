import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { cachedPrimaryStandings, primaryStandings } from '../src/sim/primary';
import { boardData, boardOffered, delegateCountData } from '../src/ui/broadcast-graphics';
import { makeOnAir } from '../src/ui/broadcaster-onair';
import { BoardGraphic } from '../src/ui/BroadcastBoards';

// The on-air delegate count: both parties on one fitted 16:9 board, no scrolling, estimates labelled,
// a clear state before any delegates are awarded, and the lower scroll bar handled like every board.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };
const includes = (markup: string, value: string, message: string) => { checks++; assert.ok(markup.includes(value), `${message}: ${value}`); };
const station = { name: 'Harbor Eleven', color: '#0066aa', accent: '#f2df16' };

function season(seed: string): CycleGame['primary'] {
  return CycleGame.start({
    seed, cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    modes: { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
  }).primary;
}
const advance = (game: { t: number }, t: number) => { (game as unknown as { advance(t: number): void }).advance(t); game.t = t; };

const game = season('BCR-DELEGATE-COUNT');
const first = Math.min(...game.contests.map(contest => contest.closeT));

// Before any delegates: a clear state, empty bars, and the board is offered in a primary season only.
{
  const data = delegateCountData(game);
  ok(data.parties.length === 2 && data.parties.every(party => party.allocated === 0), 'nothing is awarded before the first count completes');
  const markup = renderToStaticMarkup(<BoardGraphic board={boardData('delegateCount', game, game)} station={station} year={2028} />);
  includes(markup, 'NO DELEGATES AWARDED YET', 'before any delegates the board says so');
  ok(boardOffered('delegateCount', game), 'the delegate count is offered in a primary season');
}

// Estimates: labelled wherever they show, and the striped estimate is named in the legend.
{
  let found = false;
  for (let t = first; t <= first + 4000 && !found; t += 120) {
    advance(game, t);
    const data = delegateCountData(game);
    if (!data.parties.some(party => party.rows.some(row => row.estimated > 0))) continue;
    found = true;
    const markup = renderToStaticMarkup(<BoardGraphic board={{ kind: 'delegateCount', data }} station={station} year={2028} />);
    includes(markup, 'EST', 'estimates are labelled on the bars');
    includes(markup, 'ESTIMATED', 'the legend names estimated delegates');
  }
  ok(found, 'the scenario reaches a moment with estimated delegates');
}

// Live: the on-air picture is its own view of the game, so a board built again later in the night must
// show the current totals, not the first ones it computed.
{
  const live = season('BCR-DELEGATE-LIVE');
  const air = makeOnAir(live as never).game;
  delegateCountData(air);
  advance(live, Math.max(...live.contests.map(contest => contest.closeT)) + 2000);
  for (const party of delegateCountData(air).parties) {
    const truth = primaryStandings(air, party.party);
    ok(truth.allocated > 0 && party.allocated === truth.allocated, `the ${party.party} board total follows the count: ${party.allocated} of ${truth.allocated}`);
    ok(party.rows.every(row => row.delegates === truth.rows[row.index]!.allocated), 'every candidate total is current');
  }
}

// Fit: no more than four candidates per party in a cycle, the rest counted as "+N MORE", and the states
// strip is not part of this board.
{
  advance(game, first + 4000);
  const data = delegateCountData(game);
  for (const party of data.parties) {
    ok(party.rows.length <= 4, `a party shows at most four candidates on the frame: ${party.rows.length}`);
    ok(party.rows.length + party.hidden === cachedPrimaryStandings(game, party.party).rows.length, 'hidden candidates are counted, not dropped');
  }
  const markup = renderToStaticMarkup(<BoardGraphic board={{ kind: 'delegateCount', data }} station={station} year={2028} />);
  ok(!markup.includes('TONIGHT'), 'the delegate count has no states strip');
}

// Ranking: delegates, then states won, then votes counted; the same order the primary night board uses.
{
  for (let t = first; t <= first + 4000; t += 240) {
    advance(game, t);
    const data = delegateCountData(game);
    for (const party of data.parties) {
      const expected = [...cachedPrimaryStandings(game, party.party).rows]
        .sort((a, b) => b.allocated - a.allocated || b.wins - a.wins || b.votes - a.votes || a.index - b.index)
        .slice(0, party.rows.length).map(row => row.index);
      ok(JSON.stringify(party.rows.map(row => row.index)) === JSON.stringify(expected), `ranking matches at t=${t} for ${party.party}`);
    }
  }
}

// Bars: the board follows the lower scroll bar like every other board.
{
  const data = delegateCountData(game);
  const off = renderToStaticMarkup(<BoardGraphic board={{ kind: 'delegateCount', data }} station={station} year={2028} />);
  const on = renderToStaticMarkup(<BoardGraphic board={{ kind: 'delegateCount', data }} station={station} year={2028} bars />);
  includes(off, 'bb-footer', 'with the lower scroll bar off the board keeps its footer');
  ok(!on.includes('bb-footer'), 'with the lower scroll bar on the board drops its footer');
  includes(on, 'bb-bars-on', 'the frame knows the lower scroll bar is on air');
}

console.log(`broadcast delegate count: ${checks} checks passed`);
