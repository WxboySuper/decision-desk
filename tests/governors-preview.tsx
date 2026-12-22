// Local review fixture; this entrypoint is excluded from the production build.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/styles.css';
import { Desk } from '../src/ui/App';
import { CallGraphic } from '../src/ui/CallGraphic';
import { Ctx } from '../src/ui/store';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import '../src/ui/desk-theme.css';
import '../src/ui/dark-mode.css';
import '../src/ui/maps.css';
import '../src/ui/broadcast.css';
import '../src/ui/chamber.css';
import '../src/ui/presidential-totals.css';
import '../src/ui/call-graphic.css';
import '../src/ui/state-call-projection.css';
import '../src/ui/presidential-projection.css';
import '../src/ui/election-bulletins.css';

const params = new URLSearchParams(location.search);
const game = new Game(generateScenario({ seed: 'GOVERNOR2028', network: 'Decision Desk', assist: 'rookie', playMode: 'turn', turnMinutes: 5, modes: { pres: false, sen: false, hou: false, gov: true } }));
while (game.t < (params.get('case') === 'turn' ? 115 : 180)) game.endTurn();
const noop = () => {};
if (params.get('case') === 'call') {
  const contest = game.byId.get('GOV-NC')!;
  game.call(contest.id, contest.model!.winner);
  createRoot(document.getElementById('root')!).render(<StrictMode><Ctx.Provider value={{ game, mp: null, selected: contest.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><CallGraphic game={game} contestId={contest.id} onContinue={() => { location.href = '/tests/governors-preview.html'; }}/></Ctx.Provider></StrictMode>);
} else {
  createRoot(document.getElementById('root')!).render(<StrictMode><Desk game={game} onNew={() => { location.href = '/'; }}/></StrictMode>);
}
