import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { BALANCE_LAYOUTS, loadBalanceLayout, saveBalanceLayout } from '../src/ui/balance-layout';
import { boardData, primaryNightData } from '../src/ui/broadcast-graphics';
import type { BoardData, ChamberStanding } from '../src/ui/broadcast-graphics-types';
import { BoardGraphic } from '../src/ui/BroadcastBoards';
import { cachedPrimaryStandings } from '../src/sim/primary';

// As we stand in its two layouts, the primary night board, and the saved balance setting.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };
const includes = (markup: string, value: string, message: string) => { checks++; assert.ok(markup.includes(value), `${message}: ${value}`); };
const count = (markup: string, value: string) => markup.split(value).length - 1;
const station = { name: 'Harbor Eleven', color: '#0066aa', accent: '#f2df16' };
const render = (board: BoardData, layout: 'bars' | 'president') =>
  renderToStaticMarkup(<BoardGraphic board={board} station={station} year={2028} layout={layout} />);

const seats = (partial: Partial<ChamberStanding> & Pick<ChamberStanding, 'chamber' | 'label'>): ChamberStanding =>
  ({ d: 0, r: 0, other: 0, needed: 0, total: 0, uncalled: 0, clinched: null, ...partial });
const presidency = (d: number, r: number) => seats({ chamber: 'PRES', label: 'PRESIDENT', d, r, needed: 270, total: 538 });
const senate = (d: number, r: number, clinched: ChamberStanding['clinched'] = null) => seats({ chamber: 'SEN', label: 'SENATE', d, r, needed: 50, total: 100, clinched });
const house = (d: number, r: number) => seats({ chamber: 'HOU', label: 'HOUSE', d, r, needed: 218, total: 435 });
const governors = (d: number, r: number) => seats({ chamber: 'GOV', label: 'GOVERNORS', d, r, needed: 0, total: 11 });
const asWeStand = (chambers: ChamberStanding[], t: number): BoardData => ({ kind: 'asWeStand', data: { t, chambers, callsAired: 61, contests: 110, pickups: { D: 3, R: 1 } } });

// Mid-night: President 214 D, 187 R, 137 uncalled. Senate, House and governors have their own counts.
const midNight = asWeStand([presidency(214, 187), senate(47, 45), house(176, 189), governors(5, 4)], 582);
// At zero: nothing called. The bars still show the majority line and the uncalled gap.
const atZero = asWeStand([presidency(0, 0), senate(0, 0), house(0, 0), governors(0, 0)], 0);
const clinchedSenate = asWeStand([presidency(214, 187), senate(51, 45, 'D'), house(176, 189), governors(5, 4)], 900);

// Layout A, race bars: one row per chamber, with the majority line on each seated chamber.
{
  const bars = render(midNight, 'bars');
  includes(bars, 'bb-stand-bars', 'race bars layout is rendered');
  ok(count(bars, 'bb-stand-row') === 4, 'race bars has one row per chamber');
  includes(bars, '50 WITH TIEBREAKER / 51', 'senate note shows 50 with tiebreaker and 51');
  ok(count(bars, '<s style') === 3, 'majority line on President, Senate and House, not governors');
  includes(bars, 'bb-stand-block" data-party="D"', 'Democratic solid block');
  includes(bars, 'bb-stand-block" data-party="R"', 'Republican solid block');
  includes(bars, '137 UNCALLED', 'the presidency shows uncalled electoral votes');
  ok(!bars.includes('NaN'), 'mid-night bars have no NaN');
}

// Layout B, President first: the presidency large, other chambers as cards, and seats to win.
{
  const first = render(midNight, 'president');
  includes(first, 'bb-stand-president', 'President first layout is rendered');
  includes(first, '56 to win', 'Democrats need 56 more electoral votes');
  includes(first, '83 to win', 'Republicans need 83 more electoral votes');
  ok(count(first, 'bb-stand-card"') === 3, 'Senate, House and governors are cards');
  includes(first, 'REPUBLICANS', 'Republicans are named in the hero');
}

// At zero: both layouts render every chamber with zeros and the full uncalled count.
{
  const zeroBars = render(atZero, 'bars');
  includes(zeroBars, '538 UNCALLED', 'zero bars show all electoral votes uncalled');
  ok(!zeroBars.includes('NaN') && !zeroBars.includes('undefined'), 'zero bars have no NaN or undefined');
  const zeroFirst = render(atZero, 'president');
  includes(zeroFirst, '270 to win', 'zero President-first shows 270 to win');
  ok(!zeroFirst.includes('NaN') && !zeroFirst.includes('undefined'), 'zero President-first has no NaN or undefined');
}

// Clinched control keeps its tag in both layouts; the other chambers keep their own counts.
{
  includes(render(clinchedSenate, 'bars'), 'CLINCHED · D', 'clinched state shows in race bars');
  includes(render(clinchedSenate, 'president'), 'CLINCHED · D', 'clinched state shows in President first');
}

