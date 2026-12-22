// Development-only browser fixture. Vite's production entry remains index.html.
// ?case=preview: directly play Ohio's presidential call; &party=R / &state=DC vary it.
// ?case=house plays KY-03. Add &state=VT for an at-large seat, or &state=OH&district=2.
// ?case=senate / split / long: exercise other races and unusually long names.
// ?case=correction: a settled miscall must retain the correction graphic.
// ?case=final / live / saved: retain the interactive call-flow regression fixtures.
// Add &inspect=1 to freeze the animation at a chosen frame.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Desk } from '../src/ui/App';
import { CallGraphic } from '../src/ui/CallGraphic';
import { callGraphicTiming } from '../src/ui/call-graphic-timing';
import { Ctx } from '../src/ui/store';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import '../src/ui/styles.css';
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
import '../src/ui/bcr-studio-projections.css';
import '../src/ui/studio-boards-calls.css';
import '../src/ui/studio-boards-projections.css';

const params = new URLSearchParams(location.search);
const mode = params.get('case') ?? 'final';
const direct = ['reference', 'preview', 'senate', 'house', 'split', 'long', 'correction'].includes(mode);
const party = mode === 'reference' || params.get('party') === 'R' ? 'R' : 'D';
const candidateIndex = party === 'D' ? 0 : 1;
const race = params.get('race') ?? mode;
const defaultHouse = race === 'house' && !params.has('state');
const state = mode === 'reference' ? 'IN' : direct ? params.get('state')?.toUpperCase() || (defaultHouse ? 'KY' : 'OH') : 'OH';
const district = params.get('district')?.padStart(2, '0') ?? (defaultHouse ? '03' : undefined);
const scenario = generateScenario({ seed: 'DECISION-DESK-PRACTICE-2028', network: 'Decision Desk', modes: { pres: true, sen: direct, hou: direct }, assist: 'rookie', playMode: mode === 'live' ? 'live' : 'turn', turnMinutes: 10 });
const selected = race === 'senate'
  ? scenario.contests.find(c => c.id === `SEN-${state}`) ?? scenario.contests.find(c => c.kind === 'SEN')
  : race === 'house'
    ? scenario.contests.find(c => c.kind === 'HOU' && c.state === state && (!district || c.label === `${state}-${district}`))
    : race === 'split'
      ? scenario.contests.find(c => c.id === 'PRES_CD-NE-1')
      : scenario.contests.find(c => c.id === `PRES-${state}`);
if (!selected) throw new Error(`Fixture race missing: ${race}`);
const contestId = selected.id;

if (direct) {
  // Retain a statewide race for split-district national-ticket normalization. Delay only
  // the final batch so either party can be previewed without an immediate resolved miscall.
  scenario.contests = scenario.contests.filter(c => c.id === contestId || c.id === 'PRES-OH' || selected.kind === 'HOU' && c.kind === 'HOU' && c.state === selected.state);
  for (const contest of scenario.contests) for (const unit of contest.units) {
    unit.batches[unit.batches.length - 1].t += 10000;
  }
  if (mode === 'long' || params.has('long')) for (const contest of scenario.contests) {
    contest.cands[candidateIndex] = { ...contest.cands[candidateIndex], name: 'Alexandria Catherine Montgomery-Worthington', last: 'Montgomery-Worthington' };
  }
} else {
  scenario.contests = scenario.contests.filter(c => c.id === 'PRES-OH' || mode !== 'final' && c.id === 'PRES-PA');
}
scenario.endT = Math.max(...scenario.contests.flatMap(c => c.units.flatMap(u => u.batches.map(b => b.t)))) + 1;
let game = new Game(scenario);
const fixtureTime = direct ? selected.closeT + 30 : 170;
if (mode === 'live') game.jumpTo(fixtureTime);
else while (game.t < fixtureTime) game.endTurn();
if (mode === 'saved') { game.call('PRES-OH', 0); game = Game.restore(scenario, game.snapshot()); }
if (mode === 'live') { game.setSpeed(0); game.setPlaying(true); }

