import { useState, type ReactNode } from 'react';
import type { CycleGame } from '../sim/cycle-game';
import { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { BroadcasterDesk } from './BroadcasterDesk';
import { clearSession, loadSession, type BroadcasterSession, type BroadcasterSessionState } from './broadcaster-session';

/** One stage of a full cycle run from the control room. The stage saves itself like any broadcaster night, keyed by
 *  its game's seed, and a refresh offers to resume it. `restore` swaps the saved game in before the desk opens. */
function ProducedStage({ seed, label, fresh, restore, children }: {
  seed: string; label: string; fresh: boolean;
  restore: (saved: BroadcasterSession) => void;
  children: (state: BroadcasterSessionState | undefined) => ReactNode;
}) {
  const [saved] = useState(() => fresh ? loadSession(seed) : null);
  const [choice, setChoice] = useState<'asking' | 'ready'>(saved ? 'asking' : 'ready');
  const [state, setState] = useState<BroadcasterSessionState | undefined>();
  const [error, setError] = useState('');
  if (choice === 'asking' && saved) {
    const minutes = Math.max(0, Math.round((Date.now() - saved.savedAt) / 60_000));
    const resume = () => {
      try { restore(saved); setState(saved.state); setChoice('ready'); }
      catch { clearSession(seed); setError("Couldn't resume this stage (the app changed since it was saved). Start it over."); }
    };
    return <AccessibleDialog className="bcr-resume" ariaLabel="Resume your broadcast" closeOnEscape={false}>
      <div className="bcr-resume-card">
        <small>BROADCASTER · {label}</small>
        <h2>{error ? 'Start over' : 'Resume where you left off?'}</h2>
        <p>{error || `${saved.clock} · saved ${minutes === 0 ? 'just now' : `${minutes} min ago`}`}</p>
        <div className="bcr-resume-actions">
          {!error && <button type="button" className="btn primary" onClick={resume} autoFocus>Resume</button>}
          <button type="button" className="btn" onClick={() => { clearSession(seed); setChoice('ready'); }}>Start over</button>
        </div>
      </div>
    </AccessibleDialog>;
  }
  return <>{children(state)}</>;
}

/** The primaries of a full cycle, run from the control room. */
export function ProducedPrimaries({ cycle, onNew, onSeasonDone }: { cycle: CycleGame; onNew: () => void; onSeasonDone: () => void }) {
  const seed = cycle.primary.scenario.seed;
  return <ProducedStage seed={seed} label="PRIMARIES OF YOUR CYCLE" fresh={cycle.primary.t < 0}
    restore={saved => { cycle.primary = Game.restore(cycle.season, saved.snapshot); }}>
    {state => <BroadcasterDesk key={seed} game={cycle.primary} initialState={state} noCrew onNew={() => { clearSession(seed); onNew(); }} onFinished={{ label: 'On to the conventions →', run: () => { clearSession(seed); onSeasonDone(); } }}/>}
  </ProducedStage>;
}

/** Election night of a full cycle, run from the control room. */
export function ProducedGeneral({ cycle, onNew }: { cycle: CycleGame; onNew: () => void }) {
  const general = cycle.general!;
  const seed = general.scenario.seed;
  return <ProducedStage seed={seed} label="ELECTION NIGHT OF YOUR CYCLE" fresh={general.t < 0}
    restore={saved => { cycle.general = Game.restore(general.scenario, saved.snapshot); }}>
    {state => <BroadcasterDesk key={seed} game={cycle.general!} initialState={state} noCrew onNew={() => { clearSession(seed); onNew(); }}/>}
  </ProducedStage>;
}
