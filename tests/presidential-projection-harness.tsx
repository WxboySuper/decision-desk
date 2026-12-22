// Development-only browser fixture. Vite's production entry remains index.html.
// ?case=exact (default): 269 + one Nebraska district elector = 270.
// ?case=state: 269 + Ohio's 17 electors = 286.
// ?case=saved: restore a game already at 270; no projection should replay.
// ?case=final: the decisive district is the final uncalled race in the whole game.
// ?case=live: the clock starts running and should pause through both graphics.
// Add &party=R for the Republican nominee / red winner screen.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Desk } from '../src/ui/App';
import { PresidentialProjection } from '../src/ui/PresidentialProjection';
import { presidentialCandidateKey } from '../src/ui/presidential-projection';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';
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

const params = new URLSearchParams(location.search);
const mode = params.get('case') ?? 'exact';
const party = params.get('party') === 'R' ? 'R' : 'D';
const candidateIndex = party === 'D' ? 0 : 1;
const scenario = generateScenario({ seed: 'PRESIDENTIAL-PROJECTION-QA', network: 'Decision Desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: mode === 'live' ? 'live' : 'turn', turnMinutes: 10 });
const decisiveId = mode === 'state' ? 'PRES-OH' : 'PRES_CD-NE-1';
const decisive = scenario.contests.find(c => c.id === decisiveId);
if (!decisive) throw new Error(`Fixture missing ${decisiveId}`);
const national = scenario.contests.find(c => c.kind === 'PRES')!.cands[candidateIndex];

// Keep every race pending while retaining the actual geography and generated votes.
// This lets either party be called in the fixture without a completed race immediately
// settling it as a miscall. No production generator or application behavior is changed.
for (const contest of scenario.contests) for (const unit of contest.units) {
  unit.batches[unit.batches.length - 1].t += 10000;
}
scenario.endT = Math.max(...scenario.contests.flatMap(c => c.units.flatMap(u => u.batches.map(b => b.t))));
let game = new Game(scenario);
const fixtureTime = Math.max(...game.contests.map(c => c.closeT)) + 30;
if (scenario.playMode === 'live') game.jumpTo(fixtureTime);
else while (game.t < fixtureTime) game.endTurn();

// Solve an exact 269-elector subset of real statewide races; district votes remain free
// for the threshold action, exercising the game's actual Maine/Nebraska split allocation.
const paths = new Map<number, Contest[]>([[0, []]]);
for (const contest of game.contests.filter(c => c.kind === 'PRES' && c.id !== decisiveId)) {
  for (const [sum, path] of [...paths]) {
    const next = sum + contest.ev;
    if (next <= 269 && !paths.has(next)) paths.set(next, [...path, contest]);
  }
}
const preload = paths.get(269);
if (!preload) throw new Error('Could not construct 269-EV fixture');
for (const contest of preload) {
  const result = game.call(contest.id, candidateIndex);
  if (!result.ok) throw new Error(result.reason);
}
if (mode === 'final') for (const contest of game.contests) {
  if (contest.id !== decisiveId && !game.calls.has(contest.id)) game.call(contest.id, 1 - candidateIndex);
}
if (mode === 'saved') {
  game.call(decisiveId, candidateIndex);
  game = Game.restore(scenario, game.snapshot());
}
if (mode === 'live') {
  game.autoPause = { ready: false, rival: false, close: false };
  game.setSpeed(0);
  game.setPlaying(true);
}

// Opt-in, visible development diagnostics. RAF gaps measure main-thread frame delivery;
// they are not a claim to measure compositor-only dropped frames or video frame rate.
function FrameTimingProbe() {
  const [summary, setSummary] = useState('Waiting for projection');
  useEffect(() => {
    let frame = 0, previousFrame = 0, previousSample = 0, startedAt = 0, appearedAt = 0;
    let observed: Element | null = null, running = false, needsStart = false, nextUpdate = 0;
    let sampleCount = 0, worstGap = 0, longFrames = 0, estimatedMisses = 0, baseline = 1000 / 60;
    let readyDelay = 0;
    const idleIntervals: number[] = [];
    const replay = (event: MouseEvent) => {
      const button = (event.target as Element | null)?.closest('button');
      if (button?.textContent?.trim() === 'Replay animation' && !button.disabled) { appearedAt = performance.now(); needsStart = true; }
    };
    const measure = (now: number) => {
      const art = document.querySelector('.pres-projection-art');
      const delta = previousFrame ? now - previousFrame : 0;
      previousFrame = now;
      if (art !== observed) {
        observed = art; appearedAt = now; needsStart = !!art; running = false;
      }
      if (!running && delta > 0 && delta < 50) {
        idleIntervals.push(delta);
        if (idleIntervals.length > 90) idleIntervals.shift();
      }
      if (needsStart && art?.getAttribute('data-ready') === 'true') {
        const sorted = [...idleIntervals].sort((a, b) => a - b);
        baseline = sorted.length >= 6 ? sorted[Math.floor(sorted.length / 2)] : 1000 / 60;
        readyDelay = now - appearedAt;
        startedAt = now; previousSample = now; nextUpdate = now;
        sampleCount = worstGap = longFrames = estimatedMisses = 0;
        needsStart = false; running = true;
      }
      if (running) {
        const gap = now - previousSample;
        previousSample = now;
        if (gap > 0) {
          sampleCount++; worstGap = Math.max(worstGap, gap);
          if (gap > 50) longFrames++;
          if (gap > baseline * 1.5) estimatedMisses += Math.max(0, Math.round(gap / baseline) - 1);
        }
        const elapsed = now - startedAt;
        if (now >= nextUpdate || elapsed >= 6000) {
          setSummary(`${elapsed >= 6000 ? 'Complete' : 'Measuring'} · ${Math.min(6, elapsed / 1000).toFixed(1)}s\n${sampleCount} RAF samples · ${Math.round(1000 / baseline)}Hz baseline${idleIntervals.length < 6 ? ' (assumed)' : ''}\nWorst interval ${worstGap.toFixed(1)}ms · ${longFrames} over 50ms\nEstimated missed refreshes: ${estimatedMisses}\nPlayback ready after ${readyDelay.toFixed(0)}ms`);
          nextUpdate = now + 250;
        }
        if (elapsed >= 6000) running = false;
      } else if (needsStart && now >= nextUpdate) {
        setSummary('Waiting for decoded assets and font'); nextUpdate = now + 250;
      }
      frame = requestAnimationFrame(measure);
    };
    document.addEventListener('click', replay, true);
    frame = requestAnimationFrame(measure);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('click', replay, true); };
  }, []);
  return <aside aria-label="Development frame timing" style={{ position: 'fixed', top: 12, right: 12, zIndex: 20000, padding: '9px 12px', background: '#091520e8', color: '#fff', border: '1px solid #8394a2', font: '12px/1.5 monospace', whiteSpace: 'pre-line', pointerEvents: 'none' }}><b>RAF frame timing · development only</b><br/>{summary}<br/><small>Main-thread timing; no production telemetry.</small></aside>;
}

const performanceProbe = params.has('perf') && !params.has('inspect') ? <FrameTimingProbe/> : null;
createRoot(document.getElementById('root')!).render(mode === 'preview' ? <StrictMode><PresidentialProjection game={game} announcement={{ candidate: national, candidateKey: presidentialCandidateKey(national), electoralVotes: 270, decisiveContestId: decisiveId }} onContinue={() => { location.href = '/'; }}/>{performanceProbe}</StrictMode> : <StrictMode>
  <div style={{ position: 'fixed', top: 86, right: 12, zIndex: 9999, maxWidth: 440, padding: '8px 12px', background: '#fff8cf', color: '#171717', border: '1px solid #b69f43', font: '12px/1.45 Arial', pointerEvents: 'none' }}>
    <b>Browser fixture · {mode}</b><br/>
    {national.name} ({party}) starts at {mode === 'saved' ? 269 + decisive.ev : 269} called electoral votes.<br/>
    Find a race → search “{decisive.stateName}” → open {decisive.title} → call the {party} candidate twice.<br/>
    Expected: race graphic, then presidential projection at {269 + decisive.ev} EV.{mode === 'saved' ? ' No modal should appear on load.' : ''}
  </div>
  <Desk game={game} onNew={() => location.reload()}/>
  {performanceProbe}
</StrictMode>);
