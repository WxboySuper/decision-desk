import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadDistricts } from './HouseDistrictMap';
import { Game } from '../sim/engine';
import { Broadcast } from './Broadcast';
import { ShotPicture } from './broadcaster-program';
import type { Shot } from './broadcaster-types';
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
import { graphicCue } from './audio-cues';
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
import { useReviewKey } from './ShortcutHelp';
import { makeRecord, putSave, type SaveRecord } from './saves';
import { ObserverOpening } from './ObserverOpening';
import { shouldPlayObserverOpening } from './observer-opening';

const BEAT_MS = 9_000;
const FIRST_BEAT_MS = 4_000;
const CALL_MODE_KEY = 'decision-desk:observer:callMode';
const readCallMode = (): CallMode => { try { return localStorage.getItem(CALL_MODE_KEY) === 'batch' ? 'batch' : 'each'; } catch { return 'each'; } };
const EVENT_CARD_MS = 4_500;
const BATCH_MS = 8_000;
const RETRACTION_MS = 7_000;
type Mode = 'broadcast' | 'explore';

/** Observer mode: follow a station's decision desk. The desk makes every call; you watch, browse and pause. */
export function ObserverDesk({ game, onNew, onLoadSave, party, openingToken }: { game: Game; onNew: () => void; onLoadSave?: (rec: SaveRecord) => void; party?: PartyControls; openingToken?: string | null }) {
  useEffect(() => { void loadDistricts().catch(() => {}); }, []);
  useGameVersion(game);
  const station = game.scenario.observer!.station;
  const [mode, setMode] = useState<Mode>('broadcast');
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View>('broadcast');
  const [exploreTab, setExploreTab] = useState<'board' | 'races'>('board');
  const [saves, setSaves] = useState(false);
  const [callMode, setCallModeState] = useState<CallMode>(readCallMode);
  const openingAllowed = () => shouldPlayObserverOpening(openingToken, typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [opening, setOpening] = useState(openingAllowed);
  const setCallMode = (m: CallMode) => { setCallModeState(m); try { localStorage.setItem(CALL_MODE_KEY, m); } catch { /* session only */ } };
  const shown = useRef(new Set<string>());
  useEffect(() => { setOpening(openingAllowed()); }, [openingToken]);
  const finishOpening = useCallback(() => setOpening(false), []);

  // The broadcast is on the air as soon as you arrive; pause whenever you like.
  useEffect(() => { if (!party && !game.isFinished()) game.setPlaying(true); }, [game, party]);

  const bulletinHolding = useCallback(() => false, []);
  const { recent, banners, pushEvents } = useObserverFeed(game, station.name);
  const director = useObserverDirector(game, bulletinHolding, callMode, pushEvents);
  const busy = !!director.current || opening;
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
    if (opening || mode === 'explore' || presented || !director.current) return;
    const kind = director.current.kind;
    stage.run(kind === 'event' || kind === 'closing' ? 'wipe' : 'stinger', () => {
      const head = headRef.current;
      if (!head) return;
      setBoardOnAir(null);
      setSelected(s => raceUnderGraphic(s, head));
      setPresented(head);
      setLeadIn(head.kind === 'event' ? false : needsLeadIn(head));
    });
  }, [director.current?.id, presented, boardOnAir, stage.phase, mode, opening]);

  // Explore is for browsing: calls go to the lower banner and never take over the page.
  useEffect(() => {
    if (mode !== 'explore' || !director.current) return;
    setPresented(null);
    setLeadIn(false);
    director.dismiss();
  }, [mode, director.current?.id]);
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
    openingTheme: opening,
    duckKey: director.current?.id,
    stinger: current && !leadIn ? {
      key: current.id,
      ...(current.kind === 'retraction' ? { kind: 'retraction' as const } : { cue: graphicCue(game.byId, current) }),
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
  const toggleReview = () => {
    if (exploring && selected) { setSelected(null); return; }
    const next = selected ?? [...game.contests].filter(c => c.total > 0).sort((a, b) => b.total - a.total)[0]?.id ?? game.contests[0]?.id ?? null;
    setMode('explore'); setView('broadcast'); setSelected(next);
  };
  useReviewKey(false, toggleReview, !saves);
  // The director keeps control of shot timing. The producer's renderer paints each selected shot.
  const chamber = view === 'senate' || view === 'house' || view === 'governors' ? view : 'president';
  const viewerShot: Shot = selected ? { kind: 'race', contestId: selected } : { kind: 'chamber', view: chamber };
  const viewerPicture = <ShotPicture board={null} picture={game} shot={viewerShot} primarySeason={false} station={station} year={game.scenario.env.year} primaryParties={[]} />;

  return <Ctx.Provider value={ctx}>
    <ObserverShell
      game={game}
      onNew={onNew}
      party={party}
      className={exploring ? 'observer-explore' : undefined}
      onAir={!exploring}
      brandSubtitle={`ELECTION ${game.scenario.env.year} · DECISION DESK`}
      clock={clock}
      finished={finished}
      finishedLabel="COUNT COMPLETE"
      busy={busy}
      wipePhase={stage.phase} stinger={stage.kind === 'stinger'}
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
      stageAfterWipe={exploring && selected ? <aside className="observer-detail" aria-label="Race detail"><button type="button" className="btn ghost" onClick={() => setSelected(null)} aria-label="Close race detail">×</button><RaceDetail game={game} id={selected} /></aside> : null}
      rundown={<ObserverRundown game={game} featured={selected} />}
      finale={finished && !busy ? <div className="observer-finale" role="status"><b>{station.name} · count complete</b><button type="button" className="btn primary" onClick={onNew}>Watch another night</button></div> : null}
      dialogs={saves ? <SavesDialog game={game} onClose={() => setSaves(false)} onLoad={rec => { setSaves(false); onLoadSave?.(rec); }} /> : null}
    >
      {exploring ? <div className="observer-explore-body">
        <nav className="observer-tabs" aria-label="Explore">
          <button type="button" className={exploreTab === 'board' ? 'on' : ''} onClick={() => setExploreTab('board')}>Live board</button>
          <button type="button" className={exploreTab === 'races' ? 'on' : ''} onClick={() => setExploreTab('races')}>All races</button>
        </nav>
        {exploreTab === 'board'
          ? <section className="explore-live"><header><div><small>LIVE PICTURE</small><h2>{station.name} · {game.scenario.env.year}</h2></div><span>{selected ? 'Race spotlight' : 'Following the count'}</span></header><div className="live-split side-right"><div className="live-stage">{viewerPicture}</div><LiveSidebar game={game} side="right" onSide={() => {}} /></div></section>
          : <section className="observer-races explore-race-workspace"><header><div><small>DECISION DESK / EXPLORE</small><h2>Race explorer</h2><p>Search the count, compare results, and open a race for its map.</p></div><div className="explore-count"><b>{game.contests.length}</b><span>races in this election</span></div></header><RaceBoard game={game} /></section>}
      </div> : viewerPicture}
      {boardOnAir && !exploring && <div className="observer-board-live" style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
        <BoardGraphic board={boardData(boardOnAir.kind, game, game)} station={station} year={game.scenario.env.year} />
      </div>}
      {current && leadIn && current.kind !== 'event' && <ObserverLeadIn key={`lead:${current.id}`} game={game} item={current} station={station.name} onDone={() => setLeadIn(false)} />}
      {current?.kind === 'closing' && <ObserverClosing key={current.id} game={game} closeT={current.closeT} states={current.states} onDone={leave} />}
      {current?.kind === 'president' && <PresidentialProjection embedded game={game} announcement={current.announcement} network={station.name} autoAdvance continueLabel="Continue →" onContinue={leave} />}
      {!leadIn && (current?.kind === 'call' || current?.kind === 'retraction') && <CallGraphic embedded game={game} contestId={current.contestId} displayCall={{ candidateIndex: current.cand, network: station.name, ...(current.kind === 'retraction' ? { incorrect: true } : {}) }} autoAdvance continueLabel="Continue →" onContinue={leave} />}
      {!leadIn && current?.kind === 'batch' && <ObserverBatchCard game={game} contestIds={current.contestIds} station={station.name} onDone={leave} />}
      {!leadIn && current?.kind === 'event' && <EventCard key={current.id} event={current.event} game={game} station={station} onDone={leave} />}
      {opening && <ObserverOpening game={game} onDone={finishOpening} />}
    </ObserverShell>
  </Ctx.Provider>;
}
