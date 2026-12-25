import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { CycleGame } from '../sim/cycle-game';
import type { Game } from '../sim/engine';
import { cyclePartyStandings } from '../sim/primary';
import { PrimaryDesk } from './PrimaryDesk';
import { ObserverPrimaryDesk } from './ObserverPrimaryDesk';
import { ConventionBroadcast } from './ConventionBroadcast';
import { ProducedPrimaries } from './BroadcasterCycle';
import { Portrait } from './Broadcast';
import { ThemeToggle } from './ThemeToggle';
import { ObserverTicker } from './ObserverTicker';
import { ObserverCredits } from './ObserverCredits';
import { adoptCycle, makeRecord, putSave, type SaveRecord } from './saves';
import { SavesDialog } from './SavesDialog';
import type { MpCtx } from './store';
import { useOutputTop } from './ObserverShell';
import { readableInk } from './station-color';

type Props = {
  cycle: CycleGame;
  onNew: () => void;
  onLoadSave: (record: SaveRecord) => void;
  /** Multiplayer: the room drives the clock and saves are off. */
  mp?: MpCtx | null;
  /** Renders the standard general-election desk for the November night. */
  renderGeneral: (game: Game, onNew: () => void) => ReactNode;
};

const partyName = (party: 'D' | 'R') => party === 'D' ? 'Democratic' : 'Republican';
const outcomeText = (outcome: 'clinched' | 'contested' | 'brokered') => outcome === 'clinched' ? 'Clinched before the convention' : outcome === 'contested' ? 'Decided on the first ballot with automatic delegates' : 'Brokered convention';

/**
 * Walks a full election cycle through its stages: primaries, conventions, recap, then the general election night.
 * Every stage change autosaves the whole cycle.
 */
export function CycleDesk({ cycle, onNew, onLoadSave, renderGeneral, mp = null }: Props) {
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick(n => n + 1), []);
  adoptCycle(cycle);
  const stage = cycle.stage;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!mp) putSave(makeRecord(cycle.general ?? cycle.primary, 'Cycle autosave', true, 'cycle-autosave')).catch(() => undefined);
  }, [cycle, stage, mp]);

  if (stage === 'primaries' && cycle.setup.observer?.producing && !mp) {
    return <ProducedPrimaries cycle={cycle} onNew={onNew} onSeasonDone={() => { cycle.beginConventions(); bump(); }}/>;
  }
  if (stage === 'primaries' && cycle.setup.observer && !mp) {
    return <ObserverPrimaryDesk game={cycle.primary} cycleLabel="ELECTION CYCLE · PRIMARIES" onNew={onNew} onSeasonDone={() => { cycle.beginConventions(); bump(); }}/>;
  }
  if (stage === 'primaries') {
    return <PrimaryDesk game={cycle.primary} cycle={cycle} mp={mp} onNew={onNew} onLoadSave={mp ? undefined : onLoadSave} onSeasonDone={() => { cycle.beginConventions(); bump(); }}/>;
  }
  if (stage === 'convention') {
    const conventions = cycle.conventions;
    const result = conventions[Math.min(cycle.conventionIndex, conventions.length - 1)];
    const roster = cycle.season.cycleSeason!.rosters[result.party];
    const convention = <ConventionBroadcast key={result.party} result={result} candidates={roster} year={cycle.season.env.year} onDone={() => { cycle.nextConvention(); bump(); }}/>;
    if (cycle.setup.observer && !mp) return <ObserverCycleFrame cycle={cycle} label={`CONVENTIONS · ${cycle.conventionIndex + 1} OF ${conventions.length}`} onNew={onNew}>{convention}</ObserverCycleFrame>;
    return <div className="app studio-app primary-app cycle-stage">
      <CycleHeader cycle={cycle} label={`Conventions · ${cycle.conventionIndex + 1} of ${conventions.length}`} onNew={onNew} mp={!!mp}/>
      {convention}
    </div>;
  }
  if (stage === 'recap' || stage === 'done') {
    return <CycleRecap cycle={cycle} mp={!!mp} onNew={onNew} onGeneral={() => { cycle.startGeneral(); bump(); }}/>;
  }
  const general = cycle.general!;
  return <GeneralStage cycle={cycle} general={general} onNew={onNew} onLoadSave={onLoadSave} finish={() => { cycle.finish(); bump(); }}>{renderGeneral(general, onNew)}</GeneralStage>;
}

