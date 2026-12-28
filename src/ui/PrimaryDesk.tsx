import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReportCard } from './kit/components';
import { SPEEDS, type Game } from '../sim/engine';
import { cyclePartyStandings, primaryStandings, type PrimaryStandings } from '../sim/primary';
import type { CycleGame } from '../sim/cycle-game';
import { visibleEvents } from '../sim/cycle-dynamics';
import { revealedCampaignEvents } from '../sim/cycle-news';
import { PrimaryPartyContext, inParty, partyLabel, partyOf, type PrimaryParty } from './primary-party';
import { Ctx, useGameLoop, useGameVersion, type MpCtx, type UiCtx } from './store';
import { PrimaryBroadcast, PrimaryDelegates, primaryClock, primaryColor, primaryDate, primaryRule } from './PrimaryBroadcast';
import { ThemeToggle } from './ThemeToggle';
import { ShortcutHelp, useReviewKey } from './ShortcutHelp';
import { primaryKeyAction, primaryKeyRows } from './primary-keys';
import { isTypingTarget } from './broadcaster-keys';
import { TurnStatusBar } from './mp/TurnStatus';
import type { SharedTurnReport } from './mp/shared-report';
import { SavesDialog } from './SavesDialog';
import { LiveSidebar, readSidebarSide, saveSidebarSide, type SidebarSide } from './LiveSidebar';
import { makeRecord, putSave, type SaveRecord } from './saves';
import { fmtPct } from './format';
import { PrimaryStateProjection, PrimaryNominationProjection } from './PrimaryProjection';
import { AnalysisDrawer } from './AnalysisDrawer';
import { AppTopBar, KitButton, PillTabs, TabBar, type PillTab } from './kit/components';
import { RaceDetail } from './RaceDetail';
import { PrimaryToolbar, PrimaryDecisionDock, primaryCanCall } from './PrimaryControls';
import { ranked } from './format';
import { delegateRaceSummary, nextPrimaryToWatch } from './primary-guidance';

type PrimaryView = 'live' | 'delegates' | 'calendar' | 'news' | 'calls';
type Projection = { id: string; index: number; network: string };

