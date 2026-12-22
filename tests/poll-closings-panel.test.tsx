import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { ObserverClosing } from '../src/ui/ObserverClosing';
import { PollClosingsPanel } from '../src/ui/PollClosingsPanel';
import { closingsAt } from '../src/ui/election-bulletins';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };

const game = new Game(generateScenario({ seed: 'BCR-PC-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const closeTs = [...new Set(game.contests.filter(contest => !contest.primary).map(contest => contest.closeT))].sort((a, b) => a - b);
const midNight = (closeTs[0] + closeTs[closeTs.length - 1]) / 2;
for (let guard = 0; guard < 20000 && !game.isFinished() && game.t < midNight; guard++) game.stepNextBatch();
ok(game.t >= midNight, 'the observer game steps to mid-night');

const heldCloseT = closeTs.find(closeT => closeT > game.t);
ok(heldCloseT !== undefined, 'a future closing is available to hold');
const markup = renderToStaticMarkup(<PollClosingsPanel game={game} heldCloseT={heldCloseT ?? null} onCue={() => {}} />);
ok((markup.match(/data-close-t=/g) ?? []).length === closeTs.length, 'every distinct closing time has a row');
for (const closeT of closeTs) {
  const mode = closeT === heldCloseT ? 'live' : closeT <= game.t ? 'replay' : 'preview';
  const label = mode === 'live' ? 'Ready countdown (polls close at :00)' : `Ready ${mode} (clock doesn&#x27;t move)`;
  const row = markup.match(new RegExp(`<li class="[^"]*" data-close-t="${closeT}" data-mode="${mode}">[\\s\\S]*?<\\/li>`))?.[0];
  ok(!!row, `${closeT} has the correct ${mode} mode`);
  ok(row?.includes(label), `${closeT} has the ${label} button`);
}
const heldRow = markup.match(new RegExp(`<li class="[^"]*bpc-held[^"]*" data-close-t="${heldCloseT}"`));
ok(!!heldRow, 'the held closing row is highlighted');

const startT = game.t;
const closing = renderToStaticMarkup(<ObserverClosing game={game} closeT={heldCloseT ?? 0} states={closingsAt(game, heldCloseT ?? 0)} advanceClock={false} onDone={() => {}} />);
ok(closing.includes('observer-closing'), 'ObserverClosing renders with clock advancement disabled');
ok(game.t === startT, 'rendering a preview closing leaves the game clock unchanged');

console.log(`poll closings panel tests passed (${checks} checks)`);
