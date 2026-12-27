import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Game } from '../sim/engine';
import { CycleGame, type CycleSnapshot } from '../sim/cycle-game';
import { generateScenario } from '../sim/generate';
import { LAB_BUILD, SOLO_GENERATION_VERSION } from './lab';
import { buildInfo } from './build-info';
import { maybePushAutosave, refreshMe } from './cloud';
import { useReviewKey } from './ShortcutHelp';
import { LiveSidebar, readSidebarSide, saveSidebarSide, type SidebarSide } from './LiveSidebar';
import type { SetupOptions } from '../sim/types';
import { MapPanel } from './MapPanel';
import { activeCall } from './common';
import { HousePanel } from './HousePanel';
import { Overview } from './Overview';
import { RaceBoard } from './RaceBoard';
import { CallPanel, RaceDetail } from './RaceDetail';
import { fmtPct } from './format';
import { presidentialStatus } from './contingent';
import { Scoreboard } from './Scoreboard';
import { Setup } from './Setup';
import { nightUrl } from './broadcaster-night';
import { Ctx, useGameLoop, useGameVersion, type MpCtx, type View } from './store';
import { Lobby, MpEntry } from './mp/Lobby';
import { createRoom, MpClient, roomExists } from './mp/client';
import { crewUrl, parseInvite, roomOptionsFor, type FriendsWay } from './friends';
import { clearSession, loadSession, saveSession } from './mp/session';
import { loadSession as loadBroadcasterSession } from './broadcaster-session';
import { TurnStatusBar } from './mp/TurnStatus';
import { UpdateBanner } from './UpdateBanner';
import { TopBar } from './TopBar';
import { TurnReportModal } from './TurnReport';
import { SharedTurnReportModal } from './mp/SharedTurnReport';
import { deleteSave, getSave, makeRecord, putSave, type SaveRecord } from './saves';
import {
  armStageResume, browserResumeStore, clearActivity, consumeStageResume, deskRestoreProblem, loadActivity, recordActivity, registerSaver,
  RESUME_SAVE_ID, restoreUrl, takeResumeAfterUpdate,
} from './resume-after-update';
import { latestBroadcast, resumeBroadcastRecord, takePendingResume, type LatestBroadcast } from './broadcast-resume';
import { savedAgo } from './broadcast-saves';
import { Wire } from './Wire';
import { Broadcast } from './Broadcast';
import {
  LazyBoundary, LazyBroadcastOutput, LazyBroadcastRoomRoute, LazyBroadcasterRoute, LazyContingentElection, LazyCycleDesk,
  LazyHowToPlay, LazyLabPanel, LazyMpGame, LazyObserverAudioHarness, LazyObserverDesk, LazyObserverHarness,
  LazyPrimaryDesk, LazyProducedGeneral, LazyReport, LazySavesDialog, LazyTutorial, LazyWatchCycleGame, LazyWatchGame,
} from './lazy-screens';
import { CallGraphic, useCallGraphics } from './CallGraphic';
import { PresidentialProjection } from './PresidentialProjection';
import { useElectionBulletins } from './useElectionBulletins';
import { ElectionBulletinGraphic } from './ElectionBulletinGraphic';
import { PollClosingNotice } from './PollClosingNotice';
import './studio.css';
import './primary.css';
import './cycle.css';
import './primary-projection.css';
import './observer.css';
import './observer-opening.css';
import { observerScore } from './observer-audio';
import './house-call-projection.css';
import './broadcaster.css';
import './broadcast-boards.css';
import './event-cards.css';
import './bcr-graphics-library.css';
import './bcr-inbox.css';
import './bcr-shortcuts.css';
import './bcr-prep-view.css';
import './bcr-poll-closings-panel.css';
import './broadcaster-finale.css';
import './broadcast-output.css';

const soloPreview = import.meta.env.VITE_SOLO_PREVIEW === 'true';
// Set only by an in-app update: the activity to reopen on this launch. Taken once, so a reload does not repeat it.
const bootResume = takeResumeAfterUpdate(browserResumeStore());