/** The station's broadcast chrome around a cycle stage that has no desk of its own (conventions, recap) while watching. */
export function ObserverCycleFrame({ cycle, label, onNew, children, className = '' }: { cycle: CycleGame; label: string; onNew: () => void; children: ReactNode; className?: string }) {
  const station = cycle.primary.scenario.observer?.station;
  const name = station?.name ?? 'BROADCAST';
  const style = { '--station': station?.color ?? '#1e63d6', '--station-accent': station?.accent ?? station?.color ?? '#1e63d6', '--station-ink': readableInk(station?.color ?? '#1e63d6') } as React.CSSProperties;
  const appRef = useRef<HTMLDivElement>(null);
  useOutputTop(appRef);
  return <div ref={appRef} className={`app studio-app observer-app cycle-stage${className ? ` ${className}` : ''}`} style={style}>
    <header className="top desk-top observer-bar">
      <div className="brand" aria-label={`${name}, election ${cycle.season.env.year}`}><span className="observer-bug-mark" aria-hidden="true"/><div><b>{name}</b><small>ELECTION {cycle.season.env.year} · {label} · DECISION DESK</small></div></div>
      <div className="desk-timeline"><div className="controls observer-controls"><ObserverCredits/><ThemeToggle/><button type="button" className="btn ghost" onClick={() => { if (confirm('Leave this broadcast?')) onNew(); }}>Leave</button></div></div>
    </header>
    <main className="main broadcast-main observer-main">{children}</main>
    <ObserverTicker game={cycle.primary} station={name} recent={[]}/>
  </div>;
}

function CycleHeader({ cycle, label, onNew, mp = false }: { cycle: CycleGame; label: string; onNew: () => void; mp?: boolean }) {
  const [saves, setSaves] = useState(false);
  return <header className="top desk-top primary-top">
    <div className="brand"><span className="desk-star" aria-hidden="true"/><div><b>DECISION DESK</b><small>{cycle.season.network} · {label}</small></div></div>
    <div className="desk-utilities"><ThemeToggle/>{!mp && <button className="btn" onClick={() => setSaves(true)}>Save / load</button>}<button className="btn ghost" onClick={onNew}>{mp ? 'Leave room' : 'New game'}</button></div>
    {saves && <SavesDialog game={cycle.general ?? cycle.primary} onLoad={() => setSaves(false)} onClose={() => setSaves(false)}/>}
  </header>;
}

function GeneralStage({ cycle, general, children, finish, onNew }: { cycle: CycleGame; general: Game; children: ReactNode; finish: () => void; onNew: () => void; onLoadSave: (record: SaveRecord) => void }) {
  const [, setTick] = useState(0);
  useEffect(() => { const timer = setInterval(() => setTick(n => n + 1), 1500); return () => clearInterval(timer); }, []);
  const score = cycle.score();
  const done = (cycle.general ?? general).isFinished();
  const watching = !!cycle.setup.observer;
  return <>
    {children}
    <aside className="cycle-score-chip" aria-label="Election cycle score">
      {watching ? <small>{cycle.setup.observer?.station?.name ?? 'BROADCAST'} · ELECTION CYCLE</small> : <><small>CYCLE SCORE</small><b>{Math.round(score.total)}</b><span>{Math.round(score.primary.points)} primaries · {Math.round(score.general?.points ?? 0)} election night</span></>}
      {done && <button className="btn primary" onClick={finish}>{watching ? 'See the cycle recap →' : 'See your cycle report →'}</button>}
      <button className="btn ghost" onClick={onNew}>New cycle</button>
    </aside>
  </>;
}

