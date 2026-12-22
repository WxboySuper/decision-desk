import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { defaultPrimaryOptions, primaryStandings } from '../src/sim/primary';
import { PrimaryStateProjection, PrimaryNominationProjection } from '../src/ui/PrimaryProjection';
import { PrimaryBroadcast, PrimaryDelegates } from '../src/ui/PrimaryBroadcast';
import { Ctx } from '../src/ui/store';
import '../src/ui/styles.css';
import '../src/ui/desk-theme.css';
import '../src/ui/dark-mode.css';
import '../src/ui/maps.css';
import '../src/ui/broadcast.css';
import '../src/ui/call-graphic.css';
import '../src/ui/state-call-projection.css';
import '../src/ui/presidential-projection.css';
import '../src/ui/primary.css';
import '../src/ui/primary-projection.css';

const params = new URLSearchParams(location.search);
if (params.has('silent')) {
      }
const nomination = params.get('case') === 'nomination';
const party = params.get('party') === 'R' ? 'R' : 'D';
const primary = defaultPrimaryOptions(party);
primary.version = 1;
primary.candidates = nomination ? ['Alex Morgan', 'Jordan Ellis'] : ['Alex Morgan', 'Jordan Ellis', 'Morgan Rivera', 'Taylor Brooks'];
const game = new Game(generateScenario({ seed: 'PRIMARY-PROJECTION-PREVIEW', network: 'Decision Desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: 'live', primary }));
const contest = game.contests.find(c => c.state === (params.get('state')?.toUpperCase() ?? 'IA'))!;
if (nomination) game.finishAll(); else game.jumpTo(contest.closeT + 90);
const candidate = nomination ? primaryStandings(game).nominee! : contest.model!.winner;
if (!nomination) game.call(contest.id, candidate);
function Preview() {
  const [open, setOpen] = useState(true), [run, setRun] = useState(0);
  return <Ctx.Provider value={{ game, mp: null, selected: contest.id, select: () => {}, view: 'broadcast', setView: () => {}, openReport: () => {}, openSaves: () => {} }}>
    {nomination ? <main className="primary-workspace"><PrimaryDelegates game={game}/></main> : <PrimaryBroadcast game={game} contest={contest}/>}
    <button className="btn primary" onClick={() => { setRun(value => value + 1); setOpen(true); }}>Replay projection</button>
    {open && (nomination ? <PrimaryNominationProjection key={run} game={game} index={candidate} onClose={() => setOpen(false)}/> : <PrimaryStateProjection key={run} game={game} call={{ id: contest.id, index: candidate, network: 'Decision Desk' }} next={() => setOpen(false)}/>)}
  </Ctx.Provider>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Preview/></StrictMode>);