export function Desk({ game, onNew, mp = null, onLoadSave, onTutorial, announcedCalls }: { game: Game; onNew: () => void; mp?: MpCtx | null; onLoadSave?: (rec: SaveRecord) => void; onTutorial?: () => void; announcedCalls?: readonly string[] }) {
  const gameVersion = useGameVersion(game);
  useGameLoop(game);
  const projection = useCallGraphics(game, !mp);
  const bulletin = useElectionBulletins(game, !mp);
  const announcedCount = useRef(0);
  const pendingAnnouncements = (announcedCalls?.length ?? 0) > announcedCount.current || !!mp?.sharedReport || !!mp?.sharedReportPending || !!bulletin.current;
  useEffect(() => {
    projection.presentMany(announcedCalls?.slice(announcedCount.current) ?? []);
    announcedCount.current = announcedCalls?.length ?? 0;
  }, [announcedCalls, projection.presentMany]);
  const sc = game.scenario;
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => typeof window !== 'undefined' && window.innerWidth < 650 ? 'overview' : 'broadcast');
  const [analysisOpen, setAnalysisOpen] = useState(false);
  // Lab prototype: race list docked beside the live board (solo lab build only).
  const [sidebarSide, setSidebarSideState] = useState<SidebarSide>(() => readSidebarSide());
  const setSidebarSide = useCallback((side: SidebarSide) => { setSidebarSideState(side); saveSidebarSide(side); }, []);
  const liveSidebar = !mp && sidebarSide !== 'off' ? sidebarSide : null;
  const [inspectedRace, setInspectedRace] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<'race' | 'wire'>('race');
  const select = useCallback((id: string | null) => {
    setInspectedRace(null);
    setSelected(id);
    if (id && ((view !== 'broadcast' && view !== 'president' && view !== 'senate' && view !== 'governors') || (analysisOpen && drawer === 'wire'))) { setDrawer('race'); setAnalysisOpen(true); }
  }, [view, analysisOpen, drawer]);
  const showRace = () => { setInspectedRace(null); setDrawer('race'); setAnalysisOpen(true); };
  const inspectRace = useCallback((id: string) => {
    setInspectedRace(id); setDrawer('race'); setAnalysisOpen(true);
  }, []);
  const analysisRace = inspectedRace ?? selected;
  const analysisRef = useRef<HTMLElement>(null);
  const [clean, setClean] = useState(false);
  const appRef = useRef<HTMLDivElement>(null);
  const [report, setReport] = useState(false);
  const [contingentOpen, setContingentOpen] = useState(false);
  const contingentShown = useRef(false);
  const [saves, setSaves] = useState(false);
  const [help, setHelp] = useState(false);
  const openHelp = useCallback(() => setHelp(true), []);
  // between-turn report: must be dismissed before the next turn begins
  const [dismissedTurn, setDismissedTurn] = useState(() => game.lastTurn?.turn ?? 0);
  const watermark = useRef(game.alerts[0]?.id ?? 0);
  const showTurnReport = sc.playMode === 'turn' && !!game.lastTurn && game.lastTurn.turn > dismissedTurn;
  const continueTurn = useCallback(() => {
    bulletin.dismissNotice();
    watermark.current = game.alerts[0]?.id ?? 0;
    setDismissedTurn(game.lastTurn?.turn ?? 0);
  }, [game, bulletin.dismissNotice]);

  const openReport = useCallback(() => { setAnalysisOpen(false); setReport(true); }, []);
  const openSaves = useCallback(() => { if (!mp) { setAnalysisOpen(false); setSaves(true); } }, [mp]);
  const reviewOpen = analysisOpen && drawer === 'race';
  const toggleReview = useCallback(() => {
    if (reviewOpen) { setAnalysisOpen(false); return; }
    // With nothing picked, open the open race the desk model is surest about.
    const next = analysisRace ?? game.contests.filter(c => c.total > 0 && !activeCall(game, c)).sort((a, b) => (b.model?.p ?? 0) - (a.model?.p ?? 0))[0]?.id ?? null;
    if (selected) setInspectedRace(null); else setInspectedRace(next);
    setDrawer('race'); setAnalysisOpen(true);
  }, [reviewOpen, analysisRace, selected, game]);
  useReviewKey(reviewOpen, toggleReview, !projection.current && !pendingAnnouncements && !clean && !report && !saves && !showTurnReport);
  const ctx = useMemo(() => ({ game, selected, select, inspectRace, view, setView, openReport, openSaves, openHelp, mp, onCall: projection.present }), [game, selected, select, inspectRace, view, openReport, openSaves, mp, projection.present]);
  useEffect(() => {
    if ((projection.current || pendingAnnouncements) && inspectedRace) setAnalysisOpen(false);
  }, [projection.current, pendingAnnouncements, inspectedRace]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || projection.current || pendingAnnouncements) return;
      if (e.key === 'Escape') { setClean(false); setAnalysisOpen(false); return; }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A' || (e.target as HTMLElement)?.isContentEditable) return;
      if (report || saves || showTurnReport || analysisOpen) return;
      if (game.scenario.playMode === 'turn') {
        if (e.code === 'Space' || e.key === 'Enter') {
          e.preventDefault();
          if (mp?.spectating) return;
          if (mp) mp.lockIn();
          else game.endTurn();
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        game.setPlaying(!game.playing);
      } else if (e.key === 'ArrowRight') game.stepNextBatch();
      else if (e.key >= '1' && e.key <= '9') game.setSpeed(Number(e.key) - 1);
      else if (e.key === 'n') game.skipToNextClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, mp, report, saves, showTurnReport, analysisOpen, projection.current, pendingAnnouncements]);

  useEffect(() => {
    const exit = () => { if (!document.fullscreenElement) setClean(false); };
    document.addEventListener('fullscreenchange', exit);
    return () => document.removeEventListener('fullscreenchange', exit);
  }, []);
  const present = async () => {
    setView('broadcast'); setClean(true); setAnalysisOpen(false);
    try { await appRef.current?.requestFullscreen(); } catch { /* The clean layout also works without browser fullscreen. */ }
  };
  const exitPresentation = async () => {
    setClean(false);
    if (document.fullscreenElement) await document.exitFullscreen();
  };

  // Ctrl/Cmd+S quick save; autosave every 10 turns (turn mode) or ~45 s (live)
  useEffect(() => {
    if (mp) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        putSave(makeRecord(game, 'Quick save')).catch(console.error);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, mp]);
  useEffect(() => {
    if (mp || sc.playMode !== 'turn' || game.turn <= 1 || game.turn % 10 !== 0) return;
    const record = makeRecord(game, 'Autosave', true, 'autosave');
    putSave(record).then(() => maybePushAutosave(record)).catch(console.error);
  }, [game.turn, mp, sc.playMode, game]);
  useEffect(() => { if (!mp) void refreshMe(); }, [mp]);
  // A finished night is not something to resume after an update.
  useEffect(() => { if (!mp && game.isFinished()) clearActivity('desk', browserResumeStore()); }, [game, gameVersion, mp]);
  useEffect(() => {
    if (mp || sc.playMode !== 'live') return;
    const h = setInterval(() => {
      if (game.t > 0 && !game.isFinished()) {
        const record = makeRecord(game, 'Autosave', true, 'autosave');
        putSave(record).then(() => maybePushAutosave(record)).catch(console.error);
      }
    }, 45000);
    return () => clearInterval(h);
  }, [game, mp, sc.playMode]);

  // Once the solo desk has called every race, reveal the remaining returns and final report.
  // Tutorial practice uses a separate component and keeps its explicit final-count lesson.
  useEffect(() => {
    if (!projection.current && !projection.pending.current && !pendingAnnouncements && !bulletin.pending.current) {
      const connectedRivals = mp?.players.filter(player => player.connected && player.id !== mp.you).map(player => player.name);
      game.finishIfAllCalled(mp ? connectedRivals : undefined);
    }
  }, [game, gameVersion, mp, projection.current, projection.pending, pendingAnnouncements, bulletin.pending]);

  // nobody at 270 with every presidential race called: the House decides
  const presStatus = presidentialStatus(game);
  useEffect(() => {
    if (presStatus === 'contingent' && !contingentShown.current && !projection.current && !projection.pending.current && !pendingAnnouncements) {
      contingentShown.current = true;
      setContingentOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presStatus, projection.current, pendingAnnouncements]);

  // when the count finishes, offer the report
  useEffect(() => {
    if (game.isFinished() && !projection.current && !projection.pending.current && !pendingAnnouncements) setReport(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.isFinished(), projection.current, pendingAnnouncements]);

  useEffect(() => {
    if (!analysisOpen || projection.current || pendingAnnouncements) return;
    const previous = document.activeElement as HTMLElement | null;
    analysisRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [analysisOpen, projection.current, pendingAnnouncements]);

  const raceTabs: { id: View; label: string; show: boolean }[] = [
    { id: 'overview', label: 'Priorities', show: true },
    { id: 'board', label: 'All races', show: true },
    { id: 'president', label: 'President map', show: sc.modes.pres },
    { id: 'senate', label: 'Senate map', show: sc.modes.sen },
    { id: 'governors', label: 'Governor map', show: !!sc.modes.gov },
    { id: 'house', label: 'House districts', show: sc.modes.hou },
  ];
  const raceDesk = view !== 'broadcast' && view !== 'scoreboard';
  const selectedContest = selected ? game.byId.get(selected) : null;
  const dockStatus = (c: NonNullable<typeof selectedContest>) => activeCall(game, c) ? 'Called' : mp?.staged.has(c.id) ? 'Staged' : game.t < c.closeT ? 'Polls open' : c.total ? `${fmtPct(c.pctIn, 0)} counted` : 'Awaiting returns';
  const readyCount = sc.assist === 'veteran' ? 0 : game.contests.filter(c => game.t >= c.closeT && c.total > 0 && c.model && c.model.p >= .97 && !activeCall(game, c)).length;

  return (
    <Ctx.Provider value={ctx}>
      <div className={'app studio-app' + (clean ? ' studio-clean' : '')} ref={appRef}>
        <TopBar game={game} onNew={onNew} hidden={clean} onTutorial={onTutorial ?? openHelp} />
        {mp && !clean && <TurnStatusBar />}
        {!clean && <nav className="studio-tabs" aria-label="Main navigation">
          <button className={'tab' + (view === 'broadcast' ? ' on' : '')} aria-current={view === 'broadcast' ? 'page' : undefined} onClick={() => setView('broadcast')}>Live board</button>
          <button aria-label="Race desk" title={readyCount ? `${readyCount} races to review` : 'Find and analyze races'} className={'tab' + (raceDesk ? ' on' : '')} aria-current={raceDesk ? 'page' : undefined} onClick={() => setView('overview')}>Race desk{readyCount > 0 && <span className="desk-count">{readyCount}</span>}</button>
          {!mp?.spectating && <button className={'tab' + (view === 'scoreboard' ? ' on' : '')} aria-current={view === 'scoreboard' ? 'page' : undefined} onClick={() => setView('scoreboard')}>Calls &amp; score</button>}
          <div className="studio-nav-tools">{!mp && view === 'broadcast' && sidebarSide === 'off' && <button className="btn ghost" onClick={() => setSidebarSide('right')}>Race list</button>}<button className="btn ghost" onClick={onTutorial ?? openHelp}>How to play</button><button className="btn ghost" onClick={() => { setDrawer('wire'); setAnalysisOpen(true); }}>Updates{game.alerts.some(a => a.major) && <span className="desk-update-dot" aria-hidden="true" />}</button><button className="btn studio-present" onClick={present}>⛶ Full screen</button></div>
        </nav>}
        {bulletin.notice && !projection.current && !pendingAnnouncements && !showTurnReport && !report && !saves && <PollClosingNotice bulletin={bulletin.notice} onDismiss={bulletin.dismissNotice} onOpen={() => bulletin.presentClosings(bulletin.notice!)}/>}
        <main className={'main' + (view === 'broadcast' ? ' broadcast-main' : ' desk-workspace')}>
          {view === 'broadcast' ? (liveSidebar && !clean
            ? <div className={'live-split side-' + liveSidebar}><div className="live-stage"><Broadcast game={game} clean={clean} /></div><LiveSidebar game={game} side={liveSidebar} onSide={setSidebarSide} /></div>
            : <Broadcast game={game} clean={clean} />) : <section className="left">
            <header className="desk-workspace-heading"><div><small>DECISION DESK / {view === 'scoreboard' ? 'YOUR RECORD' : 'RACE ANALYSIS'}<span className="build-tag" title={'Build number from CI: ' + buildInfo().label}> · {buildInfo().label}</span></small><h1>{view === 'scoreboard' ? 'Calls & score' : 'Race desk'}</h1><p>{view === 'scoreboard' ? 'Track your projections and see how your network compares.' : 'Choose a race. Review the returns. Make your call when you’re ready.'}</p></div>{selectedContest && <button className="btn" onClick={showRace}>Resume {selectedContest.label} →</button>}</header>
            {raceDesk && <nav className="desk-secondary" aria-label="Race desk views">{raceTabs.filter(t => t.show).map(t => <button key={t.id} className={'tab' + (view === t.id ? ' on' : '')} aria-current={view === t.id ? 'page' : undefined} onClick={() => setView(t.id)}>{t.label}</button>)}</nav>}
            <div className="view">
              {view === 'overview' && <Overview game={game} />}
              {view === 'president' && <MapPanel game={game} kind="PRES" />}
              {view === 'senate' && <MapPanel game={game} kind="SEN" />}
              {view === 'governors' && <MapPanel game={game} kind="GOV" />}
              {view === 'house' && <HousePanel game={game} />}
              {view === 'board' && <RaceBoard game={game} />}
              {view === 'scoreboard' && <Scoreboard game={game} />}
            </div>
          </section>}
        </main>
        {view === 'broadcast' && !clean && <footer className="studio-dock">
          <div className="desk-onboard"><small>ON THE BOARD</small><b>{selectedContest?.title ?? 'National overview'}</b>{selectedContest && <span className="dock-status">{dockStatus(selectedContest)}</span>}</div>
          {selectedContest && <div className="dock-calls"><CallPanel key={selectedContest.id} game={game} c={selectedContest} /></div>}
          <div className="desk-board-actions">{selected && <button className="btn ghost" onClick={() => select(null)}>← National</button>}<button className="btn" onClick={() => setView('board')}>Find a race</button></div>
          {!selectedContest && <span className="desk-map-help">Select a state or chamber seat to begin</span>}
          <button className="btn primary" onClick={selected ? showRace : () => setView('overview')}>{selected ? 'Analyze →' : 'Review races →'}</button>
        </footer>}
        {analysisOpen && !projection.current && !pendingAnnouncements && !clean && !report && !saves && !showTurnReport && <div className="studio-analysis-shade" onClick={() => setAnalysisOpen(false)}><aside className="studio-analysis" role="dialog" aria-modal="true" aria-label={drawer === 'race' ? 'Race analysis and calls' : 'Election updates'} ref={analysisRef} tabIndex={-1} onClick={e => e.stopPropagation()} onKeyDown={e => {
          if (e.key === 'Escape') { setAnalysisOpen(false); e.preventDefault(); e.stopPropagation(); }
          if (e.key === 'Tab') {
            const els = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]')).filter(el => el.getClientRects().length);
            const first = els[0], last = els[els.length - 1];
            if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) { e.preventDefault(); last?.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
          }
        }}><div className="studio-analysis-head"><b>{drawer === 'race' ? 'Race analysis' : 'Election updates'}</b><div>{drawer === 'race' && analysisRace && <button className="btn" onClick={() => { if (!inspectedRace) setView('broadcast'); setAnalysisOpen(false); }}>{inspectedRace ? 'Back to map' : 'Show on board'}</button>}<button className="btn" onClick={() => setAnalysisOpen(false)} aria-label="Close panel">×</button></div></div>{drawer === 'race' ? <RaceDetail game={game} id={analysisRace} /> : <Wire game={game} />}</aside></div>}
        {clean && <button className="studio-exit" onClick={exitPresentation}>Back to controls · Esc</button>}
        {help && !projection.current && <LazyBoundary label="Loading how to play…"><LazyHowToPlay onClose={() => setHelp(false)} onPractice={onTutorial ? () => { setHelp(false); onTutorial(); } : undefined} /></LazyBoundary>}
        {saves && onLoadSave && (
          <LazyBoundary label="Loading saves…">
            <LazySavesDialog
              game={game}
              onClose={() => setSaves(false)}
              onLoad={(rec) => {
                setSaves(false);
                onLoadSave(rec);
              }}
            />
          </LazyBoundary>
        )}
        {showTurnReport && !report && !projection.current && !pendingAnnouncements && <TurnReportModal game={game} watermark={watermark.current} onContinue={continueTurn} onViewClosings={mp ? undefined : bulletin.presentClosings} />}
        {contingentOpen && !report && !projection.current && !pendingAnnouncements && <LazyBoundary label="Loading contingent election…"><LazyContingentElection game={game} onClose={() => setContingentOpen(false)}/></LazyBoundary>}
        {report && !projection.current && !pendingAnnouncements && (
          <LazyBoundary label="Loading report…">
            <LazyReport
              game={game}
              onClose={() => setReport(false)}
              onNew={() => {
                setReport(false);
                onNew();
              }}
            />
          </LazyBoundary>
        )}
        {mp?.sharedReport && <SharedTurnReportModal key={mp.sharedReport.turn} game={game} report={mp.sharedReport} mp={mp} onReady={() => { watermark.current = game.alerts[0]?.id ?? 0; setDismissedTurn(value => Math.max(value, mp.sharedReport!.turn)); mp.readyForNextTurn?.(); }}/>}
        {bulletin.current && !projection.current && <ElectionBulletinGraphic key={bulletin.current.id} bulletin={bulletin.current} year={sc.env.year} network={sc.network} autoAdvance continueLabel={showTurnReport ? 'View turn recap →' : 'Return to game →'} onContinue={bulletin.dismiss}/>}
        {projection.current && (projection.presidential
          ? <PresidentialProjection game={game} announcement={projection.presidential} remaining={projection.count} finishOnClose={!mp} onContinue={projection.dismiss} />
          : <CallGraphic game={game} contestId={projection.current} results={projection.results} remaining={projection.count} nextPresidential={projection.nextPresidential} finishOnClose={!mp} onContinue={projection.dismiss} />)}
      </div>
    </Ctx.Provider>
  );
}

function MpRoot({ client, onLeave }: { client: MpClient; onLeave: () => void }) {
  useSyncExternalStore(client.subscribe, client.getVersion);
  if (client.state.phase === 'closed')
    return (
      <div className="setup">
        <div className="setupcard center">
          <h2>That room is gone</h2>
          <p className="muted">It may have expired or the code was wrong.</p>
          <button className="btn primary" onClick={onLeave}>
            Back
          </button>
        </div>
      </div>
    );
  if (client.state.phase === 'started') return client.state.options?.watch
    ? client.state.options.cycle
      ? <LazyBoundary label="Tuning in…"><LazyWatchCycleGame client={client} onLeave={onLeave} /></LazyBoundary>
      : <LazyBoundary label="Tuning in…"><LazyWatchGame client={client} onLeave={onLeave} /></LazyBoundary>
    : <LazyBoundary label="Loading multiplayer game…"><LazyMpGame client={client} onLeave={onLeave} /></LazyBoundary>;
  return (
    <Lobby
      client={client}
      onLeave={() => {
        client.close(true);
        onLeave();
      }}
    />
  );
}

function AppInner() {
  const [game, setGame] = useState<Game | null>(null);
  const [openingToken, setOpeningToken] = useState<string | null>(null);
  const [cycle, setCycle] = useState<CycleGame | null>(null);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const urlRoom = useMemo(() => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? undefined, []);
  const [mpEntry, setMpEntry] = useState(!!urlRoom && !soloPreview);
  const [client, setClient] = useState<MpClient | null>(null);
  // A multiplayer game this browser was part of (survives refreshes and deploys). Explicitly opening an invite link for a
  // DIFFERENT room takes priority over resuming it.
  const resumable = useMemo(() => {
    const s = soloPreview ? null : loadSession();
    return s && (!urlRoom || urlRoom === s.code) ? s : null;
  }, [urlRoom]);
  const [checking, setChecking] = useState(!!resumable);
  const [resumeNotice, setResumeNotice] = useState('');
  const [restoring, setRestoring] = useState(bootResume?.kind === 'desk' || bootResume?.kind === 'control-room');
  const adopt = (c: MpClient) => {
    saveSession({ code: c.code, name: c.name });
    recordActivity({ kind: 'room', code: c.code, name: c.name }, browserResumeStore());
    setClient(c);
  };
  const resume = async (fromUpdate = false) => {
    const s = loadSession();
    if (!s) return setChecking(false);
    setChecking(true);
    try {
      const info = await roomExists(s.code);
      if (!info.exists) {
        clearSession(); // the room is gone for good (expired or never existed)
        clearActivity('room', browserResumeStore());
        if (fromUpdate) setResumeNotice('That room is gone (it may have expired), so your game could not be reopened after the update.');
      } else {
        const c = new MpClient(s.code, s.name);
        c.connect();
        adopt(c);
      }
    } catch {
      /* offline or a hiccup: keep the session so the Rejoin button below still works */
    }
    setChecking(false);
  };
  useEffect(() => {
    if (resumable) void resume(bootResume?.kind === 'room');
    // run once on load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [gen, setGen] = useState(0);
  const [loadOpen, setLoadOpen] = useState(false);
  const loadSave = (rec: SaveRecord): boolean => {
    try {
      if (rec.cycle) {
        const restored = CycleGame.restore(rec.setup, rec.snapshot as unknown as CycleSnapshot);
        setLoadOpen(false);
        setOpeningToken(null);
        setGame(null);
        setCycle(restored);
        setGen((n) => n + 1);
        return true;
      }
      const g = Game.restore(generateScenario(rec.setup), rec.snapshot);
      setLoadOpen(false);
      setCycle(null);
      setOpeningToken(null);
      setGame(g);
      setGen((n) => n + 1);
      return true;
    } catch (e) {
      console.error(e);
      setErr('Could not load that save: ' + String((e as Error).message ?? e));
      return false;
    }
  };
  // Every broadcaster save goes through one router, so the start screen, the playing desk and the control room all resume
  // a broadcast the same way. A produced cycle is loaded here; a standalone night reopens in its control room.
  const openSave = (rec: SaveRecord): boolean => {
    if (rec.broadcast) {
      void resumeBroadcastRecord(rec, loadSave).then((problem) => { if (problem) setResumeNotice(problem); });
      return true;
    }
    return loadSave(rec);
  };
  // The newest broadcast in this browser, offered on the start screen. Refreshed when a game is left.
  const [latest, setLatest] = useState<LatestBroadcast | null>(null);
  const [resumingLatest, setResumingLatest] = useState(false);
  useEffect(() => {
    if (game || cycle) return;
    let live = true;
    void latestBroadcast().then((entry) => { if (live) setLatest(entry); }).catch(() => { if (live) setLatest(null); });
    return () => { live = false; };
  }, [game, cycle]);
  // A save asked for from the control room (a produced cycle, which only this screen can load) resumes once it opens.
  useEffect(() => {
    const id = takePendingResume();
    if (!id) return;
    void getSave(id).then((rec) => { if (rec) openSave(rec); else setResumeNotice('That saved broadcast is missing.'); }).catch(() => setResumeNotice('Couldn’t read that saved broadcast.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const resumeLatest = async () => {
    if (!latest) return;
    setResumingLatest(true);
    try {
      if (latest.id) {
        const rec = await getSave(latest.id);
        if (!rec) { setResumeNotice('That saved broadcast is missing.'); return; }
        openSave(rec);
        return;
      }
      location.assign(restoreUrl(latest.url ?? `${location.pathname}?broadcaster=${latest.seed}`));
    } finally {
      setResumingLatest(false);
    }
  };
  // Keep the current activity and its pre-install save in step with the night on screen. The activity only changes
  // when the night does; the saver always reads the live game, so it is never stale.
  useEffect(() => {
    const store = browserResumeStore();
    if (cycle) {
      recordActivity({ kind: 'desk', seed: cycle.setup.seed, playMode: cycle.season.playMode }, store);
      return registerSaver('desk', () => putSave(makeRecord(cycle.general ?? cycle.primary, 'Update save', true, RESUME_SAVE_ID)).then(() => true));
    }
    if (game && !game.isFinished()) {
      recordActivity({ kind: 'desk', seed: game.scenario.seed, playMode: game.scenario.playMode }, store);
      return registerSaver('desk', () => putSave(makeRecord(game, 'Update save', true, RESUME_SAVE_ID)).then(() => true));
    }
    clearActivity('desk', store);
    return undefined;
  }, [game, cycle]);
  const finishRestore = (notice: string) => { if (notice) setResumeNotice(notice); setRestoring(false); };
  // Reopen what the update interrupted. Runs once per launch, and only when an update set the flag.
  useEffect(() => {
    const a = bootResume;
    if (!a) return;
    if (a.kind === 'desk') {
      getSave(RESUME_SAVE_ID).then((rec) => {
        const problem = deskRestoreProblem(a, rec);
        if (!rec || problem) return finishRestore(problem ?? 'Couldn’t reopen your game after the update.');
        // A produced cycle also resumes its open stage's session (see ProducedStage); only this restore arms it.
        if (rec.cycle && rec.setup.observer?.producing) armStageResume(rec.setup.seed);
        const loaded = loadSave(rec);
        if (!loaded && rec.cycle) consumeStageResume(rec.setup.seed);
        finishRestore(loaded ? '' : 'Couldn’t reopen your game after the update: the save could not be loaded. It is kept.');
      }).catch(() => finishRestore('Couldn’t read your saved game after the update. It is kept.'));
      return;
    }
    if (a.kind === 'control-room') {
      // Reopened even without a session: a control room that never went on air has none, and starts from its URL (#60).
      location.replace(restoreUrl(a.url));
      return;
    }
    if (a.kind === 'broadcast-room') { location.replace(`${location.pathname}?bcast=${encodeURIComponent(a.code)}`); return; }
    setRestoring(false); // a multiplayer room is rejoined by the resume above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = (o: SetupOptions) => {
    setBusy(true);
    setErr('');
    setResumeNotice('');
    if (o.observer && !o.observer.producing && !o.primary && !o.cycle && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      observerScore.setOpeningTheme(true);
      void observerScore.start();
    }
    // let the "building" label paint before the CPU-heavy generation
    setTimeout(() => {
      try {
        if (o.cycle) { setOpeningToken(null); setGame(null); setCycle(CycleGame.start({ ...o, houseGeographyVersion: 3 })); setBusy(false); return; }
        const created = new Game(generateScenario({ ...o, generationVersion: SOLO_GENERATION_VERSION, ...(!o.primary ? { houseGeographyVersion: 3 as const } : {}) }));
        setOpeningToken(created.scenario.observer ? crypto.randomUUID() : null);
        setGame(created);
      } catch (e) {
        console.error(e);
        setErr(String((e as Error).message ?? e));
      }
      setBusy(false);
    }, 30);
  };
  // Broadcast → Producer: open the control room for this night (election night only; primaries and the cycle are
  // watched for now).
  const produce = (o: SetupOptions) => {
    if (o.cycle) { start({ ...o, observer: { ...o.observer, producing: true } }); return; }
    if (o.primary) { start(o); return; }
    const station = o.observer?.station;
    location.assign(nightUrl({ seed: o.seed ?? '', station: station?.name, color: station?.color, chambers: { pres: !!o.modes.pres, sen: !!o.modes.sen, gov: !!o.modes.gov, hou: !!o.modes.hou }, reckless: o.observer?.reckless, difficulty: o.difficulty }).url);
  };
  const [friendsBusy, setFriendsBusy] = useState(false);
  const [friendsError, setFriendsError] = useState('');
  const connect = async (make: () => Promise<MpClient | null>) => {
    setFriendsBusy(true);
    setFriendsError('');
    try {
      const c = await make();
      if (c) {
        c.connect();
        adopt(c);
      }
    } catch (e) {
      setFriendsError((e as Error).message);
    }
    setFriendsBusy(false);
  };
  const host = (way: FriendsWay, o: SetupOptions, name: string) => {
    if (way === 'crew') { location.assign(crewUrl(o)); return; }
    void connect(async () => new MpClient(await createRoom(roomOptionsFor(way, o)), name));
  };
  const join = (text: string, name: string, watchOnly: boolean) => {
    const invite = parseInvite(text);
    if (!invite) { setFriendsError('That is not a room code or an invite link.'); return; }
    if (invite.kind === 'broadcast') { location.assign(location.pathname + invite.suffix); return; }
    if (!name && !watchOnly) { setFriendsError('Type your name first.'); return; }
    void connect(async () => {
      const info = await roomExists(invite.code);
      if (!info.exists) throw new Error('No room with that code.');
      if (info.kind === 'broadcast') {
        location.assign(`${location.pathname}?bcast=${encodeURIComponent(invite.code)}`);
        return null;
      }
      return watchOnly ? new MpClient(invite.code, name || 'Viewer', { spectate: true }) : new MpClient(invite.code, name);
    });
  };
  const leaveMp = () => {
    clearSession();
    clearActivity('room', browserResumeStore());
    setClient(null);
    setMpEntry(false);
    if (urlRoom) history.replaceState(null, '', location.pathname);
  };
  const openTutorial = () => { game?.setPlaying(false); setTutorialOpen(true); };
  if (tutorialOpen) return <LazyBoundary label="Loading tutorial…"><LazyTutorial onExit={() => setTutorialOpen(false)} returningToGame={!!game} /></LazyBoundary>;
  if (client) return <MpRoot client={client} onLeave={leaveMp} />;
  if (restoring) return <div className="geoload">Reopening your game after the update…</div>;
  if (checking) return <div className="geoload">Rejoining your multiplayer game…</div>;
  if (mpEntry) return <MpEntry initialCode={urlRoom} onClient={adopt} onBack={leaveMp} />;
  if (cycle) return <LazyBoundary label="Loading election cycle…"><LazyCycleDesk key={cycle.setup.seed + gen} cycle={cycle} onNew={() => setCycle(null)} onLoadSave={openSave} renderGeneral={(g, onNew) => cycle.setup.observer?.producing
    ? <LazyBoundary label="Loading producer view…"><LazyProducedGeneral key={g.scenario.seed + gen} cycle={cycle} onNew={onNew}/></LazyBoundary>
    : g.scenario.observer
      ? <LazyBoundary label="Loading observer desk…"><LazyObserverDesk key={g.scenario.seed + g.scenario.network + gen} game={g} onNew={onNew} onLoadSave={openSave}/></LazyBoundary>
      : <Desk key={g.scenario.seed + g.scenario.network + gen} game={g} onNew={onNew} onLoadSave={openSave} onTutorial={openTutorial} />}/></LazyBoundary>;
  if (!game)
    return (
      <>
        {latest && (
          <div className="broadcast-resume" role="region" aria-label="Resume your broadcast">
            <span><b>Resume your broadcast</b> · {latest.label} · {latest.clock} · saved {savedAgo(latest.savedAt)}</span>
            <button className="btn primary" disabled={resumingLatest} onClick={() => void resumeLatest()}>↩ Resume</button>
          </div>
        )}
        {resumeNotice && <p className="bad center" role="status">{resumeNotice}</p>}
        {resumable && (
          <div className="rejoinbar">
            <span>
              You have a multiplayer game in progress in room <b>{resumable.code}</b>.
            </span>
            <button className="btn primary" onClick={() => void resume()}>
              ↩ Rejoin
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                clearSession();
                location.reload();
              }}
            >
              Forget it
            </button>
          </div>
        )}
        <Setup onStart={start} busy={busy} friends={soloPreview ? undefined : { onHost: host, onJoin: join, busy: friendsBusy, error: friendsError }} onLoad={() => setLoadOpen(true)} onTutorial={openTutorial} onProduce={produce} />
        {loadOpen && <LazyBoundary label="Loading saves…"><LazySavesDialog game={null} onLoad={openSave} onClose={() => setLoadOpen(false)} /></LazyBoundary>}
        {err && <p className="bad center">Scenario failed: {err}</p>}
      </>
    );
  if (game.scenario.observer) return <LazyBoundary label="Loading observer desk…"><LazyObserverDesk key={game.scenario.seed + game.scenario.network + gen} game={game} openingToken={openingToken} onNew={() => { setOpeningToken(null); setGame(null); }} onLoadSave={openSave}/></LazyBoundary>;
  if (game.scenario.primary) return <LazyBoundary label="Loading primary desk…"><LazyPrimaryDesk key={game.scenario.seed + game.scenario.network + gen} game={game} onNew={() => setGame(null)} onLoadSave={openSave}/></LazyBoundary>;
  return (
    <>
      <Desk key={game.scenario.seed + game.scenario.network + gen} game={game} onNew={() => setGame(null)} onLoadSave={openSave} onTutorial={openTutorial} />
      {LAB_BUILD && <LazyBoundary label="Loading lab tools…"><LazyLabPanel game={game} /></LazyBoundary>}
    </>
  );
}

export default function App() {
  const query = new URLSearchParams(location.search);
  if (query.has('observer-audio')) return <LazyBoundary label="Loading observer audio…"><LazyObserverAudioHarness post={query.get('post')} prefix={query.get('prefix') ?? ''} /></LazyBoundary>;
  const harness = query.get('observer-harness');
  if (harness) return <LazyBoundary label="Loading observer harness…"><LazyObserverHarness seed={harness} reckless={new URLSearchParams(location.search).get('reckless') === '1'} /></LazyBoundary>;
  // Desktop native output window: `/?output=1` shows only the control room's on-air picture.
  if (query.has('output')) return <LazyBoundary label="Loading broadcast output…"><LazyBroadcastOutput /></LazyBoundary>;
  // Broadcaster mode prototype: `/?broadcaster=SEED` until the setup screen offers it.
  // A shared broadcast room: `/?bcast=CODE` (invite links carry the credential in the URL fragment).
  if (query.has('bcast')) return <><UpdateBanner /><LazyBoundary label="Loading broadcast room…"><LazyBroadcastRoomRoute query={query} /></LazyBoundary></>;
  if (query.has('broadcaster')) return <><UpdateBanner /><LazyBoundary label="Loading control room…"><LazyBroadcasterRoute query={query} /></LazyBoundary></>;
  return <><UpdateBanner /><AppInner /></>;
}