/** `passive`: a watch party moves on by itself, so the recap has no buttons of its own. */
export function CycleRecap({ cycle, onNew, onGeneral, mp = false, passive = false, frame = true }: { cycle: CycleGame; onNew: () => void; onGeneral: () => void; mp?: boolean; passive?: boolean; frame?: boolean }) {
  const season = cycle.season.cycleSeason!;
  const done = cycle.stage === 'done';
  const nominees = cycle.nominees();
  const standings = cyclePartyStandings(cycle.primary);
  const score = cycle.score();
  const dropouts = season.events.filter(event => event.kind === 'dropout');
  const watching = !!cycle.setup.observer;
  const Frame = ({ children }: { children: ReactNode }) => !frame ? <>{children}</> : watching && !mp
    ? <ObserverCycleFrame cycle={cycle} label={done ? 'CYCLE RECAP' : 'THE ROAD TO NOVEMBER'} onNew={onNew}>{children}</ObserverCycleFrame>
    : <div className="app studio-app primary-app cycle-stage"><CycleHeader cycle={cycle} label={done ? 'Cycle report' : 'The road to November'} onNew={onNew} mp={mp}/>{children}</div>;
  return <Frame>
    <main className="cycle-recap">
      <small>{done ? 'THE CYCLE IS COMPLETE' : 'THE NOMINEES ARE SET'}</small>
      <h1>{done ? 'Your election cycle' : 'On to election night'}</h1>
      <div className="cycle-recap-grid">{(['D', 'R'] as const).map(party => {
        const nominee = nominees[party]!;
        const convention = season.conventions[party];
        const pools = season.pools[party];
        const standing = standings[party];
        const row = standing?.rows.find(r => r.candidate.id === nominee.candidate.id);
        const played = season.parties.includes(party);
        return <article className="cycle-recap-card" key={party} style={{ borderTopColor: nominee.candidate.color ?? (party === 'D' ? '#2da5ee' : '#d12b36') }}>
          <small>{partyName(party).toUpperCase()} NOMINEE{played ? '' : ' · SIMULATED'}</small>
          <div className="cycle-recap-person"><Portrait candidate={nominee.candidate} editable={false}/><b>{nominee.candidate.name}</b></div>
          <p>Running mate: <strong>{nominee.vp.name}</strong> of {nominee.vp.homeState}.</p>
          <p>{outcomeText(convention.outcome)}.{row ? ` ${row.allocated.toLocaleString()} of ${pools.needed.toLocaleString()} delegates needed.` : ''}</p>
        </article>;
      })}</div>
      <div className="cycle-recap-grid">
        {!watching && <article className="cycle-recap-card"><small>PRIMARY SEASON</small><b>{Math.round(score.primary.points)} pts</b><p>{score.primary.correct} correct · {score.primary.miscalls} incorrect.</p></article>}
        <article className="cycle-recap-card"><small>CAMPAIGN TRAIL</small><b>{dropouts.length} dropouts</b><p>{dropouts.slice(0, 3).map(event => event.text.replace(' suspends the campaign.', '')).join(', ') || 'No candidate left the race.'}</p></article>
        {done && !watching && <article className="cycle-recap-card"><small>ELECTION NIGHT</small><b>{Math.round(score.general?.points ?? 0)} pts</b><p>{score.general?.correct ?? 0} correct · {score.general?.miscalls ?? 0} incorrect.</p></article>}
        {done && !watching && <article className="cycle-recap-card"><small>CYCLE TOTAL</small><b>{Math.round(score.total)} pts</b><p>{score.correct} correct · {score.miscalls} incorrect across the cycle.</p></article>}
      </div>
      {!passive && <div className="convention-controls">{!done && <button className="btn primary huge" onClick={onGeneral}>Start election night →</button>}<button className="btn ghost" onClick={onNew}>{mp ? 'Leave room' : 'New cycle'}</button></div>}
    </main>
  </Frame>;
}