// Primary night: a real primary (two parties), delegates to win per party, and tonight's states.
{
  const game = CycleGame.start({
    seed: 'BCR-STAND-LAYOUT',
    cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    modes: { pres: true, sen: false, hou: false },
    network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {},
  }).primary;
  game.t = Math.min(...game.contests.map(contest => contest.closeT));
  const data = primaryNightData(game);
  ok(data.parties.length === 2 && data.parties.every(party => party.needed > 0), 'primary night has delegates to win for each party');
  ok(data.parties.every(party => party.rows.length <= 4), 'each party shows at most four candidates');
  ok(data.states.length > 0 && data.states.length <= 12, 'tonight’s states are listed and capped');
  ok(data.states.every(state => ['called', 'leading', 'toClose', 'counting'].includes(state.status)), 'every state has a status');
  const board = boardData('primaryNight', game, game);
  ok(board.kind === 'primaryNight', 'the primary night board is built from the game');
  const markup = renderToStaticMarkup(<BoardGraphic board={board} station={station} year={2028} />);
  includes(markup, 'DEMOCRATIC DELEGATES', 'primary night names the Democratic delegates');
  includes(markup, 'REPUBLICAN DELEGATES', 'primary night names the Republican delegates');
  includes(markup, 'TO WIN', 'primary night shows delegates to win');
  includes(markup, 'TONIGHT', 'primary night shows tonight’s states');
  ok(!markup.includes('NaN'), 'primary night has no NaN');
}

// The balance setting: race bars by default, saved, and read back; an unknown stored value means race bars.
{
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  ok(loadBalanceLayout() === 'bars', 'race bars is the default');
  saveBalanceLayout('president');
  ok(loadBalanceLayout() === 'president', 'President first is saved and read back');
  store.set('dd.broadcast.balanceLayout', 'something-else');
  ok(loadBalanceLayout() === 'bars', 'an unknown stored value falls back to race bars');
  ok(BALANCE_LAYOUTS.map(option => option.label).join(' / ') === 'Race bars / President first', 'the setting offers both layouts');
  delete (globalThis as { localStorage?: unknown }).localStorage;
}

// Primary night bars: a bar is the delegates won over the number to win, nothing else, so a candidate
// with no delegates has an empty bar even when they lead in projections. Candidates rank by delegates,
// then states won, then votes counted, so a state winner is never hidden behind "+N MORE".
{
  const game = CycleGame.start({
    seed: 'BCR-PRIMARY-NIGHT-BARS', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    modes: { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
  }).primary;
  const first = Math.min(...game.contests.map(contest => contest.closeT));
  let barChecks = 0;
  let orderChecks = 0;
  for (let t = first; t <= first + 4000; t += 120) {
    game.runTo(t);
    const data = primaryNightData(game);
    for (const party of data.parties) {
      const standing = cachedPrimaryStandings(game, party.party);
      const expectedOrder = [...standing.rows]
        .sort((a, b) => b.allocated - a.allocated || b.wins - a.wins || b.votes - a.votes || a.index - b.index)
        .slice(0, party.rows.length).map(row => row.index);
      ok(JSON.stringify(party.rows.map(row => row.index)) === JSON.stringify(expectedOrder),
        `primary night ranks ${party.party} by delegates, states won, then votes at t=${t}: shown ${party.rows.map(row => row.last).join(',')}`);
      orderChecks++;
      ok(data.states.length <= 6, `primary night shows at most six states so both party panels fit: ${data.states.length}`);
    }
    if (barChecks === 0 && data.parties.some(party => party.rows.some(row => row.delegates === 0))) {
      const markup = renderToStaticMarkup(<BoardGraphic board={{ kind: 'primaryNight', data }} station={station} year={2028} />);
      ok(!markup.includes('<em style'), 'primary night bars show delegates only, with no striped estimate segment');
      ok(!markup.includes('ELECTION NIGHT'), 'primary night footer does not say election night');
      const withBars = renderToStaticMarkup(<BoardGraphic board={{ kind: 'primaryNight', data }} station={station} year={2028} bars />);
      ok(!withBars.includes('bb-footer'), 'with the lower scroll bar on air, the board drops its station footer');
      ok(markup.includes('bb-footer'), 'with the lower scroll bar off, the board keeps its station footer');
      includes(markup, 'PRIMARY SEASON', 'primary night footer says primary season');
      barChecks++;
    }
  }
  ok(orderChecks > 0 && barChecks > 0, 'the primary night bar and ranking checks ran');
}

// The primary night header kicker wraps to three lines. Keep its line box within the 13cqh header at both broadcast sizes.
{
  const css = readFileSync(new URL('../src/ui/broadcast-boards.css', import.meta.url), 'utf8');
  const rule = css.match(/#root \.bb-kind-primaryNight\.bb-restyled \.bb-kicker\s*\{([^}]*)\}/)?.[1] ?? '';
  ok(/font-size:\s*calc\(1\.5\s*\*\s*var\(--graphic-unit\)\)/.test(rule), 'primary-night kicker uses a size that fits the header');
  ok(/line-height:\s*1\.05/.test(rule), 'primary-night kicker keeps a compact line height');
  ok(/padding-block:\s*calc\(\.25\s*\*\s*var\(--graphic-unit\)\)/.test(rule), 'primary-night kicker keeps vertical padding inside the header');
}

console.log(`broadcast stand layout: ${checks} checks passed`);
