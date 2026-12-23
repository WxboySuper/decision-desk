import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadDistricts } from './HouseDistrictMap';
import { Game } from '../sim/engine';
import { Broadcast } from './Broadcast';
import { BalanceLayoutSelect, BoardGraphic } from './BroadcastBoards';
import { BOARD_PAGE_MS, boardPageCount } from './broadcast-board-pages';
import { EventCard } from './EventCards';
import { boardData } from './broadcast-graphics';
import type { BoardKind } from './broadcast-graphics-types';
import { CallGraphic } from './CallGraphic';
import { ObserverClosing } from './ObserverClosing';
import { ObserverLeadIn } from './ObserverLeadIn';
import { needsLeadIn, raceAfterGraphic, raceUnderGraphic, useStageWipe, useWipeLeave } from './observer-stage';
import type { ObserverDirectorItem } from './observer-director';
import { PresidentialProjection } from './PresidentialProjection';
import { ObserverBatchCard } from './ObserverBatchCard';
import { ObserverRundown } from './ObserverRundown';
import { pickSpotlight } from './observer-rundown';
import { useObserverAudio, useObserverFeed, useObserverPlaybackKeys } from './observer-hooks';
import { ObserverShell } from './ObserverShell';
import { LiveSidebar } from './LiveSidebar';
import { RaceBoard } from './RaceBoard';
import { RaceDetail } from './RaceDetail';
import { SavesDialog } from './SavesDialog';
import { clockParts } from './format';
import { Ctx, useGameVersion, type View } from './store';
import { useObserverClock, type PartyControls } from './observer-party';
import { mostRecentClosing } from './broadcast-graphics';
import { emptyObserverBoardRotation, pickObserverBoard, rotationViews, useObserverDirector, type CallMode } from './observer-director';
import { makeRecord, putSave, type SaveRecord } from './saves';

const BEAT_MS = 9_000;
const FIRST_BEAT_MS = 4_000;
const CALL_MODE_KEY = 'decision-desk:observer:callMode';
const readCallMode = (): CallMode => { try { return localStorage.getItem(CALL_MODE_KEY) === 'batch' ? 'batch' : 'each'; } catch { return 'each'; } };
const EVENT_CARD_MS = 4_500;
const BATCH_MS = 8_000;
const RETRACTION_MS = 7_000;
type Mode = 'broadcast' | 'explore';