if (mode === 'reference') {
  // Reference data only: the live game always supplies its own candidates and returns.
  for (const race of game.contests) {
    race.cands[0] = { ...race.cands[0], name: 'Joe Biden', last: 'Biden' };
    race.cands[1] = { ...race.cands[1], name: 'Donald Trump', last: 'Trump' };
  }
  selected.votes = selected.cands.map((_, index) => index === 0 ? 78470 : index === 1 ? 146504 : 5061 / (selected.cands.length - 2));
  selected.total = 230035; selected.pctIn = 230035 / 3070000;
  if (selected.model) {
    selected.model.remaining = 2839965;
    selected.model.projTotal = 3070000;
  }
  const expected = selected.units.reduce((sum, unit) => sum + unit.expected, 0);
  selected.units.forEach(unit => { unit.expected = unit.expected / expected * 3070000; });
  for (const [party, name, file] of [['D','Joe Biden','biden.png'],['R','Donald Trump','trump.jpg']]) {
    localStorage.setItem(`decision-desk:portrait:${party}:${name}`, `/tests/assets/state-projection/${file}`);
  }
}

if (direct) {
  const result = game.call(contestId, candidateIndex);
  if (!result.ok) throw new Error(result.reason);
  if (mode === 'correction') game.calls.get(contestId)!.verdict = 'miscall';
  const returnToGame = () => { location.href = '/'; };
  createRoot(document.getElementById('root')!).render(<StrictMode>
    <Ctx.Provider value={{ game, mp: null, selected: contestId, select: () => {}, view: 'broadcast', setView: () => {}, openReport: () => {}, openSaves: () => {} }}>
      <CallGraphic game={game} contestId={contestId} onContinue={returnToGame}/>
    </Ctx.Provider>
  </StrictMode>);
} else {
  createRoot(document.getElementById('root')!).render(<StrictMode><Desk game={game} onNew={() => location.reload()}/></StrictMode>);
}

// Optional visible inspection controls are confined to this development entrypoint.
if (params.has('inspect')) {
  const inspection = document.createElement('aside');
  inspection.style.cssText = 'position:fixed;top:8px;left:8px;z-index:20000;background:#fff;color:#111;padding:10px;font:12px Arial;display:flex;align-items:center;gap:10px;';
  const label = document.createElement('label');
  label.textContent = 'Animation frame ';
  const select = document.createElement('select');
  const timing = callGraphicTiming(selected);
  const frames = selected.kind === 'HOU'
    ? [[200, 'Flag wipe'], [950, 'State districts'], [1250, 'District zoom'], [1850, 'District highlighted'], [3000, 'Winner card'], [timing.resultsMs, 'Results and district map']] as const
    : [[200, 'Flag wipe'], [800, 'State title'], [1850, 'Projection check'], [3000, 'Winner card'], [timing.resultsMs, 'Results and county map']] as const;
  for (const [time, title] of frames) {
    const option = document.createElement('option'); option.value = String(time); option.textContent = title; select.append(option);
  }
  select.value = '3000';
  const range = document.createElement('input');
  range.type = 'range'; range.min = '0'; range.max = String(timing.autoAdvanceMs); range.step = '10'; range.value = '3000';
  range.setAttribute('aria-label', 'Animation time in milliseconds');
  const time = document.createElement('output');
  let frameTime = 3000;
  const setTime = (value: number) => { frameTime = value; range.value = String(value); time.value = `${value}ms`; };
  select.onchange = () => setTime(Number(select.value));
  range.oninput = () => setTime(Number(range.value));
  setTime(frameTime);
  const freeze = () => {
    const art = document.querySelector('[data-state-call-art], [data-house-call-art]');
    if (art?.getAttribute('data-ready') === 'true') {
      const layer = art.closest('.state-call-animation-layer');
      if (layer?.getAttribute('data-landed') === 'true') layer.setAttribute('data-landed', 'false');
      for (const animation of (layer ?? art).getAnimations({ subtree: true })) { animation.pause(); animation.currentTime = frameTime; }
    }
    requestAnimationFrame(freeze);
  };
  label.append(select); inspection.append(label, range, time); document.body.append(inspection);
  requestAnimationFrame(freeze);
}
