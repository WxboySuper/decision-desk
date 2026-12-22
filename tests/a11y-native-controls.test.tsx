import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Scoreboard } from '../src/ui/Scoreboard';
import { TurnReportModal } from '../src/ui/TurnReport';
import { Wire } from '../src/ui/Wire';
import { Ctx } from '../src/ui/store';

let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  if (!cond) throw new Error('FAILED: ' + msg);
}

const noop = () => {};
const game = new Game(
  generateScenario({
    seed: 'A11Y-CONTROLS-1',
    playMode: 'turn',
    turnMinutes: 10,
    modes: { pres: true, sen: true, hou: true },
    network: 'T',
    assist: 'rookie',
  }),
);

// Advance turns so polls close, votes drop, and rival/wire alerts accumulate.
for (let i = 0; i < 40; i++) game.endTurn();
const callable = game.contests.find((c) => c.kind === 'PRES' && game.t >= c.closeT)!;
ok(!!callable, 'a closed presidential race is available to call');
game.call(callable.id, 0);

const ctx = {
  game,
  selected: callable.id,
  select: noop,
  view: 'scoreboard' as const,
  setView: noop,
  openReport: noop,
  openSaves: noop,
  openHelp: noop,
  mp: null,
};
const render = (el: React.ReactNode) => renderToStaticMarkup(<Ctx.Provider value={ctx}>{el}</Ctx.Provider>);

// 1. Scoreboard: call log rows have native race-title-button, Standings rows remain non-interactive.
{
  const html = render(<Scoreboard game={game} />);
  const callLogSection = html.split('<h4>Your call log</h4>')[1] ?? '';
  const standingsSection = html.split('<h4>Standings</h4>')[1]?.split('</section>')[0] ?? '';
  ok(
    callLogSection.includes(`<button type="button" class="race-title-button">${callable.title}</button>`),
    'Scoreboard call log renders a native race-title-button inside the Race cell',
  );
  ok(!standingsSection.includes('<button'), 'Scoreboard Standings rows do not render buttons');
}

// 2. TurnReportModal: clickable Line items render <li class="clk"><button type="button">, plain items render <li>, vote-drop rows render race-title-button.
{
  const r = game.lastTurn!;
  game.alerts.unshift(
    { id: 990001, t: r.toT, kind: 'call', text: 'CLICKABLE_RECAP_ITEM', contestId: callable.id, major: false },
    { id: 990002, t: r.toT, kind: 'verdict', text: 'STATIC_RECAP_ITEM', major: false },
  );
  const html = render(<TurnReportModal game={game} watermark={0} onContinue={noop} />);
  ok(
    html.includes('<li class="clk"><button type="button">🎙 CLICKABLE_RECAP_ITEM</button></li>'),
    'TurnReportModal renders clickable Line items with a native button inside li.clk',
  );
  ok(
    html.includes('<li>⚖ STATIC_RECAP_ITEM</li>'),
    'TurnReportModal renders non-clickable Line items as plain li without a button',
  );
  const dropsSection = html.split('Biggest new vote drops this turn')[1] ?? '';
  ok(
    dropsSection.includes('<td><button type="button" class="race-title-button">'),
    'TurnReportModal vote-drop rows render a native race-title-button inside the Race cell',
  );
  game.alerts = game.alerts.filter((a) => a.id < 990001);
}

// 3. Wire: .wirelist has ARIA live log attributes; clickable alerts render <button type="button">, non-clickable alerts render <div>.
{
  game.alerts.unshift(
    { id: 990010, t: game.t, kind: 'ready', text: 'CLICKABLE_WIRE_ALERT', contestId: callable.id, major: true },
    { id: 990011, t: game.t, kind: 'info', text: 'STATIC_WIRE_ALERT', major: false },
  );
  const html = render(<Wire game={game} />);
  ok(
    html.includes('<div class="wirelist" role="log" aria-live="polite" aria-relevant="additions" aria-label="Election wire">'),
    'Wire .wirelist includes role="log", aria-live="polite", aria-relevant="additions", and aria-label="Election wire"',
  );
  ok(
    /<button type="button" class="alert k-ready major">[\s\S]*?CLICKABLE_WIRE_ALERT[\s\S]*?<\/button>/.test(html),
    'Wire renders alerts with contestId as native button.alert elements',
  );
  ok(
    /<div class="alert k-info">[\s\S]*?STATIC_WIRE_ALERT[\s\S]*?<\/div>/.test(html),
    'Wire renders alerts without contestId as static div.alert elements',
  );
  game.alerts = game.alerts.filter((a) => a.id < 990010);
}

console.log(`a11y native controls tests passed (${checks} checks)`);