/** Observer mode: follow a station's decision desk. The desk makes every call; you watch, browse and pause. */
export function ObserverDesk({ game, onNew, onLoadSave, party }: { game: Game; onNew: () => void; onLoadSave?: (rec: SaveRecord) => void; party?: PartyControls }) {
  useEffect(() => { void loadDistricts().catch(() => {}); }, []);
  useGameVersion(game);
  const station = game.scenario.observer!.station;
  const [mode, setMode] = useState<Mode>('broadcast');
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View>('broadcast');
  const [exploreTab, setExploreTab] = useState<'board' | 'races'>('board');
  const [saves, setSaves] = useState(false);
  const [callMode, setCallModeState] = useState<CallMode>(readCallMode);
  const setCallMode = (m: CallMode) => { setCallModeState(m); try { localStorage.setItem(CALL_MODE_KEY, m); } catch { /* session only */ } };
  const shown = useRef(new Set<string>());

  // The broadcast is on the air as soon as you arrive; pause whenever you like.
  useEffect(() => { if (!party && !game.isFinished()) game.setPlaying(true); }, [game, party]);

  const bulletinHolding = useCallback(() => false, []);
  const { recent, banners, pushEvents } = useObserverFeed(game, station.name);
  const director = useObserverDirector(game, bulletinHolding, callMode, pushEvents);
  const busy = !!director.current;
  const stage = useStageWipe();
  const { wipeTo, isBusy: wipeBusy } = stage;
  // What is actually on air. Items wait for the wipe (and an alert card) before they appear, and leave through another.
  const [presented, setPresented] = useState<ObserverDirectorItem | null>(null);
  const [boardOnAir, setBoardOnAir] = useState<{ kind: BoardKind; duration: number } | null>(null);
  const boardRotation = useRef(emptyObserverBoardRotation());
  const [leadIn, setLeadIn] = useState(false);
  const headRef = useRef<ObserverDirectorItem | null>(null);
  headRef.current = director.current;
  useEffect(() => {
    if (presented || !director.current) return;
    wipeTo(() => {
      const head = headRef.current;
      if (!head) return;
      setBoardOnAir(null);
      setSelected(s => raceUnderGraphic(s, head));
      setPresented(head);
      setLeadIn(head.kind === 'event' ? false : needsLeadIn(head));
    });
  }, [director.current?.id, presented, boardOnAir, stage.phase]);
  const leave = useWipeLeave(wipeTo, () => { if (mode === 'broadcast' && presented) setSelected(s => raceAfterGraphic(s, presented)); setPresented(null); setLeadIn(false); director.dismiss(); });
  const reportBusy = useObserverClock(game, party, () => director.hasPending());
  useEffect(() => { reportBusy(busy); }, [busy]);
  const playing = party ? party.playing : game.playing;


  // Graphics own the clock. Pause while anything is on air, resume the moment the last one clears.
  useEffect(() => {
    if (party) return;
    if (busy) { if (game.playing) game.setPlaying(false); return; }
    if (director.takeResume() && !game.playing) game.setPlaying(true);
  });

  // Between calls the broadcast keeps moving: it cuts to the closest uncalled race, then to the next chamber,
  // and so on. Viewers who switch to Explore take the wheel.
  const beat = useRef(0);
  useEffect(() => {
    if (mode !== 'broadcast') return;
    const views = rotationViews(game);
    const cut = () => {
      if (busy || !playing || boardOnAir || wipeBusy()) return;
      beat.current += 1;
      const lastClosing = mostRecentClosing(game);
      const justClosed = lastClosing !== undefined && lastClosing !== boardRotation.current.lastClosingShown;
      if ((justClosed || beat.current % 4 === 0) && !presented) {
        const picked = pickObserverBoard(game, boardRotation.current);
        boardRotation.current = picked.state;
        if (picked.kind) {
          const kind = picked.kind;
          wipeTo(() => {
            const pages = boardPageCount(boardData(kind, game, game));
            setSelected(null);
            setBoardOnAir({ kind, duration: Math.max(BEAT_MS, pages * BOARD_PAGE_MS) });
          });
          return;
        }
      }
      if (beat.current % 3 !== 0) {
        let [pick] = pickSpotlight(game, shown.current, 1);
        if (!pick && shown.current.size) { shown.current.clear(); [pick] = pickSpotlight(game, shown.current, 1); }
        if (pick) { shown.current.add(pick.contestId); const id = pick.contestId; wipeTo(() => setSelected(id)); return; }
      }
      if (views.length) {
        wipeTo(() => {
          setSelected(null);
          setView(cur => views[(Math.max(0, views.indexOf(cur as typeof views[number])) + 1) % views.length]);
        });
      }
    };
    const first = window.setTimeout(cut, FIRST_BEAT_MS);
    const timer = window.setInterval(cut, BEAT_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [game, mode, busy, playing, boardOnAir, presented, wipeTo, wipeBusy]);
  useEffect(() => {
    if (!boardOnAir) return;
    const timer = window.setTimeout(() => {
      wipeTo(() => setBoardOnAir(null));
    }, boardOnAir.duration);
    return () => window.clearTimeout(timer);
  }, [boardOnAir, wipeTo]);
  const current = presented;
  const currentContest = current && 'contestId' in current ? current.contestId : current?.kind === 'batch' ? current.contestIds[0] : null;
  // Cards without their own animation to advance them get a short on-air beat.
  useEffect(() => {
    if (!current || leadIn || current.kind === 'president' || current.kind === 'closing' || current.kind === 'call') return;
    const timer = window.setTimeout(leave, current.kind === 'retraction' ? RETRACTION_MS : current.kind === 'batch' ? BATCH_MS : EVENT_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [current?.id, leadIn, leave]);

  // Original score: starts on the first gesture, ducks under graphics, and punctuates calls.
  const audio = useObserverAudio({
    game,
    duckKey: director.current?.id,
    stinger: current && !leadIn ? {
      key: current.id,
      kind: current.kind === 'president' ? 'president' : current.kind === 'retraction' ? 'retraction' : current.kind === 'closing' ? 'closing' : 'call',
    } : null,
  });

  const ctx = useMemo(() => ({
    mp: null, game, selected, select: setSelected, view, setView, openReport: () => {}, openSaves: () => setSaves(true),
  }), [game, selected, view]);

  useObserverPlaybackKeys({ game, party, disabled: busy || saves });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); putSave(makeRecord(game, 'Quick save')).catch(console.error); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  const clock = clockParts(game.t, game.scenario.env.year);
  const finished = game.isFinished();
  const exploring = mode === 'explore';

  return <Ctx.Provider value={ctx}>
    <ObserverShell
      game={game}
      onNew={onNew}
      party={party}
      className={exploring ? 'observer-explore' : undefined}
      brandSubtitle={`ELECTION ${game.scenario.env.year} · DECISION DESK`}
      clock={clock}
      finished={finished}
      finishedLabel="COUNT COMPLETE"
      busy={busy}
      wipePhase={stage.phase}
      musicMuted={audio.musicMuted}
      sfxMuted={audio.sfxMuted}
      onToggleMusic={audio.toggleMusic}
      onToggleSfx={audio.toggleSfx}
      banners={banners}
      recent={recent}
      headerControls={<>
        <div className="observer-mode" role="group" aria-label="Viewing mode">
          <button type="button" aria-pressed={!exploring} className={!exploring ? 'on' : ''} onClick={() => setMode('broadcast')}>Broadcast</button>
          <button type="button" aria-pressed={exploring} className={exploring ? 'on' : ''} onClick={() => { setMode('explore'); setSelected(null); setView('broadcast'); }}>Explore</button>
        </div>
        <BalanceLayoutSelect />
        <select aria-label="How minor calls air" className="desk-speed" value={callMode} onChange={e => setCallMode(e.target.value as CallMode)}><option value="each">Every call on air</option><option value="batch">Batch minor calls</option></select>
      </>}
      headerActions={<button type="button" className="btn ghost" onClick={() => setSaves(true)}>Save</button>}
      stageAfterWipe={exploring && selected ? <aside className="observer-detail studio-analysis" aria-label="Race detail"><header className="studio-analysis-head"><div><small>RACE ANALYSIS</small><h2>{game.contests.find(c => c.id === selected)?.title ?? 'Selected race'}</h2></div><button type="button" className="btn ghost" onClick={() => setSelected(null)} aria-label="Close race detail">Close</button></header><RaceDetail game={game} id={selected} /></aside> : null}
      rundown={<ObserverRundown game={game} featured={selected} />}
      finale={finished && !busy ? <div className="observer-finale" role="status"><b>{station.name} · count complete</b><button type="button" className="btn primary" onClick={onNew}>Watch another night</button></div> : null}
      dialogs={saves ? <SavesDialog game={game} onClose={() => setSaves(false)} onLoad={rec => { setSaves(false); onLoadSave?.(rec); }} /> : null}
    >
      {exploring ? <div className="observer-explore-body">
        <header className="desk-workspace-heading">
          <div><small>VIEWER WORKSPACE · ELECTION {game.scenario.env.year}</small><h1>Explore</h1><p>Follow the live broadcast or inspect any race on the board.</p></div>
          <div className="desk-onboard"><small>RACES IN THIS NIGHT</small><b>{game.contests.length} contests</b></div>
        </header>
        <nav className="desk-secondary" aria-label="Explore">
          <button type="button" className={'tab' + (exploreTab === 'board' ? ' on' : '')} aria-pressed={exploreTab === 'board'} onClick={() => setExploreTab('board')}>Live board</button>
          <button type="button" className={'tab' + (exploreTab === 'races' ? ' on' : '')} aria-pressed={exploreTab === 'races'} onClick={() => setExploreTab('races')}>All races</button>
        </nav>
        <div className="desk-workspace" style={{ flexDirection: 'column', flex: 1, minHeight: 0 }}>
          {exploreTab === 'board'
            ? <section className="view" aria-label="Live election board" style={{ display: 'flex', flex: 1, minHeight: 0, padding: 0 }}><div className="live-split side-right"><div className="live-stage"><Broadcast game={game} /></div><LiveSidebar game={game} side="right" onSide={() => {}} /></div></section>
            : <section className="view observer-races" aria-label="All races" style={{ flex: 1, minHeight: 0 }}><RaceBoard game={game} /></section>}
        </div>
      </div> : <Broadcast game={game} clean />}
      {boardOnAir && !exploring && <div className="observer-board-live" style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
        <BoardGraphic board={boardData(boardOnAir.kind, game, game)} station={station} year={game.scenario.env.year} />
      </div>}
      {current && leadIn && current.kind !== 'event' && <ObserverLeadIn key={`lead:${current.id}`} game={game} item={current} station={station.name} onDone={() => setLeadIn(false)} />}
      {current?.kind === 'closing' && <ObserverClosing key={current.id} game={game} closeT={current.closeT} states={current.states} onDone={leave} />}
      {current?.kind === 'president' && <PresidentialProjection embedded game={game} announcement={current.announcement} network={station.name} autoAdvance continueLabel="Continue →" onContinue={leave} />}
      {!leadIn && (current?.kind === 'call' || current?.kind === 'retraction') && <CallGraphic embedded game={game} contestId={current.contestId} displayCall={{ candidateIndex: current.cand, network: station.name, ...(current.kind === 'retraction' ? { incorrect: true } : {}) }} autoAdvance continueLabel="Continue →" onContinue={leave} />}
      {!leadIn && current?.kind === 'batch' && <ObserverBatchCard game={game} contestIds={current.contestIds} station={station.name} onDone={leave} />}
      {!leadIn && current?.kind === 'event' && <EventCard key={current.id} event={current.event} game={game} station={station} onDone={leave} />}
    </ObserverShell>
  </Ctx.Provider>;
}
