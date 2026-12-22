import { useEffect, useState, type ReactNode } from 'react';
import type { CycleGame } from '../sim/cycle-game';
import { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { BroadcasterDesk } from './BroadcasterDesk';
import { clearSession, loadSession, type BroadcasterSession, type BroadcasterSessionState } from './broadcaster-session';
import { consumeStageResume, isStageResumeArmed, stageSessionAgrees } from './resume-after-update';

/** One stage of a full cycle run from the control room. The stage saves itself like any broadcaster night, keyed by
 *  its game's seed, and a refresh offers to resume it. `restore` swaps the saved game in before the desk opens. */
function ProducedStage({ seed, cycleSeed, currentT, label, fresh, restore, children }: {
  seed: string; cycleSeed: string; currentT: number; label: string; fresh: boolean;
  restore: (saved: BroadcasterSession) => void;
  children: (state: BroadcasterSessionState | undefined) => ReactNode;
}) {
  // After an update, the open stage resumes its own session without asking, if the session was saved at the same sim
  // minute as the restored cycle. Otherwise the cycle save stands alone, as on any other load.
  const [auto] = useState<BroadcasterSessionState | undefined>(() => {
    if (!isStageResumeArmed(cycleSeed)) return undefined;
    const session = loadSession(seed);
    if (!session || !stageSessionAgrees(session.snapshot, currentT)) return undefined;
    try { restore(session); return session.state; } catch { return undefined; }
  });
  useEffect(() => { consumeStageResume(cycleSeed); }, [cycleSeed]);
  const [saved] = useState(() => !auto && fresh ? loadSession(seed) : null);
  const [choice, setChoice] = useState<'asking' | 'ready'>(saved ? 'asking' : 'ready');
  const [state, setState] = useState<BroadcasterSessionState | undefined>(auto);
  const [error, setError] = useState('');
  if (choice === 'asking' && saved) {
    const minutes = Math.max(0, Math.round((Date.now() - saved.savedAt) / 60_000));
    const resume = () => {
      try { restore(saved); setState(saved.state); setChoice('ready'); }
      catch { setError("Couldn't resume this stage (the app changed since it was saved). It is kept in Saves until you delete it."); }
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
  return <ProducedStage seed={seed} cycleSeed={cycle.setup.seed} currentT={cycle.primary.t} label="PRIMARIES OF YOUR CYCLE" fresh={cycle.primary.t < 0}
    restore={saved => { cycle.primary = Game.restore(cycle.season, saved.snapshot); }}>
    {state => <BroadcasterDesk key={seed} game={cycle.primary} initialState={state} noCrew produced={{ cycleSeed: cycle.setup.seed }} onNew={onNew} onFinished={{ label: 'On to the conventions →', run: () => onSeasonDone() }}/>}
  </ProducedStage>;
}

/** Election night of a full cycle, run from the control room. */
export function ProducedGeneral({ cycle, onNew }: { cycle: CycleGame; onNew: () => void }) {
  const general = cycle.general!;
  const seed = general.scenario.seed;
  return <ProducedStage seed={seed} cycleSeed={cycle.setup.seed} currentT={general.t} label="ELECTION NIGHT OF YOUR CYCLE" fresh={general.t < 0}
    restore={saved => { cycle.general = Game.restore(general.scenario, saved.snapshot); }}>
    {state => <BroadcasterDesk key={seed} game={cycle.general!} initialState={state} noCrew produced={{ cycleSeed: cycle.setup.seed }} onNew={onNew}/>}
  </ProducedStage>;
}