function PrimaryDialog({ children, label, onClose, className = '' }: { children: ReactNode; label: string; onClose?: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = ref.current;
    panel?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; previous?.isConnected && previous.focus(); };
  }, []);
  return <div className={`modal primary-dialog ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref} onKeyDown={event => {
    if (event.key === 'Escape' && onClose) { onClose(); event.preventDefault(); }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]') ?? []).filter(el => el.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) { event.preventDefault(); first.focus(); }
  }}>{children}</div>;
}

export function PrimarySharedReport({ game, report, mp, nomination, clearNomination, nominationParty, onDismiss }: { onDismiss?: () => void; game: Game; report: SharedTurnReport; mp: MpCtx; nomination: number | null; clearNomination: () => void; nominationParty?: PrimaryParty }) {
  const titleId = useId();
  const calls = useMemo(() => report.calls.filter(call => !call.incorrect), [report]);
  const [step, setStep] = useState(() => mp.sharedReportAutoplay ? 0 : calls.length);
  const next = useCallback(() => setStep(value => value + 1), []);
  const current = calls[step];
  if (current) return <PrimaryStateProjection key={`${report.turn}:${step}`} game={game} call={{ id: current.contestId, index: current.candidateIndex, network: current.networks.map(n => n.name).join(' + ') }} auto next={next}/>;
  // A delayed/replayed report cannot announce a nomination from a later turn.
  if (nomination !== null && game.t === report.toT) return <PrimaryNominationProjection game={game} index={nomination} party={nominationParty} onClose={clearNomination}/>;
  const ready = mp.report?.ready.includes(mp.you);
  const standing = report.recap?.primary ?? (game.t === report.toT ? primaryStandings(game) : undefined);
  const race = standing ? delegateRaceSummary(standing) : undefined;
  // A cycle season has one delegate race per party; the report covers each of them.
  const partyStandings = (report.recap?.parties ?? (game.t === report.toT && game.scenario.cycleSeason ? cyclePartyStandings(game) : undefined)) as Partial<Record<PrimaryParty, PrimaryStandings>> | undefined;
  const races = partyStandings ? (Object.entries(partyStandings) as [PrimaryParty, PrimaryStandings][]).map(([party, value]) => ({ party, ...delegateRaceSummary(value) })) : [];
  const recapNames = (contests: { title: string }[]) => `${contests.slice(0, 4).map(contest => contest.title).join(', ')}${contests.length > 4 ? ` · +${contests.length - 4} more` : ''}`;
  return <PrimaryDialog label="Shared primary turn report" className="kit-theme"><ReportCard className="wide primary-turn-report" titleId={titleId} kicker="ALL NETWORKS · SHARED REPORT" title={`Turn ${report.turn} recap`} subtitle={<>{primaryClock(game, report.fromT).day} {primaryClock(game, report.fromT).time} → {primaryClock(game, report.toT).day} {primaryClock(game, report.toT).time}</>} footer={<>{calls.length > 0 && <KitButton onClick={() => setStep(0)}>Replay projections</KitButton>}<KitButton variant="primary" disabled={!mp.spectating && (ready || !mp.connected)} onClick={mp.spectating ? onDismiss : mp.readyForNextTurn}>{mp.spectating ? 'Keep watching →' : ready ? 'Ready — waiting for others' : 'Ready for next turn →'}</KitButton></>}><section className="primary-analysis-summary"><h3>What happened this turn</h3><p>{report.batches} vote batches were reported{report.recap ? ` · ${report.recap.votesAdded.toLocaleString('en-US')} new votes` : ''}.</p>{report.recap && <><p>{report.recap.completed.length ? `Counts completed: ${recapNames(report.recap.completed)}.` : 'No counts finished this turn.'}</p>{report.recap.firstVotes.length > 0 && <p>First returns: {recapNames(report.recap.firstVotes)}.</p>}</>}{races.length > 0 ? <><h3>Delegate standings at the end of this turn</h3>{races.map(item => <div key={item.party} className="report-party-race"><small>{item.party === 'D' ? 'DEMOCRATS' : 'REPUBLICANS'}</small><strong>{item.headline}</strong><p>{item.detail}</p></div>)}</> : race && <><h3>Delegate standings at the end of this turn</h3><strong>{race.headline}</strong><p>{race.detail}</p></>}</section><p>Calls made this turn were revealed together. Each network kept its own score.</p><ul>{report.calls.map(call => <li key={call.key}><strong>{game.byId.get(call.contestId)?.stateName}</strong><span style={{ color: primaryColor(call.candidate.color) }}>{call.candidate.name}</span><span>{call.networks.map(n => n.name).join(' + ')}</span>{call.incorrect && <b>Incorrect call</b>}</li>)}</ul>{!report.calls.length && <p>No new calls were made this turn.</p>}<p>{mp.report ? 'The next turn waits until everyone is ready.' : 'Return to the ongoing turn when you finish reviewing.'}</p><div className="primary-report-players">{mp.players.map(p => <span key={p.id}>{mp.report?.ready.includes(p.id) ? '✓ Ready' : p.connected ? 'Reviewing' : 'Reconnecting'} · {p.name}</span>)}</div></ReportCard></PrimaryDialog>;
}

export function PrimaryDesk({ game, onNew, mp = null, onLoadSave, cycle, onSeasonDone }: { game: Game; onNew: () => void; mp?: MpCtx | null; onLoadSave?: (record: SaveRecord) => void; cycle?: CycleGame; onSeasonDone?: () => void }) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const version = useGameVersion(game);
  useGameLoop(game);
  const [view, setView] = useState<PrimaryView>('live');
  const [selected, setSelected] = useState<string | null>(() => nextPrimaryToWatch(game)?.id ?? game.contests[0]?.id ?? null);
  const [help, setHelp] = useState(() => { try { return typeof window !== 'undefined' && !game.scenario.observer && !localStorage.getItem('decision-desk:primary-intro'); } catch { return false; } });
  const closeHelp = () => { setHelp(false); try { localStorage.setItem('decision-desk:primary-intro', '1'); } catch {} };
  const [analysis, setAnalysis] = useState(false);
  const [saves, setSaves] = useState(false);
  const [error, setError] = useState('');
  const [projection, setProjection] = useState<Projection | null>(null);
  const [nomination, setNomination] = useState<number | null>(null);
  const [nominationParty, setNominationParty] = useState<PrimaryParty | undefined>();
  const partyChoices: PrimaryParty[] = cycle?.season.cycleSeason?.parties ?? [];
  const [partyView, setPartyView] = useState<PrimaryParty | 'both'>(() => partyChoices.length > 1 ? 'both' : partyChoices[0] ?? 'both');
  const selectedContest = selected ? game.byId.get(selected) : undefined;
  const activeParty: PrimaryParty | undefined = !cycle ? undefined : partyView !== 'both' ? partyView : partyOf(selectedContest) ?? partyChoices[0];
  const filterParty = cycle && partyView !== 'both' ? partyView : undefined;
  const totals = primaryStandings(game, activeParty);
  const delegateSummary = delegateRaceSummary(totals);
  const seenNominee = useRef(totals.nominee);
  const seenCycle = useRef<Partial<Record<PrimaryParty, number | null>>>(cycle ? Object.fromEntries(Object.entries(cyclePartyStandings(game)).map(([party, standing]) => [party, standing?.nominee ?? null])) : {});
  const select = useCallback((id: string | null) => { setSelected(id); setView('live'); setError(''); }, []);
  const watching = !!game.scenario.observer;
  // The same race list as the general election's live board, in the same place.
  const [sidebarSide, setSidebarSideState] = useState<SidebarSide>(() => readSidebarSide());
  const setSidebarSide = useCallback((side: SidebarSide) => { setSidebarSideState(side); saveSidebarSide(side); }, []);
  const liveSidebar = sidebarSide !== 'off' ? sidebarSide : null;
  const stationName = game.scenario.observer?.station.name ?? game.scenario.network;
  const [airing, setAiring] = useState<Projection[]>([]);
  const clearProjection = useCallback(() => setProjection(null), []);
  const clearNomination = useCallback(() => setNomination(null), []);
  // A call made in the analysis panel goes on air the same way a dock call does.
  const announce = (id: string) => {
    const made = game.calls.get(id);
    if (!made) return;
    setAnalysis(false);
    game.setPlaying(false);
    setProjection({ id, index: made.cand, network: game.scenario.network });
  };
  const context: UiCtx = { game, mp, selected, select, inspectRace: select, view: 'broadcast', setView: value => setView(value === 'scoreboard' ? 'calls' : 'live'), openReport: () => setView('calls'), openSaves: () => setSaves(true), openHelp: () => setHelp(true), onCall: id => announce(id) };
  const contest = selectedContest;
  const date = primaryClock(game);
  // Watching: the station's desk makes every call. Queue each one, air it as a projection, then carry on.
  useEffect(() => {
    if (!watching) return;
    const fresh = game.observerEvents().events.filter(event => event.kind === 'deskCall');
    if (fresh.length) setAiring(queue => [...queue, ...fresh.map(event => ({ id: (event as { contestId: string }).contestId, index: (event as { cand: number }).cand, network: stationName }))]);
  }, [game, version, watching, stationName]);
  useEffect(() => {
    if (!watching || projection || nomination !== null || !airing.length) return;
    game.setPlaying(false);
    setProjection(airing[0]);
    setAiring(queue => queue.slice(1));
  }, [watching, projection, nomination, airing, game]);
  useEffect(() => {
    if (watching && !projection && nomination === null && !airing.length && !game.isFinished() && !game.playing) game.setPlaying(true);
  }, [watching, projection, nomination, airing, game, version]);
  const paused = help || analysis || !!projection || nomination !== null || !!mp?.sharedReport || !!mp?.sharedReportPending;
  useEffect(() => { if (!mp && (help || analysis)) game.setPlaying(false); }, [game, mp, help, analysis]);
  const toggleReview = useCallback(() => setAnalysis(value => !value), []);
  useReviewKey(analysis, toggleReview, !!contest && !projection && nomination === null && !saves && !help);
  const finished = game.isFinished();
  const wasFinished = useRef(finished);
  useEffect(() => { if (finished && !wasFinished.current) setView('delegates'); wasFinished.current = finished; }, [finished]);
  useEffect(() => {
    if (!cycle) return;
    for (const [party, standing] of Object.entries(cyclePartyStandings(game)) as [PrimaryParty, ReturnType<typeof primaryStandings>][]) {
      if (standing.nominee !== null && seenCycle.current[party] == null) { seenCycle.current[party] = standing.nominee; game.setPlaying(false); setNominationParty(party); setNomination(standing.nominee); break; }
    }
  }, [cycle, game, version, mp]);
  useEffect(() => {
    if (cycle) return;
    if (totals.nominee !== null && seenNominee.current === null) { seenNominee.current = totals.nominee; game.setPlaying(false); setNomination(totals.nominee); }
  }, [totals.nominee, game]);
  useEffect(() => {
    if (!mp && !paused) game.finishIfAllCalled();
  }, [game, version, mp, paused]);
  useEffect(() => {
    if (mp) return;
    const save = () => { if (game.t > 0) putSave(makeRecord(game, 'Primary autosave', true, 'primary-autosave')).catch(() => undefined); };
    const timer = setInterval(save, 45000);
    const keyboard = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); putSave(makeRecord(game, 'Primary quick save')).then(() => setError('Game saved.')).catch(() => setError('Could not save this game.')); } };
    window.addEventListener('keydown', keyboard);
    return () => { clearInterval(timer); window.removeEventListener('keydown', keyboard); };
  }, [game, mp]);
  const spectating = !!mp?.spectating;
  const [dismissedReport, setDismissedReport] = useState(-1);
  const call = (index: number) => {
    if (spectating || !contest || paused || (mp && (mp.locked || !mp.connected))) return;
    if (mp) { mp.stage(contest.id, index); return; }
    const result = game.call(contest.id, index);
    if (!result.ok) { setError(result.reason || 'Could not record this call.'); return; }
    game.setPlaying(false);
    setProjection({ id: contest.id, index, network: game.scenario.network });
  };
  const advance = () => {
    if (paused || spectating) return;
    if (mp) mp.readyForNextVote();
    else if (game.scenario.playMode === 'turn') game.endTurn({ skipQuiet: true });
    else game.stepNextBatch();
    if (!mp && (!contest || contest.pctIn === 1 || contest.closeT > game.t)) { const next = nextPrimaryToWatch(game, undefined, filterParty); if (next) select(next.id); }
  };
  const score = game.score();
  const disabled = finished || paused || spectating || !!mp && (mp.locked || !mp.connected);
  const chooseParty = (choice: PrimaryParty | 'both') => {
    setPartyView(choice);
    if (choice !== 'both' && selectedContest && !inParty(selectedContest, choice)) { const next = nextPrimaryToWatch(game, undefined, choice); if (next) setSelected(next.id); }
  };
  // A number key only picks a candidate. The call is made by Enter, so a stray press cannot lock it in.
  const [armed, setArmed] = useState<{ id: string; index: number } | null>(null);
  const armedIndex = armed && view === 'live' && armed.id === contest?.id && !watching && primaryCanCall(game, contest, mp, paused) ? armed.index : undefined;
  useEffect(() => { if (armed && armedIndex === undefined) setArmed(null); }, [armed, armedIndex]);
  const lastRace = useRef(selected);
  if (selected) lastRace.current = selected;
  const stepRace = (by: number) => {
    const races = game.contests.filter(c => inParty(c, filterParty)).sort((x, y) => x.primary!.date.localeCompare(y.primary!.date) || x.closeT - y.closeT || Number(!!x.primary!.downBallot) - Number(!!y.primary!.downBallot) || x.title.localeCompare(y.title));
    if (!races.length) return;
    const at = races.findIndex(c => c.id === selected);
    select(races[at < 0 ? 0 : (at + by + races.length) % races.length].id);
  };
  const focusSearch = () => document.querySelector<HTMLInputElement>('.live-sidebar input[aria-label="Search races"]')?.focus();
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = event => {
    if (event.defaultPrevented) return;
    if (isTypingTarget(event.target)) { if (event.key === 'Escape') (event.target as HTMLElement).blur(); return; }
    if (paused || saves || document.querySelector('[aria-modal="true"]')) return;
    if (armedIndex !== undefined && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault();
      if (event.repeat) return;
      setArmed(null);
      if (event.key === 'Enter') call(armedIndex);
      return;
    }
    // Space on a focused button or link still presses it.
    if (event.key === ' ' && event.target instanceof Element && event.target.closest('button, a[href], summary, [role="button"], [tabindex]:not([tabindex="-1"])')) return;
    const hit = primaryKeyAction(event);
    if (!hit) return;
    event.preventDefault();
    if (event.repeat) return;
    setArmed(null);
    switch (hit.action) {
      case 'candidate': {
        if (view !== 'live' || watching || !contest || !primaryCanCall(game, contest, mp, paused)) return;
        const index = ranked(contest)[hit.index!];
        if (index !== undefined) setArmed({ id: contest.id, index });
        return;
      }
      case 'next': if (!watching && !disabled) advance(); return;
      case 'play':
        if (game.scenario.playMode !== 'live') { if (!watching && !disabled) advance(); }
        else if (!mp && !finished) game.setPlaying(!game.playing);
        return;
      case 'closing': if (!mp && !finished && !watching) game.skipToNextClose(); return;
      case 'previousRace': stepRace(-1); return;
      case 'nextRace': stepRace(1); return;
      case 'party': if (partyChoices.length > 1) { const order = ['both', ...partyChoices] as const; chooseParty(order[(order.indexOf(partyView) + 1) % order.length]); } return;
      case 'live': setView('live'); return;
      case 'delegates': setView('delegates'); return;
      case 'calendar': setView('calendar'); return;
      case 'news': if (cycle) setView('news'); return;
      case 'score': setView('calls'); return;
      case 'national': select(null); return;
      case 'counties': select(selected && view === 'live' ? null : lastRace.current); return;
      case 'follow': { const next = nextPrimaryToWatch(game, mp?.staged, filterParty); if (next) select(next.id); return; }
      case 'sidebar': setSidebarSide(liveSidebar ? 'off' : 'right'); setView('live'); return;
      case 'search': setSidebarSide(liveSidebar ?? 'right'); setView('live'); setTimeout(focusSearch); return;
      case 'star': if (contest) game.toggleStar(contest.id); return;
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  // The three slots of the shared top bar, the tab row, and the toolbar and dock, all on the standard look (docs/ui-standard.md).
  const views: PillTab<PrimaryView>[] = [{ id: 'live', label: 'Live results' }, { id: 'delegates', label: 'Delegates' }, { id: 'calendar', label: 'Calendar' }, ...(cycle ? [{ id: 'news' as const, label: 'Campaign news' }] : []), { id: 'calls', label: 'Calls & score' }];
  return <PrimaryPartyContext.Provider value={activeParty}><Ctx.Provider value={context}><div className="app studio-app primary-app election-desk desk-standard primary-desk">
    <AppTopBar label="Decision Desk" className="election-topbar primary-topbar"
      start={<div className="brand"><span className="desk-star" aria-hidden="true"/><div><b>DECISION DESK</b><small>{game.scenario.network} · {cycle ? 'Election cycle · Primaries' : 'Primary season'}</small></div></div>}
      middle={<div className="desk-timeline"><div className="clock"><b>{date.time}</b><small>{date.day} · ET · Turn {game.turn}</small></div><div className="controls">
        {!watching && <KitButton variant="primary" disabled={disabled} onClick={advance}>{mp?.locked ? 'Waiting for the room…' : finished ? 'Season complete' : mp ? mp.staged.size ? `Lock ${mp.staged.size} call${mp.staged.size === 1 ? '' : 's'} & next returns →` : 'Wait for more returns →' : 'Next returns →'}</KitButton>}
        {!mp && game.scenario.playMode === 'live' && <KitButton disabled={finished || paused} onClick={() => game.setPlaying(!game.playing)}>{game.playing ? 'Pause' : 'Play live'}</KitButton>}
        {!mp && game.scenario.playMode === 'live' && <select aria-label="Simulation speed" className="desk-speed" value={game.speedIdx} onChange={event => game.setSpeed(Number(event.target.value))}>{SPEEDS.map((speed, index) => <option key={index} value={index}>{speed}× speed</option>)}</select>}
      </div></div>}
      end={<div className="desk-utilities"><ThemeToggle/><ShortcutHelp rows={primaryKeyRows({ live: game.scenario.playMode === 'live', cycle: partyChoices.length > 1, solo: !mp })}/>{!mp && onLoadSave && <KitButton onClick={() => setSaves(true)}>Save / load</KitButton>}<KitButton onClick={() => setHelp(true)}>How to play</KitButton><KitButton variant="ghost" onClick={onNew}>{mp ? 'Leave room' : 'New game'}</KitButton></div>}
    />
    {mp && <TurnStatusBar/>}
    <TabBar label="Primary views" start={<PillTabs label="Primary views" value={view} onChange={setView} tabs={views}/>} end={<>{cycle && partyChoices.length > 1 && <div className="cycle-party-switch" role="group" aria-label="Party">{(['both', ...partyChoices] as const).map(choice => <button key={choice} type="button" data-party={choice} aria-pressed={partyView === choice} onClick={() => chooseParty(choice)}>{choice === 'both' ? 'Both parties' : choice === 'D' ? 'Democrats' : 'Republicans'}</button>)}</div>}<button type="button" className="primary-season-status" onClick={() => setView('delegates')} title={delegateSummary.detail}>{totals.allocated ? delegateSummary.headline : `${totals.needed.toLocaleString()} delegates to win`} <span>View standings →</span></button></>}/>
    {cycle && finished && onSeasonDone && <div className="primary-notice" role="status">The primary season is over. <KitButton variant="primary" onClick={onSeasonDone}>Continue to the conventions →</KitButton></div>}
    {error && <div className="primary-notice" role="status">{error}<KitButton variant="ghost" onClick={() => setError('')} aria-label="Dismiss notice">×</KitButton></div>}
    {view === 'live' && <><PrimaryToolbar game={game} selected={selected} select={select} mp={mp} party={filterParty} raceList={!!liveSidebar} showRaceList={() => setSidebarSide('right')}/><main className="primary-live broadcast-main">{liveSidebar ? <div className={'live-split side-' + liveSidebar}><div className="live-stage"><PrimaryBroadcast game={game} contest={contest}/></div><LiveSidebar game={game} side={liveSidebar} onSide={setSidebarSide}/></div> : <PrimaryBroadcast game={game} contest={contest}/>}</main>{!watching && <PrimaryDecisionDock game={game} contest={contest} mp={mp} paused={paused} call={call} analyze={() => setAnalysis(true)} armed={armedIndex} cancelArmed={() => setArmed(null)}/>}</>}
    {analysis && contest && <AnalysisDrawer className="election-race-panel" label="Race analysis and calls" title="Race analysis" onClose={() => setAnalysis(false)} actions={<KitButton onClick={() => { setView('live'); setAnalysis(false); }}>Show on board</KitButton>}><RaceDetail game={game} id={contest.id}/></AnalysisDrawer>}
    {view === 'delegates' && <main className="primary-workspace">{cycle && partyView === 'both' ? partyChoices.map(party => <PrimaryDelegates key={party} game={game} party={party}/>) : <PrimaryDelegates game={game} party={activeParty}/>}</main>}
    {view === 'news' && cycle && <main className="primary-workspace"><header className="desk-workspace-heading"><small>THE CAMPAIGN TRAIL</small><h1>Campaign news</h1><p>Dropouts, endorsements and shifts that have happened so far. News is background: it never changes a result.</p></header><ul className="cycle-news kit-panel">{cycleNews(cycle, game, filterParty).map((event, index) => <li key={index} data-kind={event.kind}><time>{primaryDate(event.date)}</time><span>{partyLabel(event.party)}: {event.text}</span></li>)}{!cycleNews(cycle, game, filterParty).length && <li><time>—</time><span>Nothing yet. News appears once the first contests are counted.</span></li>}</ul></main>}
    {view === 'calendar' && <main className="primary-workspace primary-calendar"><header className="desk-workspace-heading"><small>{cycle ? 'THE NOMINATION CALENDAR' : 'JANUARY → JUNE'}</small><h1>The primary calendar</h1><p>Use Next returns to skip quiet days automatically. Choose a contest to inspect its map and returns.</p></header><div className="primary-calendar-list">{[...new Set(game.contests.filter(c => !c.primary!.downBallot && inParty(c, filterParty)).map(c => c.primary!.date))].sort().map(day => <section key={day} className="kit-panel"><h2>{primaryDate(day)}</h2><div>{game.contests.filter(c => c.primary!.date === day && !c.primary!.downBallot && inParty(c, filterParty)).map(c => <button key={c.id} onClick={() => select(c.id)}><b>{c.stateName}{c.primary!.cycle ? ` · ${c.primary!.cycle.party}${c.primary!.cycle.format === 'caucus' ? ' caucus' : ''}` : ''}</b><span>{c.primary!.delegates} delegates</span><small>{primaryRule(c)}</small><strong>{c.pctIn === 1 ? 'Count complete' : c.total ? `${fmtPct(c.pctIn)} counted` : game.t >= c.closeT ? 'Awaiting first returns' : 'Upcoming'}</strong>{game.calls.has(c.id) && <em>✓ You called {c.cands[game.calls.get(c.id)!.cand].last}</em>}</button>)}</div></section>)}</div></main>}
    {view === 'calls' && <main className="primary-workspace"><header className="desk-workspace-heading"><small>YOUR DECISION DESK</small><h1>{finished ? 'Season report' : 'Calls & score'}</h1><p>{score.correct} correct · {score.miscalls} incorrect · {score.pending} pending · {Math.round(score.points)} points</p></header><section className="primary-score-list kit-panel"><h2>Network standings</h2>{game.standings().map((network, index) => <div key={index}><b>{network.name}{network.you ? ' (you)' : ''}</b><span>{network.correct} correct · {network.miscalls} incorrect</span><strong>{Math.round(network.points)} points</strong></div>)}</section><section className="primary-score-list kit-panel"><h2>Your projections</h2>{!game.calls.size && <p>No calls yet. Open a state with reported votes on the Live results board.</p>}{[...game.calls.values()].sort((a, b) => b.t - a.t).map(c => <button className="primary-call-ledger" key={c.contestId} onClick={() => select(c.contestId)}><b>{game.byId.get(c.contestId)?.stateName}</b><span>{game.byId.get(c.contestId)?.cands[c.cand].name}</span><span>{primaryClock(game, c.t).day} · {fmtPct(c.pctIn)} counted</span><strong>{c.verdict}</strong></button>)}</section>{finished && <PrimaryDelegates game={game}/>}</main>}
    {help && <PrimaryDialog label="How to play primary season" onClose={closeHelp}><section className="modalcard wide primary-help"><header className="mhead"><div><small>START HERE</small><h2>You run the decision desk.</h2></div><KitButton onClick={closeHelp}>Close</KitButton></header><p className="primary-help-lead">You’re the news network, not a candidate. Watch the votes arrive and decide when it’s safe to announce a state winner. Correct early calls earn points; wrong calls lose points.</p><ol><li><b>Bring in votes</b><p>Press <strong>{mp ? 'Wait for more returns' : 'Next returns'}</strong>. You can always wait without calling anyone. Quiet days are skipped automatically.</p></li><li><b>Decide whether to call</b><p>Open a state and choose <strong>Analyze returns & delegates</strong>. Compare the lead with what’s still uncounted. Then call a candidate, or wait for more evidence. {mp && 'Your staged calls stay private until everyone locks in. The room then watches a shared report.'}</p></li><li><b>Follow who’s winning</b><p>The <strong>Delegates</strong> tab shows the nomination race. A delegate is a vote for a candidate at the party convention. Reach <strong>{totals.needed.toLocaleString()} delegates</strong> to win this season’s nomination.</p></li></ol><div className="primary-help-example"><h3>Winning a state doesn’t always mean winning all its delegates.</h3><p>In a proportional state with 100 delegates, a 50% / 30% / 20% result gives the candidates 50 / 30 / 20 delegates. Your call announces the state winner; the vote shares determine the split.</p><p><strong>Secured</strong> means awarded from finished counts. <strong>Estimated</strong> means a possible share from states still counting. Only secured delegates can clinch the nomination.</p></div><footer className="mfoot"><KitButton onClick={() => {closeHelp();setView('delegates');}}>Show me the delegate race</KitButton><KitButton variant="primary" onClick={closeHelp}>Go to my desk →</KitButton></footer></section></PrimaryDialog>}
    {saves && onLoadSave && <SavesDialog game={game} onLoad={onLoadSave} onClose={() => setSaves(false)}/>}
    {mp?.sharedReport && !(spectating && dismissedReport === mp.sharedReport.turn) ? <PrimarySharedReport onDismiss={() => setDismissedReport(mp.sharedReport!.turn)} key={mp.sharedReport.turn} game={game} report={mp.sharedReport} mp={mp} nomination={nomination} nominationParty={nominationParty} clearNomination={clearNomination}/> : projection ? <PrimaryStateProjection game={game} call={projection} next={clearProjection}/> : !mp && nomination !== null ? <PrimaryNominationProjection game={game} index={nomination} party={nominationParty} onClose={clearNomination}/> : null}
  </div></Ctx.Provider></PrimaryPartyContext.Provider>;
}

/** Campaign events whose results have been counted on screen, at the news level chosen at setup. */
function cycleNews(cycle: CycleGame, game: Game, party?: PrimaryParty) {
  const season = cycle.season.cycleSeason!;
  return visibleEvents(revealedCampaignEvents(game).filter(event => !party || event.party === party), season.newsLevel).slice().reverse();
}
