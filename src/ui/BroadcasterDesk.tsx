import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useId, type ReactNode } from 'react';
import { loadDistricts } from './HouseDistrictMap';
import { Game, SLOW_SPEEDS, SPEEDS, speedValue } from '../sim/engine';
import { generateScenario } from '../sim/generate';
import { randomSeedString } from '../sim/rng';
import { AccessibleDialog } from './AccessibleDialog';
import { Broadcast } from './Broadcast';
import { boardPageCount, FIRST_BOARD_PAGE, type BoardPage } from './broadcast-board-pages';
import { useBoardPageClock } from './use-board-page-clock';
import { hasBoardContent, boardData, deskFlagEvents, deskWatchIds, preShowWatch, preShowSummaryEvent, emptyTracker, eventChannel, scanEvents, airableShot, boardOffered } from './broadcast-graphics';
import type { EventTracker, NightEvent } from './broadcast-graphics-types';
import { CallGraphic } from './CallGraphic';
import { currentPrimaryNight, NIGHT_OPEN_LEAD_MIN, primaryNights } from './primary-schedule';
import { PrimaryBroadcast, primaryClock, primaryDate } from './PrimaryBroadcast';
import { PrimaryNightOpen } from './PrimaryNightOpen';
import { catchUpLinkedPrimary, isLinkCatchingUp, LINK_CATCH_UP_FRAME_MS } from './broadcaster-link-catchup';
import { deadTimeTarget, expireNights, finishedPrimaryNight, linkSkipCap, nextNightStop, nextPrimaryNightJump, nightAt, primaryFeedItems, skipDeadTime } from './broadcaster-primary';
import { BroadcasterAlerts, BroadcasterInbox, inboxActions, type InboxEntry } from './BroadcasterInbox';
import { PitchTray } from './BroadcasterPitchTray';
import { pitchSentConfirmation } from './crew-feedback';
import { activateGraphic, BroadcasterGraphicsLibrary } from './BroadcasterGraphicsLibrary';
import { BroadcasterPrep } from './BroadcasterPrep';
import { LiveSidebar } from './LiveSidebar';
import type { RaceStatusFor } from './RaceListStatus';
import { ObserverBatchCard } from './ObserverBatchCard';
import { ObserverClosing } from './ObserverClosing';
import { ObserverLeadIn } from './ObserverLeadIn';
import { ObserverCredits } from './ObserverCredits';
import { bannerFor, ObserverChyron, type ChyronBanner } from './ObserverChyron';
import { Balance, ObserverRundown, Race } from './ObserverRundown';
import { PresidentialProjection } from './PresidentialProjection';
import { ThemeToggle } from './ThemeToggle';
import { needsLeadIn } from './observer-stage';
import { rotationViews, type DirectorItem } from './observer-director';
import { broadcasterRaceTag } from './broadcaster-race-tag';
import { crawlItems } from './observer-ticker';
import { observerScore } from './observer-audio';
import { graphicCue, playCue } from './audio-cues';
import { CallPresentationQueue } from './presidential-projection';
import { clockParts, speedLabel } from './format';
import { readableInk } from './station-color';
import { useGameVersion } from './store';
import { SOLO_GENERATION_VERSION } from './lab';
import { makeOnAir, snapshotOnAir } from './broadcaster-onair';
import type { SetupOptions, GameSnapshot } from '../sim/types';
import { difficultyParam, recklessParam } from './broadcaster-night';
import { loadSession, saveSession, type BroadcasterSessionState } from './broadcaster-session';
import { browserResumeStore, clearActivity, recordActivity, registerSaver, sessionDue, stripResumedParam } from './resume-after-update';
import { releaseHoldForPlay } from './broadcaster-play';
import { closingAt, earliestStop, nextClosingStop, speedAfterFastForward, stepClock, fastForwardStop, FAST_FORWARD_SPEED } from './broadcaster-clock';
import { autoCycleId, buildBroadcastRecord, defaultBroadcastName, leaveControlRoom, namedSaveId, newNamedSaveId, savedAtText, startOverControlRoom } from './broadcast-saves';
import { resumeBroadcastRecord, setPendingResume } from './broadcast-resume';
import { getSave, makeRecord, putSave, type BroadcastMeta, type SaveRecord } from './saves';
import { LazyBoundary, LazySavesDialog } from './lazy-screens';
import { localMusic } from './local-music';
import { deskMarkReason, deskStatus, updateDeskMarks, type DeskMarks } from './desk-marks';
import { applyEvents, emptyFeed, expireClosings, markAired, markSkipped, pending, recap as buildRecap, releaseClosings, shouldHold } from './broadcaster-feed';
import { addFeedItem, currentFeedItem, emptyAutoFeed, isRandomItem, isRandomSource, jumpTo, moveFeedItem, nextRandomPick, officeOf, RANDOM_OFFICES, RANDOM_PERIOD_SECONDS, RANDOM_RACE_SECONDS, randomKindOf, randomPickShot, randomRaceOptionsOf, removeFeedItem, resolveRoundupShot, autoShot, resolveSource, type RandomKind, type RandomRun, slotLabel, startRandomRun, stepFeed, updateFeedItem } from './broadcaster-autofeed';
import { RandomRaceFilters } from './broadcaster-random-filters';
import { Fit, Popover, RecapDialog, ShotContext, TRANSITIONS, TransitionOverlays, TransitionedPicture, TransitionSelect, useStageTransition, useUltrawide, type Line, REVEAL_MS } from './BroadcasterParts';
import { boardLabel } from './broadcast-graphics-types';
import type { AirMethod, AutoFeedItem, AutoFeedSource, AutoFeedState, FeedItem, FeedState, HoldRules, Shot, ShotLogEntry, TransitionKind } from './broadcaster-types';
import { projectionLandingShot, readyPreviousShot } from './projection-beats';
import { emptyCue, clearCue, cueAction, cueLabels, planTake, takePictureTiming, dropFeedIds, removeShot, removeLowerThird, removeBanner, removeCrawl, removeOverlay, hasGraphics, isEmptyCue } from './broadcaster-cue';
import type { Cue, TakeStep, ShelfItem, OverlaySpec } from './broadcaster-types';
import { addShelfItem, loadShelf, sameEntry, saveShelf, toggleShelfItem } from './broadcaster-shelf';
import { closingsAt } from './election-bulletins';
import { ScenarioLine } from './BroadcasterNightSettings';
import { KeyBadge, ShortcutCheatSheet, ShortcutSettings, useShortcuts } from './BroadcasterShortcuts';
import { BalanceLayoutSelect } from './BroadcastBoards';
import { formatCombo, loadKeymap, saveKeymap, type ShortcutAction } from './broadcaster-keys';
import { BroadcasterOverlayPreview } from './BroadcasterOverlayPreview';
import { BroadcasterFinale } from './BroadcasterFinale';
import { OnAirGraphicView, ProgramPicture, ShotPicture, type AirGraphic, type LowerThird } from './broadcaster-program';
import { BroadcastRail } from './BroadcastRail';
import { BROADCAST_OUTPUT_CHANNEL, buildBroadcastOutputFrame, decodeOutputMessage, encodeOutputMessage } from './broadcaster-output';
import { hasTauriShell, openBroadcastOutput } from './desktop';
import { nightOverState, shouldOpenRecap } from './broadcaster-finale';
import { airsItself, opToSteps, QUIET_AFTER_MS, ROLE_VIEWS, takeToOp, type DeskLink } from './broadcaster-link';
import { MapPanel } from './MapPanel';
import { delegationPages, HouseGraphic } from './HouseGraphic';
import { BroadcastDeskCall } from './BroadcastDeskCall';
import type { BroadcastAcceptedOp, BroadcastProgramOp, PitchSource } from '../shared/broadcast';

export type JobView = 'prep' | 'director' | 'rail' | 'graphics' | 'autofeed';
type ChamberView = 'president' | 'senate' | 'governors' | 'house';
type Chamber = 'PRES' | 'SEN' | 'HOU' | 'GOV';
type CallItem = Extract<FeedItem, { kind: 'call' }>;
type RetractionItem = Extract<FeedItem, { kind: 'retraction' }>;
type ClosingItem = Extract<FeedItem, { kind: 'closing' }>;
type AlertItem = Extract<FeedItem, { kind: 'rival' | 'tooClose' }>;
const VIEW_KEY = 'decision-desk:broadcaster:view';
const VIEWS: { id: JobView; label: string; hint: string; shortcut: ShortcutAction }[] = [
  { id: 'prep', shortcut: 'viewPrep', label: 'Prep', hint: 'Set up your watchlist, pinned graphics and auto feed' },
  { id: 'director', shortcut: 'viewDirector', label: 'Director', hint: 'Ready the next picture and take it on air' },
  { id: 'rail', shortcut: 'viewRail', label: 'Rail', hint: 'One big live picture; click a race to cut to it' },
  { id: 'graphics', shortcut: 'viewGraphics', label: 'Graphics', hint: 'How calls air, the lower third, banners and the crawl' },
  { id: 'autofeed', shortcut: 'viewAutofeed', label: 'Auto feed', hint: 'Program a looping playlist for quiet stretches' },
];
const LEGACY: Record<string, JobView> = { switcher: 'director', rail: 'rail', rundown: 'autofeed' };
const readView = (query?: URLSearchParams): JobView | undefined => {
  const asked = query?.get('view') ?? query?.get('layout') ?? '';
  const v = (VIEWS.some(x => x.id === asked) ? asked : LEGACY[asked]) as JobView | undefined;
  if (v) return v;
  try { const stored = localStorage.getItem(VIEW_KEY); if (VIEWS.some(x => x.id === stored)) return stored as JobView; } catch { /* none */ }
};
const CHAMBER_LABEL: Record<ChamberView, string> = { president: 'President', senate: 'Senate', governors: 'Governors', house: 'House' };
const LABEL_OF: Record<Chamber, string> = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' };
const HOLD_PRESETS: Record<string, { label: string; rules: HoldRules }> = {
  closings: { label: 'Hold for poll closings', rules: { closings: true, major: false, all: false } },
  major: { label: 'Hold for closings + major calls', rules: { closings: true, major: true, all: false } },
  all: { label: 'Hold for every call', rules: { closings: true, major: true, all: true } },
  never: { label: 'Never hold the clock', rules: { closings: false, major: false, all: false } },
};
const FEED_SECONDS = [5, 8, 10, 15, 20, 30, 45, 60, 90];
const BATCH_MS = 8_000;
const RETRACTION_MS = 7_000;
/** An auto-feed slot with nothing to show (say, "latest call" before any call) is skipped after this pause. */
const EMPTY_SLOT_MS = 2_000;
/** Random races period lengths offered in the loop list (seconds). */
const RANDOM_PERIOD_OPTIONS = [30, 60, 90, 120, 180, 300, 600];
/** In the control room the calls on the map are the ones you aired. */
const RACE_LIST_LABELS = { called: 'Aired calls', marksGroup: 'Desk' };
/** Fast-forward speed (index into SPEEDS). Every jump still has an exact room-clock cap. */
const FF_SPEED = FAST_FORWARD_SPEED;
const displayedClockRate = (idx: number) => `${speedValue(idx)} sim-min/s`;
/** How often a linked browser follows a live room clock while it is keeping up. A room clock is shown to the
 *  frame, but the control room only needs a steady monitor refresh (the same 5 Hz cadence a solo night renders). */
const LINK_FOLLOW_MS = 200;
/** More than this far behind the room clock, catch up every animation frame until back within reach. */
const LINK_FOLLOW_LAG_MINUTES = 0.5;

const sameShot = (a: Shot | null | undefined, b: Shot | null | undefined) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

function BoardPageControls({ label, clock, holdLabel }: { label: string; clock: ReturnType<typeof useBoardPageClock>; holdLabel: string }) {
  return <div className="bcr-board-pages" role="group" aria-label={`${label} board pages`}>
    <button type="button" aria-label={`Previous ${label} board page`} onClick={() => clock.step(-1)}>◀</button>
    <button type="button" aria-pressed={clock.held} onClick={clock.toggleHold}>{holdLabel}</button>
    <button type="button" aria-label={`Next ${label} board page`} onClick={() => clock.step(1)}>▶</button>
  </div>;
}
export function runTakeSteps(steps: TakeStep[], execute: (step: TakeStep) => void): void {
  for (const step of steps) execute(step);
}

/** Open with `/?broadcaster=SEED` (or `/?broadcaster` for a random night). Optional `view` (director, rail,
 *  graphics, autofeed), `station`, `color`, `chambers` (any of p, s, g, h) and `reckless=1`. Prototype entry until
 *  setup offers it. */
/** How often the night saves itself. */
const SESSION_SAVE_MS = 5_000;

export function BroadcasterRoute({ query }: { query: URLSearchParams }) {
  const [seed] = useState(() => {
    const given = query.get('broadcaster')?.trim();
    if (given && given !== '1') return given;
    const fresh = randomSeedString();
    const next = new URLSearchParams(query);
    next.set('broadcaster', fresh);
    history.replaceState(null, '', `${location.pathname}?${next}`);
    return fresh;
  });
  const options = useMemo((): SetupOptions => {
    const chambers = query.get('chambers') ?? 'psgh';
    const name = query.get('station')?.trim();
    const color = query.get('color')?.trim();
    const reckless = recklessParam(query.get('reckless'));
    return {
      seed, network: 'Decision Desk', assist: 'analyst', playMode: 'live',
      modes: { pres: chambers.includes('p'), sen: chambers.includes('s'), gov: chambers.includes('g'), hou: chambers.includes('h') },
      observer: { ...(reckless === false ? {} : { reckless }), ...(name || color ? { station: { ...(name ? { name } : {}), ...(color ? { color: color.startsWith('#') ? color : `#${color}` } : {}) } } : {}) },
      difficulty: difficultyParam(query.get('difficulty')),
      generationVersion: SOLO_GENERATION_VERSION as SetupOptions['generationVersion'], houseGeographyVersion: 3,
    };
  }, [seed]);
  // A saved night for this seed is offered for resuming before anything starts.
  const [saved] = useState(() => loadSession(seed));
  // Reopened after an in-app update (see resume-after-update.ts): resume the saved night without asking again.
  const autoResume = query.get('resumed') === '1';
  const [started, setStarted] = useState<{ game: Game; state?: BroadcasterSessionState } | null>(() => {
    if (saved && autoResume) {
      try { return { game: Game.restore(generateScenario(options), saved.snapshot), state: saved.state }; } catch { return null; }
    }
    return saved ? null : { game: new Game(generateScenario(options)) };
  });
  // This control room is now what an update should bring back. The marker is removed from the address once read.
  useEffect(() => {
    const search = stripResumedParam(location.search);
    if (search !== location.search) history.replaceState(null, '', `${location.pathname}${search}`);
    recordActivity({ kind: 'control-room', seed, url: `${location.pathname}${search}` }, browserResumeStore());
  }, [seed]);
  const [resumeError, setResumeError] = useState('');
  // Start over is the explicit way to remove this night (its session and its open-activity pointer).
  const fresh = () => { startOverControlRoom(seed, browserResumeStore()); setStarted({ game: new Game(generateScenario(options)) }); };
  const resume = () => {
    try { setStarted({ game: Game.restore(generateScenario(options), saved!.snapshot), state: saved!.state }); }
    catch { setResumeError("Couldn't resume this night (the app changed since it was saved). It is kept in Saves until you delete it."); }
  };
  if (!started) {
    const minutes = saved ? Math.max(0, Math.round((Date.now() - saved.savedAt) / 60_000)) : 0;
    return <div className="bcr-resume" role="dialog" aria-label="Resume your night">
      <div className="bcr-resume-card">
        <small>BROADCASTER · {seed}</small>
        <h2>{resumeError ? 'Start over' : 'Resume where you left off?'}</h2>
        <p>{resumeError || `${saved!.clock} · saved ${minutes === 0 ? 'just now' : `${minutes} min ago`}`}</p>
        <div className="bcr-resume-actions">
          {!resumeError && <button type="button" className="btn primary" onClick={resume} autoFocus>Resume</button>}
          <button type="button" className="btn" onClick={fresh}>Start over</button>
        </div>
      </div>
    </div>;
  }
  return <BroadcasterDesk key={seed} game={started.game} initialState={started.state} initialView={readView(query)} onNew={() => { leaveControlRoom(seed, browserResumeStore()); location.assign(location.pathname); }} />;
}

export function BroadcasterDesk({ game, onNew, initialView, initialState, link, roomBar, noCrew, produced, onFinished }: {
  game: Game; onNew: () => void; initialView?: JobView;
  /** Hide "Run with a crew…" (a full cycle can't become a room yet). */ noCrew?: boolean;
  /** A stage of a produced full cycle: its cycle is autosaved as it plays. */ produced?: { cycleSeed: string };
  /** Shown when the season's count is complete (a full cycle moves on to the conventions). */ onFinished?: { label: string; run: () => void };
  /** A saved session to resume (see broadcaster-session.ts). */ initialState?: BroadcasterSessionState;
  /** A shared broadcast room. Actions go to the room and come back as ops that every browser applies together. */
  link?: DeskLink;
  /** Room controls (crew, invites, your job) shown in the header. */
  roomBar?: ReactNode;
}) {
  useEffect(() => { void loadDistricts().catch(() => {}); }, []);
  const init = initialState;
  /** A primary season (the first stage of a full cycle) instead of a general election night. */
  const primarySeason = useMemo(() => game.contests.some(c => c.primary), [game]);
  const linkRef = useRef(link);
  linkRef.current = link;
  const role = link?.role ?? 'director';
  /** Pinned graphics are the producer's lane; only the director and producer may edit them. */
  const canPin = !link || role === 'director' || role === 'producer';
  const allowedViews = link ? ROLE_VIEWS[role] as readonly JobView[] : VIEWS.map(v => v.id);
  const viewChoices = VIEWS.filter(v => allowedViews.includes(v.id));
  const onAir = useMemo(() => { const view = makeOnAir(game); if (init?.aired.length) view.air(init.aired); return view; }, [game]);
  const air = onAir.game;
  useGameVersion(air);
  // Desktop output window: publish the picture state over a BroadcastChannel shared by both Tauri windows.
  const outputChannelRef = useRef<BroadcastChannel | null>(null);
  const outputSourceRef = useRef(`broadcast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const outputSeqRef = useRef(0);
  const outputLastRef = useRef<{ key: string; scenario: unknown; snapshotVersion: number } | null>(null);
  const outputSnapshotRef = useRef<{ version: number; scenario: unknown; snapshot: GameSnapshot } | null>(null);
  const outputClockRef = useRef({ phaseKey: '', phaseAt: 0, stageKey: '', stageAt: 0 });
  const outputPublishRef = useRef<(forceScenario?: boolean) => void>(() => {});
  useEffect(() => {
    if (!hasTauriShell() || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(BROADCAST_OUTPUT_CHANNEL);
    outputChannelRef.current = channel;
    channel.onmessage = (event) => {
      const message = decodeOutputMessage(event.data);
      if (message?.type === 'ready') outputPublishRef.current(true);
    };
    return () => {
      outputChannelRef.current = null;
      try { channel.postMessage(encodeOutputMessage({ type: 'stop', sourceId: outputSourceRef.current })); } catch { /* window is closing */ }
      channel.close();
    };
  }, []);
  // A linked room drives the night with runTo on every animation frame; coalesce its game notifications to the
  // same 5 Hz monitor cadence as a solo night so a slow browser is not rendering the control room every frame
  // while it catches up.
  useEffect(() => { game.setNotifyPace(link ? 200 : 0); return () => { game.setNotifyPace(0); }; }, [game, link]);
  const station = game.scenario.observer!.station;
  const year = game.scenario.env.year;
  const views = useMemo(() => rotationViews(game), [game]);
  const ultrawide = useUltrawide();

  const [view, setViewState] = useState<JobView>(() => {
    if (link && role === 'producer' && !init?.view && !initialView) return 'director';
    const wanted = (init?.view as JobView | undefined) ?? initialView ?? readView() ?? (game.t < 0 ? 'prep' : 'director');
    return allowedViews.includes(wanted) ? wanted : allowedViews[0] ?? 'director';
  });
  const setView = (v: JobView) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* session only */ } };
  const [live, setLive] = useState(() => init?.live ?? (game.playing || game.t >= 0));
  const [holdKey, setHoldKey] = useState(() => init && HOLD_PRESETS[init.holdKey] ? init.holdKey : 'closings');
  const hold = HOLD_PRESETS[holdKey].rules;
  const [autoCountdown, setAutoCountdown] = useState(() => {
    try { return localStorage.getItem('decision-desk:broadcaster:auto-countdown') !== 'false'; }
    catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('decision-desk:broadcaster:auto-countdown', String(autoCountdown)); } catch { /* Session only. */ }
  }, [autoCountdown]);
  // The countdown needs the clock stopped at its moment, whatever else is set to hold.
  const stopsForClosings = hold.closings || autoCountdown;
  const stopsForClosingsRef = useRef(stopsForClosings);
  stopsForClosingsRef.current = stopsForClosings;
  const [cutTx, setCutTx] = useState<TransitionKind>('wipe');
  const [takeTx, setTakeTx] = useState<TransitionKind | ''>('');
  const [autoReady, setAutoReady] = useState(false);
  const [callTx, setCallTx] = useState<TransitionKind>('stinger');
  const seed = String((game.scenario as { seed?: string }).seed ?? 'broadcaster');
  const [shelf, setShelf] = useState<ShelfItem[]>(() => link ? [] : loadShelf(seed));
  useEffect(() => { if (!linkRef.current) saveShelf(seed, shelf); }, [seed, shelf]);
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;
  /** Pinned graphics are shared in a room (the producer's lane): edits go to the room. */
  const editShelf = (next: ShelfItem[] | ((current: ShelfItem[]) => ShelfItem[])) => {
    const l = linkRef.current;
    if (!l) { setShelf(next); return; }
    l.send({ kind: 'pins', items: typeof next === 'function' ? next(shelfRef.current) : next });
  };
  const [cue, setCue] = useState<Cue>(() => init?.cue ?? emptyCue());
  const cueRef = useRef(cue); cueRef.current = cue;
  const [readEntries, setReadEntries] = useState<Record<string, boolean>>(() => init?.readEntries ?? {});
  const [houseVolume, setHouseVolume] = useState<'watched' | 'all' | 'off'>('all');
  /** Rival networks' calls and too-close notices are noise while producing: hidden unless turned on. */
  const [showRivals, setShowRivals] = useState(() => { try { return localStorage.getItem('decision-desk:broadcaster:rivals') === 'on'; } catch { return false; } });
  const toggleRivals = (on: boolean) => { setShowRivals(on); try { localStorage.setItem('decision-desk:broadcaster:rivals', on ? 'on' : 'off'); } catch { /* session only */ } };
  const [tracker, setTracker] = useState<EventTracker>(() => init?.tracker ?? emptyTracker());
  const preShow = useMemo(() => preShowWatch(game).map(race => race.contestId), [game]);
  const [nightEvents, setNightEvents] = useState<NightEvent[]>(() => init?.nightEvents ?? [preShowSummaryEvent(game, deskWatchIds({}, game, { preShow, game }))]);
  const hiddenKey = `decision-desk:broadcaster:hidden-watch:${seed}`;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(hiddenKey) ?? '[]');
      return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
    } catch { return new Set(); }
  });
  useEffect(() => {
    try { localStorage.setItem(hiddenKey, JSON.stringify([...hidden])); } catch { /* Session only. */ }
  }, [hiddenKey, hidden]);
  const hideDeskRace = (id: string) => setHidden(current => new Set([...current, id]));
  const lastScan = useRef(0);
  const [overlayHeld, setOverlayHeld] = useState(false);

  // ── Desk feed ──────────────────────────────────────────────────────────────────────────────────────────────
  const [feed, setFeed] = useState<FeedState>(() => init?.feed ?? emptyFeed());
  const airedTimes = useMemo(() => new Map(feed.items.flatMap(item =>
    item.kind === 'call' && item.airedT !== undefined ? [[item.contestId, item.airedT] as const] : [])), [feed.items]);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const lastPrimaryMinute = useRef<number | null>(null);
  useEffect(() => game.subscribe(() => {
    const { events } = game.observerEvents();
    const before = feedRef.current;
    const stale = before.items.some(i => i.kind === 'closing' && i.status === 'new' && i.closeT < game.t);
    // Primary cards open and nominations clinch on sim-minute boundaries; between them only desk events change the feed.
    const minute = Math.floor(game.t);
    const primaryDue = primarySeason && (lastPrimaryMinute.current !== minute || events.length > 0 || stale);
    if (primaryDue) lastPrimaryMinute.current = minute;
    const primary = primaryDue ? primaryFeedItems(before, game) : before;
    // A primary night opens (and a nomination clinches) without a desk event; it joins the feed here.
    const grew = primary.items.length !== before.items.length;
    const lateNight = primaryDue && before.items.some(i => i.kind === 'night' && i.status === 'new' && i.closeT < game.t);
    if (events.length || stale || grew || lateNight) setFeed(f => {
      const next = expireClosings(events.length ? applyEvents(f, events, game, station.name) : f, game.t);
      const prepared = primarySeason ? expireNights(primaryFeedItems(next, game), game.t) : next;
      // A closing the room already played through is handled even if its feed item arrives after the release.
      return releaseClosings(prepared, released.current);
    });
  }), [game, station.name, primarySeason]);
  const waiting = pending(feed);
  useEffect(() => game.subscribe(() => {
    const now = Date.now();
    if (now - lastScan.current < 500) return;
    lastScan.current = now;
    const scanned = scanEvents(tracker, game, onAir.game);
    if (scanned.events.length || scanned.tracker.seen.length !== tracker.seen.length) {
      setTracker(scanned.tracker);
      if (scanned.events.length) setNightEvents(events => [...events, ...scanned.events]);
    }
  }), [game, onAir, tracker]);
  // The desk's own labels on races it hasn't called (close race, almost ready, waiting on a batch…), shown and
  // filterable in the race lists so the producer can see what's going on back there.
  const [deskMarks, setDeskMarks] = useState<DeskMarks>(() => init?.deskMarks ?? {});
  const deskMarksRef = useRef(deskMarks);
  /** Races the desk has already announced as too close to call. */
  const tooCloseSeen = useRef(new Set<string>(init?.tooCloseSeen ?? []));
  useEffect(() => {
    let last = 0;
    return game.subscribe(() => {
      const now = Date.now();
      if (now - last < 500) return;
      last = now;
      const prev = deskMarksRef.current;
      const next = updateDeskMarks(prev, game, id => onAir.isAired(id));
      deskMarksRef.current = next;
      setDeskMarks(next);
      const events = deskFlagEvents(prev, next, game, air);
      // The desk declares a race too close to call once, as news.
      for (const contest of game.contests) {
        if (tooCloseSeen.current.has(contest.id) || onAir.isAired(contest.id) || game.t < contest.closeT) continue;
        const status = deskStatus(game, contest, onAir.isAired);
        if (status.key !== 'tooClose') continue;
        tooCloseSeen.current.add(contest.id);
        events.push({ id: `desktooclose:${contest.id}`, t: game.t, kind: 'deskFlag', flag: 'tooClose', headline: `DESK: TOO CLOSE TO CALL · ${broadcasterRaceTag(contest)}`, detail: status.detail, contestId: contest.id, state: contest.state });
      }
      if (events.length) setNightEvents(current => [...current, ...events]);
    });
  }, [game, air]);
  const deskWatch = deskWatchIds(deskMarks, air, { preShow, game, hidden });
  const deskWatchSet = new Set(deskWatch);
  const markReason = useCallback((contestId: string, mark: string) => { const c = game.byId.get(contestId); return c ? deskMarkReason(game, c, mark as never) : ''; }, [game]);

  // ── What's on screen ───────────────────────────────────────────────────────────────────────────────────────
  const [program, setProgram] = useState<Shot>(() => init?.program ?? (primarySeason ? { kind: 'primary', view: 'delegates' } : { kind: 'chamber', view: views[0] ?? 'president' }));
  const dataForShot = (shot: Shot | null, snapshot?: { game: Game; deskWatch: string[]; deskMarks: DeskMarks; airedTimes: ReadonlyMap<string, number> } | null) => {
    const picture = snapshot?.game ?? air;
    const aired = shot?.kind === 'board' ? airableShot(shot, picture) : null;
    if (aired?.kind !== 'board') return null;
    return boardData(aired.board, picture, picture, {
      watchlist: [...picture.starred], deskWatch: snapshot?.deskWatch ?? deskWatch,
      contestId: aired.contestId, state: aired.state, closeT: aired.closeT, office: aired.office, tonight: aired.tonight, airedTimes: snapshot?.airedTimes ?? airedTimes,
    });
  };
  const programBoard = dataForShot(program);
  const programPageCount = programBoard ? boardPageCount(programBoard) : program.kind === 'house-state' ? delegationPages(air, program.state) : 1;
  const programPages = useBoardPageClock(programPageCount, { identity: program.kind === 'house-state' ? program.state : undefined });
  const resetProgramPage = programPages.reset;
  /** 'auto' while program follows the auto feed; any other cut takes it back to 'manual'. */
  const [source, setSource] = useState<'manual' | 'auto'>(() => init?.source ?? 'manual');
  const [shots, setShots] = useState<ShotLogEntry[]>(() => init?.shots ?? []);
  const [lt, setLt] = useState<LowerThird>(() => (init?.lt as LowerThird | undefined) ?? { kind: 'auto' });
  const [crawlAuto, setCrawlAuto] = useState(() => init?.crawlAuto ?? true);
  const [crawlLines, setCrawlLines] = useState<Line[]>(() => init?.crawlLines ?? []);
  const [headlines, setHeadlines] = useState<Line[]>([]);
  const [banners, setBanners] = useState<ChyronBanner[]>([]);
  const [bannersWritten, setBannersWritten] = useState(() => init?.bannersWritten ?? 0);
  const producerBanner = useRef<string | null>(null);
  const [crawlDraft, setCrawlDraft] = useState('');
  const stage = useStageTransition();
  const { run: transition } = stage;
  const [queuedShot, setQueuedShot] = useState<{ shot: Shot; how: TransitionKind; page: BoardPage } | null>(null);
  const [, pumpPendingTake] = useState(0);
  /** Re-render when the playout clock changes playing/speed without the local game moving (e.g. a hold stop). */
  const [, setClockBeat] = useState(0);

  const headline = useCallback((id: string, text: string) => setHeadlines(h => [...h.filter(l => l.id !== id), { id, text }].slice(-8)), []);
  /** True while catching up on a room's old ops: apply what they did, but play no animations. */
  const quiet = useRef(false);
  const pushBanner = useCallback((b: ChyronBanner) => { if (!quiet.current) setBanners(prev => [...prev, b].slice(-6)); }, []);
  useEffect(() => {
    const last = feed.closedHeadlines[feed.closedHeadlines.length - 1];
    if (last) headline(last.id, last.text);
  }, [feed.closedHeadlines.length]);

  const take = useCallback((requested: Shot, how: TransitionKind, page = FIRST_BOARD_PAGE) => {
    // As we stand airs as the primary night board during a primary (see airableShot); anything else that cannot air does nothing.
    const shot = airableShot(requested, game);
    if (!shot) return;
    if (quiet.current) { setProgram(shot); resetProgramPage(page); setShots(s => [...s, { t: game.t, shot }]); return; }
    const apply = () => {
      setProgram(shot);
      resetProgramPage(page);
      setShots(s => [...s, { t: game.t, shot }]);
    };
    let started = true;
    if (covering.current) apply(); // Already under a take's cover: the picture changes inside that transition.
    else started = transition(how, apply);
    setQueuedShot(started ? null : { shot, how, page });
  }, [game, resetProgramPage, transition]);
  /** A cut made by hand: program leaves the auto feed. */
  const cut = (picked: Shot, how: TransitionKind) => {
    const shot = resolveRoundupShot(air, picked);
    const l = linkRef.current;
    if (l) { l.send({ kind: 'take', picture: { kind: 'manual', shot }, transition: how }); return; }
    setSource('manual'); take(shot, how);
  };

  // ── Graphics queue: each item enters with its own transition ──────────────────────────────────────────────
  const [queue, setQueue] = useState<AirGraphic[]>([]);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  /** A shot taken together with graphics lands underneath as the last graphic leaves (graphics first, then the
   *  new picture), instead of cutting to the shot before the graphics. */
  const afterGraphics = useRef<{ shot: Shot; page: BoardPage; how: TransitionKind; source: 'feed' | 'shot' | 'projection' } | null>(null);
  /** True while a take's own transition covers the screen: the picture and graphics it carries land inside it. */
  const covering = useRef(false);
  const txFor = useRef(new Map<string, TransitionKind>());
  /** Calls cued as 'alert first' get the station alert card before the projection; the rest play as cutscenes. */
  const alertCalls = useRef(new Set<string>());
  const head = queue[0] ?? null;
  const headRef = useRef(head);
  headRef.current = head;
  const [presented, setPresented] = useState<AirGraphic | null>(null);
  const presentedRef = useRef(presented);
  presentedRef.current = presented;
  const [leadIn, setLeadIn] = useState(false);
  const finishLeadIn = useCallback(() => setLeadIn(false), []);
  /** A take waiting for the stage (or for the graphic on air to leave), with the transition that covers it. */
  const pendingTake = useRef<{ run: () => void; tx: TransitionKind; coverCall: boolean } | null>(null);
  /** Puts a graphic on air, its lead-in first where it has one. */
  const presentFor = (item: AirGraphic) => {
    setPresented(item);
    if (item.kind === 'event' || item.kind === 'alert' || item.kind === 'closingCue' || item.kind === 'night' || item.kind === 'nomination') setLeadIn(false);
    else setLeadIn(needsLeadIn(item) && (item.kind !== 'call' || alertCalls.current.has(item.id)));
  };
  useEffect(() => {
    if (presented || !head || pendingTake.current || queuedShot) return;
    transition(txFor.current.get(head.id) ?? 'wipe', () => presentFor(head));
  }, [head?.id, presented, stage.phase, queuedShot]);
  /** Takes the graphic on air off, inside whatever transition is running. */
  const graphicOff = () => {
    const id = headRef.current?.id;
    setPresented(null); setLeadIn(false); setQueue(q => q.slice(1)); if (id) txFor.current.delete(id); setOverlayHeld(false);
  };
  const leaving = useRef(false);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    // The picture waiting behind the graphic lands in the same transition that takes the graphic off. A graphic
    // queued behind it enters in that transition too, so nothing behind either one shows between them.
    const landing = queueRef.current.length <= 1 ? afterGraphics.current : null;
    const next = queueRef.current[1];
    const how = landing ? landing.how : next ? (txFor.current.get(next.id) ?? 'wipe') : 'cut';
    const started = transition(how, () => {
      if (landing) {
        graphicOff();
        afterGraphics.current = null;
        if (landing.source === 'projection') setSource('manual');
        setProgram(landing.shot); resetProgramPage(landing.page); setShots(s => [...s, { t: game.t, shot: landing.shot }]);
      } else if (next) {
        covering.current = true;
        try { graphicOff(); presentFor(next); } finally { covering.current = false; }
      } else graphicOff();
    }, () => { leaving.current = false; });
    if (!started) { leaving.current = false; window.setTimeout(leave, 150); }
  }, [transition, game, resetProgramPage]);
  const closingDone = useCallback(() => { if (!overlayHeld) leave(); }, [leave, overlayHeld]);
  useEffect(() => {
    if (!presented || overlayHeld || leadIn || presented.kind === 'event' || presented.kind === 'alert' || presented.kind === 'closingCue' || presented.kind === 'president' || presented.kind === 'closing' || presented.kind === 'call' || presented.kind === 'night' || presented.kind === 'nomination') return;
    // Calls (House included) advance themselves once their animation lands; only these cards need a timer.
    const timer = window.setTimeout(leave, presented.kind === 'retraction' ? RETRACTION_MS : BATCH_MS);
    return () => window.clearTimeout(timer);
  }, [presented?.id, leadIn, leave, overlayHeld]);
  const busy = queue.length > 0;
  const enteredUnderCover = useRef(false);
  const enqueue = (items: AirGraphic[], tx: TransitionKind) => {
    if (!items.length || quiet.current) return;
    items.forEach(item => txFor.current.set(item.id, tx));
    // Under a take's own cover the first graphic goes on air inside that same transition, not after a second one.
    if (covering.current && !enteredUnderCover.current && queueRef.current.length <= (presentedRef.current ? 1 : 0)) {
      enteredUnderCover.current = true;
      presentFor(items[0]!);
    }
    setQueue(q => [...q, ...items]);
  };

  // ── Airing ─────────────────────────────────────────────────────────────────────────────────────────────────
  const presentations = useMemo(() => new CallPresentationQueue(air), [air]);
  const callText = (contestId: string, cand: number) => {
    const c = game.byId.get(contestId);
    return c ? `${station.name} PROJECTS: ${c.cands[cand]?.name ?? ''} wins ${c.title}` : '';
  };
  const airCalls = (items: CallItem[], method: AirMethod, tx: TransitionKind = callTx, style: 'cutscene' | 'alert' = 'cutscene') => {
    items = items.filter(i => feedRef.current.items.find(x => x.id === i.id)?.status === 'new');
    if (!items.length) return;
    if (style === 'alert') items.forEach(i => alertCalls.current.add(i.id));
    onAir.air(items.map(i => i.contestId));
    setFeed(f => markAired(f, items.map(i => i.id), method, game.t));
    setCue(current => dropFeedIds(current, items.map(i => i.id)));
    const out: DirectorItem[] = [];
    if (method === 'batch') out.push({ id: `batch:${items[0].id}`, kind: 'batch', contestIds: items.map(i => i.contestId), tier: 'HOU' });
    for (const i of items) {
      if (method === 'graphic') out.push({ id: i.id, kind: 'call', contestId: i.contestId, cand: i.cand, tier: i.tier, first: i.first });
      // The 270 moment always gets its own graphic, however the call that crossed it aired.
      presentations.present([i.contestId]);
      for (const e of presentations.entries) if (e.kind === 'president') out.push({ id: `${i.id}:270`, kind: 'president', contestId: e.contestId, cand: i.cand, tier: 'PRES', announcement: e.announcement });
      presentations.entries = [];
      const text = callText(i.contestId, i.cand);
      headline(i.id, text);
      if (method === 'banner') pushBanner(bannerFor(i.id, i.first ? 'FIRST TO CALL' : 'PROJECTION', text, 'first'));
    }
    // A projection on air: the picture it covers goes to Up next when that is empty, and once it settles the race it
    // called stays on air. A take that already set a picture to land (its own shot) keeps it.
    if (method === 'graphic' && style === 'cutscene' && items.length === 1 && !quiet.current) {
      setCue(current => readyPreviousShot(current, program));
      if (!afterGraphics.current || afterGraphics.current.source === 'feed') {
        afterGraphics.current = { shot: projectionLandingShot(items[0]!.contestId), page: FIRST_BOARD_PAGE, how: tx, source: 'projection' };
      }
    }
    enqueue(out, tx);
  };
  const airCorrection = (item: RetractionItem, method: AirMethod, tx: TransitionKind = 'wipe') => {
    onAir.unair([item.contestId]);
    setFeed(f => markAired(f, [item.id], method, game.t));
    headline(item.id, `CORRECTION: ${station.name} RETRACTS ITS CALL IN ${game.byId.get(item.contestId)?.title ?? 'THIS RACE'}`);
    if (method !== 'crawl') enqueue([{ id: item.id, kind: 'retraction', contestId: item.contestId, cand: item.cand, tier: item.tier }], tx);
  };
  /** A primary night's card: running it (or skipping it) releases the clock hold at that night. */
  const airNight = (date: string, feedId: string | undefined, tx: TransitionKind) => {
    releasedNights.current.add(date);
    if (feedId) { setFeed(f => markAired(f, [feedId], 'graphic', game.t)); setCue(current => dropFeedIds(current, [feedId])); }
    enqueue([{ id: `night:${date}:${feedId ?? Date.now()}`, kind: 'night', date }], tx);
  };
  const airNomination = (party: 'D' | 'R', index: number, feedId: string | undefined, tx: TransitionKind) => {
    if (feedId) { setFeed(f => markAired(f, [feedId], 'graphic', game.t)); setCue(current => dropFeedIds(current, [feedId])); }
    enqueue([{ id: `nominee:${party}:${feedId ?? Date.now()}`, kind: 'nomination', party, index }], tx);
  };
  const runCountdown = (item: ClosingItem, tx: TransitionKind = 'wipe') => {
    setCue(current => ({ ...current, overlays: current.overlays.filter(({ overlay }) => overlay.kind !== 'closing' || overlay.closeT !== item.closeT) }));
    setFeed(f => markAired(f, [item.id], 'graphic', game.t));
    enqueue([{ id: item.id, kind: 'closing', closeT: item.closeT, states: item.states, tier: 'PRES' }], tx);
  };
  const alertText = (item: AlertItem) => {
    const c = game.byId.get(item.contestId);
    if (!c) return '';
    return item.kind === 'rival' ? `${item.network} projects ${c.cands[item.cand]?.name ?? ''} in ${c.title}` : `${c.title} is too close to call`;
  };
  const airAlert = (item: AlertItem) => {
    setFeed(f => markAired(f, [item.id], 'banner', game.t));
    pushBanner(bannerFor(item.id, item.kind === 'rival' ? 'RIVAL CALL' : 'TOO CLOSE', alertText(item), item.kind === 'rival' ? 'rival' : 'close'));
  };
  const skip = (ids: string[]) => {
    const l = linkRef.current;
    if (l) { if (ids.length) l.send({ kind: 'dismiss-feed', ids: ids.slice(0, 100) }); return; }
    skipLocal(ids);
  };
  const skipLocal = (ids: string[]) => {
    const closings = new Set(waiting.flatMap(item => item.kind === 'closing' && ids.includes(item.id) ? [item.closeT] : []));
    for (const item of waiting) if (item.kind === 'night' && ids.includes(item.id)) releasedNights.current.add(item.date);
    setFeed(f => markSkipped(f, ids));
    setCue(current => {
      const next = dropFeedIds(current, ids);
      return { ...next, overlays: next.overlays.filter(({ overlay }) => overlay.kind !== 'closing' || !closings.has(overlay.closeT)) };
    });
  };

  const executeSteps = (steps: TakeStep[], override: TransitionKind | '', page: BoardPage, overlayTx: TransitionKind[] = [], auto: { how: TransitionKind; quiet: boolean; page?: BoardPage } | null = null) => {
    const withGraphics = !quiet.current && steps.some(step => step.kind === 'overlay');
    if (auto) {
      if (auto.quiet) setSource('auto');
      // The feed's picture waits behind the graphics in this take, like a shot does.
      else if (takePictureTiming(steps, true) === 'after-graphics') {
        if (autoFeed.items.length && feedShot) { setSource('auto'); afterGraphics.current = { shot: feedShot, page: auto.page ?? page, how: auto.how, source: 'feed' }; }
      } else goAuto(auto.how, auto.page);
    }
    let overlayIndex = 0;
    runTakeSteps(steps, step => {
      if (step.kind === 'shot') {
        setSource('manual');
        if (withGraphics) afterGraphics.current = { shot: step.shot, page, how: override || cutTx, source: 'shot' };
        else take(step.shot, override || cutTx, page);
      }
      else if (step.kind === 'lowerThird') setLt(step.spec);
      else if (step.kind === 'banner') { pushBanner(bannerFor(`custom:${Date.now()}`, step.spec.tag, step.spec.text, step.spec.tone)); if (producerBanner.current === JSON.stringify(step.spec)) { setBannersWritten(n => n + 1); producerBanner.current = null; } }
      else if (step.kind === 'crawl') { setCrawlAuto(false); setCrawlLines(step.lines.map((text, i) => ({ id: `cue-crawl:${Date.now()}:${i}`, text }))); }
      else executeOverlay(step.overlay, overlayTx[overlayIndex++] ?? override);
    });
  };
  /** The transition a graphic gets when the take doesn't choose one. */
  function defaultOverlayTx(overlay: OverlaySpec): TransitionKind {
    if (overlay.kind === 'calls') return overlay.style === 'alert' && callTx === 'cut' ? 'stinger' : callTx;
    if (overlay.kind === 'correction' || overlay.kind === 'nomination') return callTx;
    return overlay.kind === 'closing' && overlay.mode === 'live' ? 'wipe' : 'cut';
  }
  /** The transition that covers a take: the take's own choice, else its first graphic's, else the picture's. */
  function startsWithCall(steps: TakeStep[]) {
    const first = steps.find(step => step.kind === 'overlay')?.overlay;
    return first?.kind === 'nomination' || (first?.kind === 'calls' && first.method === 'batch')
      || ((first?.kind === 'calls' || first?.kind === 'correction') && first.method === 'graphic');
  }
  function takeCoverTx(steps: TakeStep[], auto: boolean, explicit: TransitionKind | '' | undefined): TransitionKind {
    if (explicit) return explicit;
    const first = steps.find((step): step is Extract<TakeStep, { kind: 'overlay' }> => step.kind === 'overlay');
    if (first) return defaultOverlayTx(first.overlay);
    return auto ? autoTx : cutTx;
  }
  function executeOverlay(overlay: OverlaySpec, override: TransitionKind | '') {
    if (overlay.kind === 'calls') {
      const items = overlay.feedIds.map(id => feedRef.current.items.find(item => item.id === id)).filter((item): item is CallItem => item?.kind === 'call');
      airCalls(items, overlay.method, override || (overlay.style === 'alert' && callTx === 'cut' ? 'stinger' : callTx), overlay.style ?? 'cutscene');
    } else if (overlay.kind === 'correction') {
      const item = feedRef.current.items.find(entry => entry.id === overlay.feedId);
      if (item?.kind === 'retraction') airCorrection(item, overlay.method, override || defaultOverlayTx(overlay));
    } else if (overlay.kind === 'closing') {
      const item = feedRef.current.items.find(entry => entry.kind === 'closing' && entry.closeT === overlay.closeT);
      const states = item?.kind === 'closing' ? item.states : closingsAt(game, overlay.closeT);
      if (overlay.mode === 'live' && item?.kind === 'closing' && item.status === 'new' && game.t <= item.closeT && (linkRef.current || closingAt(game, released.current) === item.closeT)) runCountdown(item, override || undefined);
      else enqueue([{ id: `closing:${overlay.mode}:${overlay.closeT}:${Date.now()}`, kind: 'closingCue', closeT: overlay.closeT, states, mode: overlay.mode === 'replay' ? 'replay' : 'preview' }], override || defaultOverlayTx(overlay));
    } else if (overlay.kind === 'night') {
      const item = feedRef.current.items.find(entry => entry.kind === 'night' && (entry.id === overlay.feedId || entry.date === overlay.date));
      airNight(overlay.date, item?.status === 'new' ? item.id : undefined, override || defaultOverlayTx(overlay));
    } else if (overlay.kind === 'nomination') {
      const item = feedRef.current.items.find(entry => entry.kind === 'nomination' && (entry.id === overlay.feedId || (entry.party === overlay.party && entry.index === overlay.index)));
      airNomination(overlay.party, overlay.index, item?.status === 'new' ? item.id : undefined, override || defaultOverlayTx(overlay));
    } else if (overlay.kind === 'event') {
      const event = nightEvents.find(entry => entry.id === overlay.eventId) ?? overlay.event;
      // Desk flags are control-room notes; they never go to air.
      if (event && event.kind !== 'deskFlag') enqueue([{ id: event.id, kind: 'event', event }], override || defaultOverlayTx(overlay));
    } else {
      const item = feedRef.current.items.find(entry => entry.id === overlay.feedId);
      if (item?.kind === 'rival' || item?.kind === 'tooClose') airAlert(item);
    }
  }
  const takeCue = (mode: 'all' | 'gfx') => {
    if (pendingTake.current) return;
    const plan = planTake(cueRef.current, mode);
    const takeAuto = mode === 'all' && autoReady;
    if (!takeAuto && !plan.steps.length) return;
    const page = { index: previewPages.index, held: previewPages.held };
    setCue(plan.rest);
    if (mode === 'all') setAutoReady(false);
    setTakeTx('');
    const l = linkRef.current;
    if (l) {
      const live = plan.steps.filter(step => airsItself(role, step.kind));
      const eventFor = (id: string) => nightEvents.find(event => event.id === id);
      const op = takeToOp(live, {
        auto: role === 'director' && takeAuto, transition: takeTx || (takeAuto ? autoTx : cutTx),
        overlayTx: overlay => takeTx || defaultOverlayTx(overlay), eventFor,
      });
      // The director's own lower third, crawl or banner also covers a staffed Graphics or Producer lane.
      if (op) l.send(role === 'director' && op.graphics && (op.graphics.lowerThird || op.graphics.crawl || op.graphics.banner !== undefined) ? { ...op, directorTake: true } : op);
      if (role !== 'director') {
        const labels = new Map(cueRef.current.overlays.map(item => [JSON.stringify(item.overlay), item.label]));
        const sources: PitchSource[] = plan.steps.filter(step => !airsItself(role, step.kind)).map(step =>
          step.kind === 'shot' ? { kind: 'shot', shot: step.shot }
          : step.kind === 'lowerThird' ? { kind: 'lowerThird', spec: step.spec }
          : step.kind === 'banner' ? { kind: 'banner', spec: step.spec }
          : step.kind === 'crawl' ? { kind: 'crawl', lines: step.lines.slice(0, 8).map(line => line.slice(0, 160)) }
          : { kind: 'overlay', spec: step.overlay.kind === 'event' ? { ...step.overlay, event: eventFor(step.overlay.eventId) } : step.overlay, label: (labels.get(JSON.stringify(step.overlay)) ?? 'Graphic').slice(0, 160) });
        if (takeAuto) sources.push({ kind: 'auto' });
        const note = pitchNote.trim().slice(0, 160);
        for (const source of sources) l.send({ kind: 'suggest', action: 'add', suggestion: { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, source, note } });
        const confirmation = pitchSentConfirmation(sources.length);
        if (confirmation) notify(confirmation);
        setPitchNote('');
      }
      return;
    }
    pendingTake.current = {
      run: () => executeSteps(plan.steps, takeTx, page, [], takeAuto ? { how: takeTx || autoTx, quiet: false, page } : null),
      coverCall: startsWithCall(plan.steps),
      tx: takeCoverTx(plan.steps, takeAuto, takeTx),
    };
  };

  // ── Auto feed: a looping playlist that always runs; program follows it while the source is 'auto' ──────────
  const [autoTx, setAutoTx] = useState<TransitionKind>(() => {
    try { return TRANSITIONS.find(t => t.kind === localStorage.getItem('decision-desk:broadcaster:auto-transition'))?.kind ?? 'dissolve'; }
    catch { return 'dissolve'; }
  });
  useEffect(() => {
    try { localStorage.setItem('decision-desk:broadcaster:auto-transition', autoTx); } catch { /* Session only. */ }
  }, [autoTx]);
  const [autoFeed, setAutoFeed] = useState<AutoFeedState>(() => init?.autoFeed ?? emptyAutoFeed());
  const autoFeedRef = useRef(autoFeed);
  autoFeedRef.current = autoFeed;
  /** The auto feed playlist is shared in a room (the producer's lane): edits go to the room. Stepping through it
   *  stays local: every browser runs the same loop. */
  const editFeed = (change: (current: AutoFeedState) => AutoFeedState) => {
    const l = linkRef.current;
    if (!l) { setAutoFeed(change); return; }
    l.send({ kind: 'playlist', items: change(autoFeedRef.current).items });
  };
  const jumpFeed = (id: string) => {
    const l = linkRef.current;
    if (l) l.send({ kind: 'playlist-jump', itemId: id });
    else setAutoFeed(a => jumpTo(a, id));
  };
  const [feedCycle, setFeedCycle] = useState(0);
  const [feedShot, setFeedShot] = useState<Shot | null>(null);
  const [feedSince, setFeedSince] = useState(() => Date.now());
  const feedShotRef = useRef(feedShot);
  feedShotRef.current = feedShot;
  /** The desk's full game. Called races are read from it: the on-air view only holds the calls that aired. */
  const deskGameRef = useRef(game);
  deskGameRef.current = game;
  /** The running random races period (see broadcaster-autofeed.ts). Local to this browser; it restarts on resume. */
  const randomRun = useRef<RandomRun | null>(null);
  /** The producer's note on a random races item: why its last pick widened past the filters, or that nothing was ready. */
  const [randomNote, setRandomNote] = useState<{ itemId: string; text: string } | null>(null);
  /** Feed items in a row that found nothing to show. The feed skips them at once until it has been round once. */
  const emptyFeedRuns = useRef(0);
  const gameOffices = useMemo(() => new Set(game.contests.map(contest => officeOf(contest.kind))), [game]);
  /** Cut to the next random pick (a race or a state) for the running period, or null while none is eligible. */
  const nextRandomShot = (kind: RandomKind, item: AutoFeedItem): Shot | null => {
    const next = randomRun.current && nextRandomPick(deskGameRef.current, kind, randomRun.current, randomRaceOptionsOf(item));
    if (!next) return null;
    randomRun.current = next.run;
    setRandomNote(next.note ? { itemId: item.id, text: next.note } : null);
    return autoShot(deskGameRef.current, randomPickShot(kind, next.id));
  };
  const playing = currentFeedItem(autoFeed);
  /** The primary night on air. When the next one opens, the feed picks again straight away. */
  const feedNight = primarySeason ? currentPrimaryNight(primaryNights(air))?.date : undefined;
  useEffect(() => {
    if (!playing) { setFeedShot(null); return; }
    let shot: Shot | null;
    const kind = playing && randomKindOf(playing.source);
    if (playing && kind) {
      randomRun.current = startRandomRun(randomRun.current, playing.id, air.t);
      shot = nextRandomShot(kind, playing);
    } else shot = resolveSource(air, playing.source, feedShotRef.current);
    if (shot?.kind === 'board' && !hasBoardContent(dataForShot(shot))) shot = null;
    setFeedSince(Date.now());
    if (shot) setFeedShot(shot);
    // Nothing for this item, and what is up belongs to an earlier night: the delegate count takes over.
    else if (feedShotRef.current && !autoShot(air, feedShotRef.current)) setFeedShot({ kind: 'primary', view: 'delegates' });
    // Skip empty items immediately. After one full loop of them the feed waits
    // a beat per period instead, so a playlist with nothing ready does not spin.
    if (shot) emptyFeedRuns.current = 0;
    else {
      emptyFeedRuns.current++;
      if (kind)
      setRandomNote({ itemId: playing.id, text: 'Nothing to show yet: no closed race is ready for this period, so the feed moved on.' });
    }
    const moveOn = !shot && emptyFeedRuns.current <= autoFeedRef.current.items.length;
    const timer = window.setTimeout(() => {
      setAutoFeed(stepFeed);
      setFeedCycle(cycle => cycle + 1);
    }, shot ? playing.seconds * 1000 : moveOn ? 0 : EMPTY_SLOT_MS);
    return () => window.clearTimeout(timer);
  }, [playing?.id, playing?.seconds, feedCycle, feedNight]);
  useEffect(() => {
    // Random races cut to a new race every raceSeconds until the period (the item's length) ends.
    if (!playing) return;
    const kind = randomKindOf(playing.source);
    if (!kind) return;
    const cut = window.setInterval(() => {
      const shot = nextRandomShot(kind, playing);
      if (shot) setFeedShot(shot);
    }, (playing.raceSeconds ?? RANDOM_RACE_SECONDS) * 1000);
    return () => window.clearInterval(cut);
  }, [playing?.id, playing?.raceSeconds, playing?.randomRaces, feedCycle, feedNight]);
  useEffect(() => {
    // The auto feed waits while a graphic is up, so it never transitions underneath (or over) an animation.
    if (source !== 'auto' || !feedShot || busy || pendingTake.current || queuedShot || stage.isBusy() || sameShot(feedShot, program)) return;
    take(feedShot, playing?.transition ?? autoTx);
  }, [source, feedShot, busy, stage.phase, program, queuedShot]);
  useEffect(() => {
    if (queuedShot && !stage.isBusy()) take(queuedShot.shot, queuedShot.how, queuedShot.page);
  }, [queuedShot, stage.phase, stage.isBusy, take]);
  useEffect(() => {
    const pending = pendingTake.current;
    if (!pending || stage.isBusy()) return;
    pendingTake.current = null;
    if (!presentedRef.current && !pending.coverCall) { pending.run(); return; }
    // A graphic on air leaves under the take's own transition, so nothing behind it shows before the take lands.
    transition(pending.tx, () => {
      covering.current = true;
      enteredUnderCover.current = false;
      try {
        if (presentedRef.current) graphicOff();
        // A take made by the producer replaces the results a projection was going to leave on air.
        afterGraphics.current = null;
        pending.run();
      } finally { covering.current = false; }
    });
  });
  useEffect(() => {
    const landing = afterGraphics.current;
    if (!landing || queue.length || presented || pendingTake.current || stage.isBusy()) return;
    afterGraphics.current = null;
    if (landing.source === 'projection') setSource('manual');
    take(landing.shot, landing.how, landing.page);
  });
  const goAuto = (how: TransitionKind, page?: BoardPage) => {
    if (!autoFeed.items.length) return;
    setSource('auto');
    if (feedShot && (page || !sameShot(feedShot, program))) take(feedShot, how, page);
  };

  // ── Room ops: every browser applies the room's accepted ops in order, at the sim minute they were stamped ────
  const appliedOps = useRef(0);
  const [pitches, setPitches] = useState<{ id: string; from: string; source: PitchSource; note: string }[]>([]);
  const [unreadPitches, setUnreadPitches] = useState<ReadonlySet<string>>(new Set());
  const knownPitches = useRef(new Set<string>());
  const [pitchNote, setPitchNote] = useState('');
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const notify = useCallback((text: string) => setToast({ id: Date.now(), text }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const applyRoomOp = (record: BroadcastAcceptedOp, isQuiet: boolean) => {
    const op = record.op as BroadcastProgramOp;
    if (op.kind === 'suggest') {
      if (op.action === 'add') setPitches(current => [...current.filter(p => p.id !== op.suggestion.id), { ...op.suggestion, from: linkRef.current?.memberName?.(record.memberId) ?? 'Crew' }].slice(-12));
      else setPitches(current => current.filter(p => p.id !== op.id));
      return;
    }
    const run = (fn: () => void) => { quiet.current = isQuiet; try { fn(); } finally { quiet.current = false; } };
    switch (op.kind) {
      case 'go-live': setLive(true); return;
      case 'take': {
        const { auto, steps, overlayTx, crawl } = opToSteps(op);
        const execute = () => run(() => {
          if (crawl === 'auto') setCrawlAuto(true);
          else if (crawl === 'off') { setCrawlAuto(false); setCrawlLines([]); }
          executeSteps(steps, op.transition ?? '', FIRST_BOARD_PAGE, overlayTx, auto ? { how: op.transition ?? autoTx, quiet: isQuiet } : null);
        });
        // Live takes wait for any transition in progress and take the current graphic off first, as in solo.
        if (isQuiet) { execute(); return; }
        const before = pendingTake.current;
        pendingTake.current = { run: before ? () => { before.run(); execute(); } : execute, coverCall: before?.coverCall || startsWithCall(steps),
          tx: before?.tx ?? overlayTx[0] ?? takeCoverTx(steps, auto, op.transition) };
        return;
      }
      case 'overlay': if (!isQuiet) applyOverlayAction(op.action); return;
      case 'dismiss-feed': skipLocal(op.ids); return;
      case 'playlist':
        setAutoFeed(current => {
          const playingId = current.items[current.index]?.id;
          const index = Math.max(0, op.items.findIndex(item => item.id === playingId));
          const seq = Math.max(current.seq, ...op.items.map(item => Number(/^feed-(\d+)$/.exec(item.id)?.[1] ?? -1) + 1));
          return { items: op.items, index: op.items.length ? Math.min(index, op.items.length - 1) : 0, seq };
        });
        return;
      case 'playlist-jump': setAutoFeed(current => jumpTo(current, op.itemId)); return;
      case 'pins': setShelf(op.items); return;
      case 'watchlist': {
        const want = new Set(op.contestIds);
        for (const id of [...game.starred]) if (!want.has(id)) game.toggleStar(id);
        for (const id of want) if (!game.starred.has(id) && game.byId.has(id)) game.toggleStar(id);
        return;
      }
      case 'hold-rules': {
        const key = Object.entries(HOLD_PRESETS).find(([, preset]) => JSON.stringify(preset.rules) === JSON.stringify(op.rules))?.[0];
        if (key) setHoldKey(key);
        return;
      }
      default: return;
    }
  };
  /** Feed items an op refers to: wait a render for them if this browser's feed hasn't caught up yet. */
  const feedIdsOf = (op: BroadcastProgramOp): string[] => {
    if (op.kind === 'dismiss-feed') return op.ids;
    if (op.kind !== 'take') return [];
    return (op.graphics?.overlays ?? []).flatMap(({ spec }) =>
      spec.kind === 'calls' ? spec.feedIds : spec.kind === 'correction' || spec.kind === 'alert' ? [spec.feedId] : []);
  };
  useEffect(() => {
    const l = linkRef.current;
    if (!l || !l.logReady) return;
    let applied = 0;
    while (appliedOps.current < l.ops.length) {
      const record = l.ops[appliedOps.current];
      const op = record.op as BroadcastProgramOp;
      if (record.t > game.t + 1e-6 && !game.isFinished()) break;
      const known = new Set(feedRef.current.items.map(item => item.id));
      if (feedIdsOf(op).some(id => !known.has(id)) && game.t - record.t < 1) break;
      appliedOps.current++;
      applied++;
      applyRoomOp(record, l.playoutNow() - record.effectiveMs > QUIET_AFTER_MS);
    }
    // A queued TAKE is picked up by its effect on the next render; do not wait for the next clock notification.
    if (applied && pendingTake.current) pumpPendingTake(n => n + 1);
  });
  const addToFeed = (src: AutoFeedSource) => editFeed(a => addFeedItem(a, src, { transition: autoTx }));
  const autoTransitionControls = <div className="bcr-auto-transition">
    <TransitionSelect label="Auto feed default" value={autoTx} onChange={setAutoTx} />
    <button className="btn" type="button" disabled={!autoFeed.items.length} onClick={() =>
      editFeed(current => ({ ...current, items: current.items.map(item => ({ ...item, transition: autoTx })) }))}>Apply to all</button>
  </div>;
  const [tick, setTick] = useState(0);
  const feedCounting = !!playing;
  useEffect(() => {
    if (!feedCounting) return;
    const t = window.setInterval(() => setTick(n => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [feedCounting]);
  const feedLeft = playing ? Math.max(0, playing.seconds - Math.floor((Date.now() - feedSince) / 1000)) : 0;
  void tick;

  // ── Clock ───────────────────────────────────────────────────────────────────────────────────────────────────
  // Poll-closing holds and fast-forward stops are enforced inside the clock step itself (broadcaster-clock.ts):
  // waiting for React to re-render is too late at 60×. Calls still hold through the feed, where a beat late is fine.
  const holdRef = useRef(hold);
  holdRef.current = hold;
  /** Closings the producer has dealt with (countdown run, skipped, missed, or played through) no longer hold. */
  const released = useRef(new Set<number>(init?.released ?? []));
  /** Primary nights whose card has been run or skipped; the clock holds at the next night that is not in here. */
  const releasedNights = useRef(new Set<string>(init?.releasedNights ?? []));
  const heldNight = useRef<string | null>(null);
  /** The finished primary night whose next-primary offer has already stopped the clock, and the one the
   *  director chose to stay on. */
  const offeredNight = useRef<string | null>(null);
  const [stayedNight, setStayedNight] = useState<string | null>(null);
  /** Link mode, director only: nights whose room hold this client has already asked the room to release,
   *  and dead-time skip targets it has already sent, so a frame loop never sends the same op twice. */
  const nightReleaseSent = useRef(new Set<string>());
  const deadSkipSent = useRef(new Set<number>());
  for (const i of feed.items) if (i.kind === 'closing' && i.status !== 'new') released.current.add(i.closeT);
  const roomReleasedKey = link?.releasedClosings?.().join(',') ?? '';
  useEffect(() => {
    const l = linkRef.current;
    if (!l) return;
    const fresh = (l.releasedClosings?.() ?? []).filter(closeT => !released.current.has(closeT));
    if (!fresh.length) return;
    for (const closeT of fresh) released.current.add(closeT);
    setFeed(current => releaseClosings(current, fresh));
  }, [roomReleasedKey, link]);
  type FastForward = 'votes' | 'closing' | 'call';
  const [ff, setFf] = useState<FastForward | null>(null);
  const ffRef = useRef<FastForward | null>(null);
  const ffFrom = useRef<{ speed: number; votes: number; calls: number } | null>(null);
  const [ffAfter, setFfAfter] = useState<number | 'mine'>('mine');
  const ffAfterRef = useRef(ffAfter);
  ffAfterRef.current = ffAfter;
  const stopFf = useCallback(() => {
    // Clear first: setSpeed notifies the game, which re-runs the checks that call this.
    const from = ffFrom.current;
    ffFrom.current = null;
    ffRef.current = null;
    setFf(null);
    if (from) game.setSpeed(speedAfterFastForward(from.speed, ffAfterRef.current));
  }, [game]);
  const stopFfRef = useRef(stopFf);
  stopFfRef.current = stopFf;
  const resume = useRef(false);
  const manualRoomPause = useRef(false);
  /** In a room: how far through the op log the clock has applied desk decisions. */
  const deskCursor = useRef(0);
  /** The race the human desk is working. */
  const [deskPick, setDeskPick] = useState<string | null>(null);
  const [deskChamber, setDeskChamber] = useState<Chamber>(() =>
    (['PRES', 'SEN', 'GOV', 'HOU'] as const).find(kind => game.contests.some(c => c.kind === kind)) ?? 'PRES');
  /** The poll closing the clock is stopped at, until it is run, skipped or played through. */
  const heldClosing = useRef<number | null>(null);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastLinkStep = 0;
    let lastLinkPlaying: boolean | null = null;
    let lastLinkSpeed: number | null = null;
    let reported = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      try {
        const l = linkRef.current;
        if (l) {
          // The playout clock can cross a hold/speed segment without the local game advancing further (it
          // already sits at the stop). Force a render when the visible clock state changes so Paused appears.
          const playing = l.playing;
          const speedIdx = l.speedIdx;
          if (playing !== lastLinkPlaying || speedIdx !== lastLinkSpeed) {
            lastLinkPlaying = playing;
            lastLinkSpeed = speedIdx;
            setClockBeat(n => n + 1);
          }
          // In a room the room keeps time: follow it, in bounded steps so a late join catches up without freezing.
          if (game.playing) game.setPlaying(false);
          const target = l.live ? l.targetT() : game.t;
          // A human desk's decisions apply at exactly the minute the room stamped them, before any later votes, in
          // every browser: the night stays the same everywhere.
          const reach = (t: number) => { for (let i = 0; i < 200 && game.t < t - 1e-9 && !game.isFinished(); i++) { const before = game.t; game.runTo(t); if (game.t <= before) break; } };
          while (deskCursor.current < l.ops.length) {
            const record = l.ops[deskCursor.current];
            if (record.op.kind !== 'desk') { deskCursor.current++; continue; }
            if (record.t > target + 1e-9) break;
            reach(record.t);
            if (game.t < record.t - 1e-9 && !game.isFinished()) break;
            const d = record.op.decision;
            game.applyStationDecision(record.opId, 'retractCallId' in d ? d : 'tooClose' in d ? { contestId: d.contestId, tooClose: true } : { contestId: d.contestId, cand: d.cand });
            deskCursor.current++;
          }
          // Follow a live room clock on the monitor refresh cadence instead of running the whole control room every
          // animation frame; when behind (a skip or a late join) catch up every frame as before.
          if (target - game.t <= LINK_FOLLOW_LAG_MINUTES && now - lastLinkStep < LINK_FOLLOW_MS) {
            raf = requestAnimationFrame(frame);
            return;
          }
          lastLinkStep = now;
          // Cross the same event boundaries for election night as for primaries: quiet days advance in one step,
          // and the recovery slice lets a slow browser keep the room's 60 sim-min/s pace.
          catchUpLinkedPrimary(game, target, now, LINK_CATCH_UP_FRAME_MS, () => performance.now(), 40, () => game.setPlaying(false));
          // A finished primary night stops the room clock once, so the director can be offered the next one.
          const wrapped = primarySeason && l.role === 'director' && l.live && l.logReady && queueRef.current.length === 0 && game.t >= target - 1e-9 && !isLinkCatchingUp(target, game.t) ? finishedPrimaryNight(game) : null;
          if (wrapped && offeredNight.current !== wrapped.date) {
            offeredNight.current = wrapped.date;
            if (l.playing) { manualRoomPause.current = true; l.send({ kind: 'play', playing: false }); }
          }
          // Primary dead time, director only: the room clock holds at each night opening (its published
          // caps), exactly where the solo clock holds. Once this browser has dealt with tonight's card
          // and nothing is queued, the director releases that hold with `play` (the room's way through a
          // held closing) and then sends the skip solo would make locally, capped at the dead-time
          // target. Other roles never advance the room clock. Caught-up browsers only: a late joiner
          // still replaying the log must not move the room.
          if (primarySeason && l.role === 'director' && l.live && l.logReady && !manualRoomPause.current && !game.isFinished() && queueRef.current.length === 0 && game.t >= target - 1e-9 && !isLinkCatchingUp(target, game.t)) {
            const dealt = feedRef.current.items.find((item): item is Extract<FeedItem, { kind: 'night' }> => item.kind === 'night' && item.status !== 'new' && item.status !== 'missed'
              // Only while the room is still at the opening: later, a held room is at a poll closing, which this must not release.
              && Math.abs(item.openT - game.t) <= 1e-6 && !nightReleaseSent.current.has(item.date));
            if (dealt) {
              nightReleaseSent.current.add(dealt.date);
              if (!l.playing) l.send({ kind: 'play', playing: true });
            }
            if (l.playing || dealt) {
              const deadTarget = deadTimeTarget(game, releasedNights.current, released.current);
              if (deadTarget !== null) {
                const key = Math.round(deadTarget * 1e6);
                if (!deadSkipSent.current.has(key)) {
                  deadSkipSent.current.add(key);
                  l.send({ kind: 'skip', until: 'call', afterSpeedIdx: l.speedIdx, capT: deadTarget });
                }
              }
            }
          }
          raf = requestAnimationFrame(frame);
          return;
        }
        // A primary night holds at its opening card and at each closing's countdown moment, whichever comes first.
        const holdAt = stopsForClosingsRef.current ? (primarySeason ? earliestStop(nextNightStop(game, releasedNights.current), nextClosingStop(game, released.current)) : nextClosingStop(game, released.current)) : null;
        const stopAt = primarySeason && ffRef.current === 'closing' ? earliestStop(nextNightStop(game, releasedNights.current), nextClosingStop(game, released.current)) : fastForwardStop(game, ffRef.current, released.current);
        const step = stepClock(game, dt, { holdAt, stopAt });
        // Remember which closing we stopped for; only dealing with that closing resumes the night.
        if (step === 'held') {
          heldClosing.current = closingAt(game, released.current);
          if (primarySeason) heldNight.current = nightAt(game, releasedNights.current)?.date ?? null;
        }
        // A finished primary night stops the clock once, so the next one can be offered instead of jumped to.
        const wrapped = primarySeason && game.playing ? finishedPrimaryNight(game) : null;
        if (wrapped && offeredNight.current !== wrapped.date && queueRef.current.length === 0) {
          offeredNight.current = wrapped.date;
          game.setPlaying(false);
          stopFfRef.current();
        }
        // A primary season's quiet stretches between contest nights pass in an instant, up to the next night's card.
        if (primarySeason && game.playing && !game.isFinished() && queueRef.current.length === 0 && heldNight.current === null) skipDeadTime(game, releasedNights.current, released.current);
        // Every fast-forward ends on its exact stop; a closing hold also ends a fast-forward to the closing.
        if ((step === 'stopped' && ffRef.current) || (step === 'held' && ffRef.current === 'closing')) stopFfRef.current();
      } catch (error) { if (reported++ < 3) console.error('[broadcaster] clock tick failed; the night keeps running', error); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  // A resumed night starts paused; a new one plays once it is on air.
  useEffect(() => { game.setPlaying(!link && !init && !game.isFinished() && game.t >= 0 && live); }, [game]);
  const honored = useRef(new Set<string>(init?.honored ?? []));
  const holding = waiting.filter(i => shouldHold({ items: [i], closedHeadlines: [] }, hold));
  useEffect(() => {
    const fresh = holding.filter(i => i.kind !== 'closing' && !honored.current.has(i.id));
    fresh.forEach(i => honored.current.add(i.id));
    const l = linkRef.current;
    if (l) {
      // The room holds the clock for calls; whoever controls the clock tells it which calls the rules cover.
      if (role === 'director' && l.live) for (const item of fresh) if (/^[a-z\d][a-z\d_.:+-]{0,159}$/i.test(item.id)) l.send({ kind: 'hold-call', id: item.id });
      return;
    }
    if (fresh.length && game.playing) { resume.current = true; game.setPlaying(false); return; }
    // A closing hold ends when that closing is dealt with; a live countdown keeps the night still until it leaves.
    // (Not "when nothing is waiting": the closing's notification can arrive a render after the clock stops.)
    if (heldClosing.current !== null) {
      if (released.current.has(heldClosing.current) && !queue.some(item => item.kind === 'closing' && item.closeT === heldClosing.current) && !game.playing && !game.isFinished()) { heldClosing.current = null; game.setPlaying(true); }
      return;
    }
    if (heldNight.current !== null) {
      if (releasedNights.current.has(heldNight.current) && !queue.some(item => item.kind === 'night') && !game.playing && !game.isFinished()) { heldNight.current = null; game.setPlaying(true); }
      return;
    }
    if (!holding.some(i => i.kind !== 'closing') && resume.current && !game.playing && !game.isFinished()) { resume.current = false; game.setPlaying(true); }
  });
  const togglePlaying = () => {
    const l = linkRef.current;
    if (l) {
      if (!l.live) {
        manualRoomPause.current = false;
        setPendingClock(current => ({ ...current, playing: true }));
        l.send({ kind: 'go-live' });
        return;
      }
      const wantPlaying = !clockPlaying;
      manualRoomPause.current = !wantPlaying;
      setPendingClock(current => ({ ...current, playing: wantPlaying }));
      l.send({ kind: 'play', playing: wantPlaying });
      return;
    }
    resume.current = false;
    // Pressing Play at a held closing plays through it.
    if (!game.playing) {
      releaseHoldForPlay(game, released.current, releasedNights.current);
      heldClosing.current = null;
      heldNight.current = null;
    }
    if (!live) setLive(true);
    game.setPlaying(!game.playing);
  };

  /** A click on Play/Pause shows at once, while the playout clock catches up to it. */
  const [pendingClock, setPendingClock] = useState<{ playing?: boolean }>({});
  const linkPlaying = link ? link.playing : game.playing;
  useEffect(() => {
    setPendingClock(current => current.playing !== undefined && current.playing === linkPlaying ? {} : current);
  }, [linkPlaying]);
  useEffect(() => {
    if (pendingClock.playing === undefined) return;
    const timer = window.setTimeout(() => setPendingClock({}), 2000);
    return () => window.clearTimeout(timer);
  }, [pendingClock]);
  /** What the clock shows and does: in a room, the room's clock at playout time. */
  const clockPlaying = link ? link.live && (pendingClock.playing ?? link.playing) : game.playing;
  const clockSpeed = link ? link.speedIdx : game.speedIdx;
  const runsClock = !link || role === 'director';
  const setSpeed = (speedIdx: number) => {
    const l = linkRef.current;
    if (l) { l.send({ kind: 'speed', speedIdx }); return; }
    game.setSpeed(speedIdx);
  };
  const chooseHold = (key: string) => {
    const l = linkRef.current;
    if (l) { l.send({ kind: 'hold-rules', rules: HOLD_PRESETS[key].rules }); return; }
    setHoldKey(key);
  };

  // Fast-forward until something happens, then back to the speed you had (or the one you chose).
  const votesCounted = () => game.contests.reduce((n, c) => n + c.total, 0);
  const deskCalls = () => feedRef.current.items.filter(i => i.kind === 'call').length;
  const startFf = (until: FastForward) => {
    const l = linkRef.current;
    if (l) {
      manualRoomPause.current = false;
      const after = ffAfterRef.current === 'mine' ? l.speedIdx : ffAfterRef.current;
      const roomT = l.targetT();
      let capT = until === 'call' ? game.nextDeskCallTime() ?? undefined : undefined;
      if (primarySeason) capT = linkSkipCap(game, until, roomT, released.current, capT);
      if (!l.live) l.send({ kind: 'go-live' });
      l.send({ kind: 'skip', until, afterSpeedIdx: after, ...(capT !== undefined ? { capT } : {}) });
      return;
    }
    if (ffFrom.current) game.setSpeed(ffFrom.current.speed);
    ffFrom.current = { speed: game.speedIdx, votes: votesCounted(), calls: deskCalls() };
    ffRef.current = until;
    setFf(until);
    game.setSpeed(FF_SPEED);
    if (!game.playing) togglePlaying();
  };
  useEffect(() => {
    if (!ff || ff === 'closing') return;
    const check = () => {
      const from = ffFrom.current;
      if (!from) return;
      if ((ff === 'votes' ? votesCounted() > from.votes : deskCalls() > from.calls) || game.isFinished()) stopFf();
    };
    check();
    return game.subscribe(check);
  }, [ff, game, stopFf]);

  // ── Between primary nights ─────────────────────────────────────────────────────────────────────────────────
  /** Jump to a later primary night's opening card and carry on. The same clock walk the dead-time skip makes. */
  const goToPrimary = (openT: number) => {
    const l = linkRef.current;
    if (l) {
      manualRoomPause.current = false;
      if (!l.live) l.send({ kind: 'go-live' });
      l.send({ kind: 'skip', until: 'call', afterSpeedIdx: ffAfterRef.current === 'mine' ? l.speedIdx : ffAfterRef.current, capT: openT });
      return;
    }
    stopFf();
    resume.current = false;
    heldClosing.current = null;
    heldNight.current = null;
    if (!live) setLive(true);
    game.fastForward(openT);
    game.setPlaying(true);
  };

  // ── Score, keys ────────────────────────────────────────────────────────────────────────────────────────────
  const [musicOn, setMusicOn] = useState(false);
  const [soundsOn, setSoundsOn] = useState(() => !observerScore.isSfxMuted());
  const [chimeOn, setChimeOn] = useState(() => {
    try { return localStorage.getItem('decision-desk:broadcaster:notification-chime') !== 'false'; }
    catch { return true; }
  });
  const notificationChime = useCallback(() => observerScore.stinger('notification'), []);
  useEffect(() => {
    if (role !== 'director') return;
    const fresh = pitches.filter(pitch => !knownPitches.current.has(pitch.id));
    for (const pitch of pitches) knownPitches.current.add(pitch.id);
    if (!fresh.length) return;
    setUnreadPitches(current => new Set([...current, ...fresh.map(pitch => pitch.id)]));
    if (soundsOn && chimeOn) notificationChime();
  }, [pitches, role, soundsOn, chimeOn, notificationChime]);
  useEffect(() => {
    try { localStorage.setItem('decision-desk:broadcaster:notification-chime', String(chimeOn)); } catch { /* Session only. */ }
  }, [chimeOn]);
  useEffect(() => {
    const previousMusic = observerScore.isMusicMuted();
    const previousSounds = observerScore.isSfxMuted();
    observerScore.setMusicMuted(true);
    const go = () => { void observerScore.start(); };
    go();
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
      observerScore.stop();
      observerScore.setMusicMuted(previousMusic);
      observerScore.setSfxMuted(previousSounds);
    };
  }, []);
  useEffect(() => { if (!head) return; observerScore.duck(true); return () => observerScore.duck(false); }, [head?.id]);
  useEffect(() => {
    if (!presented || leadIn) return;
    if (presented.kind === 'retraction') { observerScore.stinger('retraction'); return; }
    const cue = graphicCue(game.byId, presented);
    // The countdown waits for the transition to clear, and so does its sound.
    if (cue) playCue(cue, presented.kind === 'closing' && stage.phase !== 'idle' ? REVEAL_MS[stage.kind] : 0);
  }, [presented?.id, leadIn]);
  const calledShare = Math.round((onAir.aired().size / Math.max(1, game.contests.length)) * 20) / 20;
  useEffect(() => { observerScore.setIntensity(0.55 + 0.45 * calledShare); }, [calledShare]);
  // ── Recap ──────────────────────────────────────────────────────────────────────────────────────────────────
  // ── Save as you go: every few seconds and when the page goes away, so a refresh can resume the night ────────
  const sessionState = (): BroadcasterSessionState => ({
    view, live, holdKey, feed, nightEvents, readEntries, tracker, deskMarks, cue, program, source, shots, lt, crawlAuto, crawlLines,
    bannersWritten, autoFeed, aired: [...onAir.aired()], released: [...released.current], releasedNights: [...releasedNights.current], tooCloseSeen: [...tooCloseSeen.current], honored: [...honored.current],
  });
  const sessionRef = useRef(sessionState);
  sessionRef.current = sessionState;
  useEffect(() => {
    // Returns whether the session was written. An update waits on this: a failed write blocks the install.
    const save = (reason: 'timer' | 'update' = 'timer'): boolean => {
      if (!sessionDue(game.t, reason) || link) return true;
      const clock = (game.scenario.primary ? primaryClock(game) : clockParts(game.t, game.scenario.env.year)).time;
      const ok = saveSession({ seed: game.scenario.seed, clock, snapshot: game.snapshot(), state: sessionRef.current(), url: controlUrl(), primaries: primarySeason, ...(produced ? { cycleSeed: produced.cycleSeed } : {}) });
      void autosaveCycle(false);
      return ok;
    };
    const timer = window.setInterval(() => { save(); }, SESSION_SAVE_MS);
    const onHide = () => { save(); };
    window.addEventListener('pagehide', onHide);
    const unregister = link ? () => undefined : registerSaver('control-room', () => save('update'));
    return () => { window.clearInterval(timer); window.removeEventListener('pagehide', onHide); unregister(); };
  }, [game, link]);
  const finished = game.isFinished();
  // A night that is over is not something to resume after an update.
  useEffect(() => { if (finished && !link) clearActivity('control-room', browserResumeStore()); }, [finished, link]);
  const nightOver = nightOverState(game);
  const [recapOpen, setRecapOpen] = useState(false);
  const [keymap, setKeymap] = useState(loadKeymap);
  const [keyboardPanel, setKeyboardPanel] = useState<'help' | 'settings' | null>(null);
  // ── Saves (broadcast-saves.ts). A named save of this night is made by Save (or Save as new copy). Every night is also
  // autosaved as it plays: a standalone night in its session slot, a produced cycle as one autosave entry. Rooms are not
  // saved here: the server holds them, so the save controls exist only in a solo control room.
  const controlUrl = () => `${location.pathname}${stripResumedParam(location.search)}`;
  const stageLabel = primarySeason ? 'Primaries' : 'Election night';
  const captureNight = (name: string, auto: boolean, idFor: (rootSeed: string) => string, now: number): SaveRecord => {
    const base = makeRecord(game, name, auto);
    const clockNow = (game.scenario.primary ? primaryClock(game) : clockParts(game.t, game.scenario.env.year)).time;
    const broadcast: BroadcastMeta = base.cycle
      ? { state: sessionRef.current(), primaries: primarySeason, stage: { seed: game.scenario.seed, clock: clockNow, label: stageLabel } }
      : { state: sessionRef.current(), primaries: primarySeason, url: controlUrl() };
    return buildBroadcastRecord({ ...base, id: idFor(base.seed), savedAt: now, name }, broadcast, base.cycle ? game.snapshot() : undefined);
  };
  const lastCycleAuto = useRef(-1);
  const autosaveCycle = async (force: boolean): Promise<void> => {
    if (!produced || link || game.t < 0 || (!force && lastCycleAuto.current === game.t)) return;
    lastCycleAuto.current = game.t;
    try {
      await putSave(captureNight('Autosave', true, () => autoCycleId(produced.cycleSeed), Date.now()));
    } catch (e) {
      console.error(e);
    }
  };
  const savingRef = useRef(false);
  const saveNamed = async (asNew: boolean): Promise<void> => {
    if (link || savingRef.current) return;
    if (game.t < 0) { notify('Nothing to save yet: the night has not started.'); return; }
    savingRef.current = true;
    try {
      const now = Date.now();
      const rootSeed = makeRecord(game, '').seed;
      const id = asNew ? newNamedSaveId(rootSeed, now) : namedSaveId(rootSeed);
      const existing = asNew ? null : await getSave(id);
      const clockNow = (game.scenario.primary ? primaryClock(game) : clockParts(game.t, game.scenario.env.year)).time;
      await putSave(captureNight(existing?.name || defaultBroadcastName({ stage: stageLabel, clock: clockNow, cycle: !!produced }), false, () => id, now));
      notify(asNew ? `Saved a new copy at ${savedAtText(now)}.` : `Saved at ${savedAtText(now)}. Resume it from Saves.`);
    } catch (e) {
      console.error(e);
      notify('Couldn’t save. Your browser’s storage may be full or blocked. The night is still on screen.');
    } finally {
      savingRef.current = false;
    }
  };
  const saveRef = useRef(saveNamed);
  saveRef.current = saveNamed;
  const [savesOpen, setSavesOpen] = useState(false);
  // Resuming from the control room's Saves: a standalone night reopens here; a produced cycle is loaded by the start
  // screen, which the control room asks to do.
  const openFromControlRoom = (rec: SaveRecord) => {
    if (rec.cycle) { setPendingResume(rec.id); location.assign(location.pathname); return; }
    void resumeBroadcastRecord(rec, () => false).then((problem) => { if (problem) notify(problem); });
  };
  // Leave keeps the night: a produced cycle is saved as its autosave first, since the cycle leaves memory with it.
  const leaveNight = async (): Promise<void> => {
    await autosaveCycle(true);
    leaveControlRoom(game.scenario.seed, browserResumeStore());
    onNew();
  };
  useEffect(() => {
    if (link || keyboardPanel === 'settings') return undefined;
    // Ctrl+S saves the night here and never opens the browser's save dialog.
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.code !== 'KeyS') return;
      event.preventDefault();
      if (!event.repeat) void saveRef.current(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [link, keyboardPanel]);
  const [previewOverlayId, setPreviewOverlayId] = useState<string | null>(null);
  const [previewReplay, setPreviewReplay] = useState(0);
  const previewOverlay = cue.overlays.find(item => item.id === previewOverlayId) ?? cue.overlays[0];
  const changeKeymap = (next: typeof keymap) => {
    setKeymap(next);
    saveKeymap(next);
  };
  const recapShown = useRef(false);
  useEffect(() => {
    if (role === 'viewer') return;
    // A primary season advances through its own On to the conventions button; election night ends on the recap
    // once the count is complete, even when desk calls are still sitting un-aired in the feed.
    const recapReady = finished && (!primarySeason || waiting.length === 0);
    if (shouldOpenRecap({ finished: recapReady, busy, alreadyShown: recapShown.current })) {
      recapShown.current = true;
      setRecapOpen(true);
    }
  }, [finished, busy, role, primarySeason, waiting.length]);

  // ── Pieces ─────────────────────────────────────────────────────────────────────────────────────────────────
  const clockT = link ? link.targetT() : game.t;
  const catchingUp = !!link && !nightOver && isLinkCatchingUp(clockT, game.t);
  const clock = primarySeason ? primaryClock(game, clockT) : clockParts(nightOver ? game.t : clockT, year);
  const style = { '--station': station.color, '--station-accent': station.accent ?? station.color, '--station-ink': readableInk(station.color) } as React.CSSProperties;
  const shotLabel = (shot: Shot | null | undefined) => {
    if (!shot) return '';
    if (shot.kind === 'primary') return `Delegate count${shot.party ? ` · ${shot.party === 'D' ? 'Democratic' : 'Republican'}` : ''}`;
    if (shot.kind === 'chamber') return CHAMBER_LABEL[shot.view];
    if (shot.kind === 'house-state') return `${game.contests.find(contest => contest.kind === 'HOU' && contest.state === shot.state)?.stateName ?? shot.state} House districts`;
    if (shot.kind === 'board') return boardLabel(shot.board, shot.office) + (shot.state ? ` · ${shot.state}` : '');
    const c = game.byId.get(shot.contestId);
    return c ? broadcasterRaceTag(c) : 'Race';
  };
  const sourceLabel = (src: AutoFeedSource) => src.kind === 'slot' ? slotLabel(src.slot) : shotLabel(src.shot) + (isRandomSource(src) ? ' · random' : '');
  const graphicLabel = presented ? presented.kind === 'event' ? presented.event.headline : presented.kind === 'alert' ? 'RACE ALERT' : presented.kind === 'closingCue' ? `POLLS CLOSING · ${presented.mode.toUpperCase()}` : presented.kind === 'closing' ? 'POLLS CLOSING' : presented.kind === 'president' ? '270 PROJECTION' : presented.kind === 'batch' ? `${presented.contestIds.length} PROJECTIONS` : presented.kind === 'retraction' ? 'CORRECTION' : 'PROJECTION' : null;
  const raceName = (contestId: string) => { const c = game.byId.get(contestId); return c ? broadcasterRaceTag(c) : contestId; };
  const [previewBase, setPreviewBase] = useState<{
    game: Game; shot: Shot; boardPage: number; deskWatch: string[]; deskMarks: DeskMarks; airedTimes: ReadonlyMap<string, number>;
    lt: LowerThird; banners: ChyronBanner[]; crawlAuto: boolean; crawlLines: Line[]; headline: Line | null; at: number;
  } | null>(null);
  const headlineOnAir = headlines.at(-1) ?? null;
  const freezePreview = () => setPreviewBase({
    game: snapshotOnAir(air), shot: program, boardPage: programPages.index, deskWatch, deskMarks, airedTimes,
    lt, banners, crawlAuto, crawlLines, headline: headlineOnAir, at: Date.now(),
  });
  const putCue = (picked: Parameters<typeof cueAction>[1]) => {
    // A state roundup with no state picked goes on the cue as one random state, so the room sees the same state.
    const action = picked.kind === 'shot' ? { ...picked, shot: resolveRoundupShot(air, picked.shot) } : picked;
    if (action.kind === 'shot') {
      setAutoReady(false);
      freezePreview();
      previewPages.reset();
    } else if (!autoReady && isEmptyCue(cueRef.current)) freezePreview();
    setCue(current => cueAction(current, action));
  };

  const notificationEntries = useMemo<InboxEntry[]>(() => [
    ...feed.items.map(item => ({ id: item.id, t: item.t, channel: (item.kind === 'closing' ? 'polls' : item.kind === 'rival' || item.kind === 'tooClose' ? 'rivals' : 'desk') as InboxEntry['channel'], read: !!readEntries[item.id], done: item.status !== 'new', feed: item })),
    ...nightEvents.map(event => ({ id: event.id, t: event.t, channel: eventChannel(event.kind), read: !!readEntries[event.id], done: false, event })),
  ], [feed.items, nightEvents, readEntries]);
  const visibleNotifications = notificationEntries.filter(({ feed, event }) => {
    if (feed && (feed.kind === 'rival' || feed.kind === 'tooClose') && !showRivals) return false;
    const id = feed && 'contestId' in feed ? feed.contestId : event?.contestId;
    return !id || game.byId.get(id)?.kind !== 'HOU' || houseVolume === 'all' ||
      (houseVolume === 'watched' && (game.starred.has(id) || deskWatchSet.has(id)));
  });
  const heldCloseT = stopsForClosings && !game.playing ? closingAt(game, released.current) : null;
  const readNotifications = (ids: string[], read: boolean) => setReadEntries(current => Object.fromEntries([...Object.entries(current), ...ids.map(id => [id, read] as const)]));
  const inboxProps = { heldCloseT, game, year, entries: visibleNotifications, onRead: readNotifications, onCue: putCue, onSkip: skip };
  const waitingCalls = new Map(notificationEntries.flatMap(entry =>
    entry.feed?.kind === 'call' && !entry.done ? [[entry.feed.contestId, entry] as const] : []));
  const statusFor: RaceStatusFor = contest => {
    const status = deskStatus(game, contest, onAir.isAired);
    const entry = status.key === 'deskCalled' ? waitingCalls.get(contest.id) : undefined;
    if (!entry) return status;
    return { ...status, action: { label: 'Ready', run: () => {
      const action = inboxActions(entry, inboxProps).find(option => option.primary);
      if (action) {
        action.run();
        readNotifications([entry.id], true);
      }
    } } };
  };
  const inbox = (headerControls: ReactNode) => <BroadcasterInbox {...inboxProps} station={station.name} headerControls={headerControls}
    cuedIds={new Set(cue.overlays.flatMap(item => item.overlay.kind === 'calls' ? item.overlay.feedIds : item.overlay.kind === 'correction' || item.overlay.kind === 'alert' ? [item.overlay.feedId] : item.overlay.kind === 'event' ? [item.overlay.eventId] : []))}
    onCutRace={id => cut({ kind: 'race', contestId: id }, cutTx)}
    onPin={canPin ? contestId => { if (game.byId.has(contestId)) editShelf(current => addShelfItem(current, { label: raceName(contestId), entry: { kind: 'shot', shot: { kind: 'race', contestId } } })); } : undefined} />;
  const readyItems = cueLabels(cue, shotLabel);
  if (autoReady) readyItems.unshift({ key: 'auto', label: 'Auto feed' });
  const mirror = !readyItems.length;
  const frozen = mirror ? null : previewBase;
  const previewGame = frozen?.game ?? air;
  const readiedShot = autoReady ? feedShot : cue.shot;
  const previewShot = readiedShot ?? frozen?.shot ?? program;
  const previewBoard = mirror ? programBoard : dataForShot(previewShot, frozen);
  const previewPageCount = readiedShot && previewBoard ? boardPageCount(previewBoard) : readiedShot?.kind === 'house-state' ? delegationPages(previewGame, readiedShot.state) : 1;
  const previewPages = useBoardPageClock(previewPageCount, { running: false, identity: JSON.stringify(readiedShot) });
  const previewPage = readiedShot ? previewPages.index : frozen?.boardPage ?? programPages.index;
  const readyAuto = () => {
    freezePreview();
    previewPages.reset();
    setCue(removeShot);
    setAutoReady(true);
  };
  const clearReady = () => {
    setCue(clearCue);
    setPreviewBase(null);
    setPreviewOverlayId(null);
    setAutoReady(false);
    setTakeTx('');
  };
  const removeReady = (key: string) => {
    if (key === 'auto') setAutoReady(false);
    else if (key === 'shot') setCue(removeShot);
    else if (key === 'lowerThird') setCue(removeLowerThird);
    else if (key === 'banner') setCue(removeBanner);
    else if (key === 'crawl') setCue(removeCrawl);
    else setCue(current => removeOverlay(current, key));
  };
  const pitchLabel = (source: PitchSource): string => {
    if (source.kind === 'shot') return shotLabel(source.shot);
    if (source.kind === 'overlay') return source.label;
    if (source.kind === 'lowerThird') return source.spec.kind === 'race' ? `Lower third · ${raceName(source.spec.contestId)}` : source.spec.kind === 'balance' ? `Lower third · ${LABEL_OF[source.spec.chamber]}` : `Lower third · ${source.spec.kind}`;
    if (source.kind === 'banner') return `Banner · ${source.spec.text}`;
    if (source.kind === 'crawl') return `Crawl · ${source.lines.length} line${source.lines.length === 1 ? '' : 's'}`;
    if (source.kind === 'auto') return 'Auto feed';
    const item = feed.items.find(entry => entry.id === source.feedId);
    return item && 'contestId' in item ? raceName(item.contestId) : 'Story';
  };
  const clearPitchUnread = (id: string) => setUnreadPitches(current => {
    if (!current.has(id)) return current;
    const next = new Set(current);
    next.delete(id);
    return next;
  });
  const dismissPitch = (id: string) => {
    clearPitchUnread(id);
    linkRef.current?.send({ kind: 'suggest', action: 'dismiss', id });
  };
  const acceptPitch = (pitch: (typeof pitches)[number]) => {
    const source = pitch.source;
    if (source.kind === 'auto') readyAuto();
    else if (source.kind === 'shot') putCue({ kind: 'shot', shot: source.shot });
    else if (source.kind === 'overlay') putCue({ kind: 'overlay', overlay: source.spec, label: source.label });
    else if (source.kind === 'lowerThird') putCue({ kind: 'lowerThird', spec: source.spec });
    else if (source.kind === 'banner') putCue({ kind: 'banner', spec: source.spec });
    else if (source.kind === 'crawl') putCue({ kind: 'crawl', lines: source.lines });
    else {
      const item = feed.items.find(entry => entry.id === source.feedId);
      if (item?.kind === 'call') putCue({ kind: 'overlay', overlay: { kind: 'calls', feedIds: [item.id], method: 'graphic' }, label: raceName(item.contestId) });
      else if (item && 'contestId' in item) putCue({ kind: 'shot', shot: { kind: 'race', contestId: item.contestId } });
    }
    dismissPitch(pitch.id);
  };
  const crewPitches = link && role !== 'director';
  const unreadPitchCount = pitches.filter(pitch => unreadPitches.has(pitch.id)).length;
  const takeBar = <>
    {link && role === 'director' && <PitchTray pitches={pitches} unread={unreadPitches} label={pitchLabel} onAccept={acceptPitch} onDismiss={dismissPitch} />}
    <div className="bcr-ready" aria-label="Ready list">
      <b>Ready</b>
      {readyItems.length ? readyItems.map(({ key, label }) => <span key={key} className={previewOverlay?.id === key ? 'is-previewed' : undefined}>
        {cue.overlays.some(item => item.id === key) ? <button type="button" aria-pressed={previewOverlay?.id === key} onClick={() => setPreviewOverlayId(key)}>{label}</button> : label}
        <button type="button" aria-label={`Remove ${label} from Up next`} onClick={() => removeReady(key)}>×</button></span>) : <span className="bcr-ready-empty">Nothing ready</span>}
    </div>
    <div className="bcr-take">
      <button type="button" className="btn ghost" disabled={!readyItems.length} onClick={clearReady}>Clear</button>
      {crewPitches && <input className="bcr-pitch-note" aria-label="Note for the director" placeholder="Note for the director" maxLength={160} value={pitchNote} onChange={e => setPitchNote(e.target.value)} />}
      <button type="button" className="btn primary" disabled={!readyItems.length} title={crewPitches ? (role === 'graphics' ? 'Your lower third and crawl go live; everything else is pitched to the director' : 'Your banners go live; everything else is pitched to the director') : formatCombo(keymap.take)} onClick={() => takeCue('all')}>{crewPitches ? 'TAKE / PITCH' : 'TAKE'} {keymap.take === 'Enter' ? '⏎' : formatCombo(keymap.take)}</button>
      {!crewPitches && <button type="button" className="btn" disabled={!hasGraphics(cue)} title={formatCombo(keymap.takeGraphics)} onClick={() => takeCue('gfx')}>TAKE GFX</button>}
      <Popover label="Take options" trigger="⋯" placement="above">
        {() =>
          <TransitionSelect label="Transition for this take" value={takeTx} onChange={setTakeTx} defaultLabel="Use default" />
        }
      </Popover>
    </div>
  </>;

  const chooseRace = (id: string) => link && role !== 'director' ? putCue({ kind: 'shot', shot: { kind: 'race', contestId: id } }) : cut({ kind: 'race', contestId: id }, cutTx);

  const cuedCloseTs = cue.overlays.flatMap(item => item.overlay.kind === 'closing' ? [item.overlay.closeT] : []);
  const quickPins = shelf.filter(item => item.entry.kind !== 'slot' && (item.entry.kind !== 'shot' || item.entry.shot.kind !== 'board' || boardOffered(item.entry.shot.board, game))).slice(0, 9);
  const pinIsReady = ({ entry }: ShelfItem) => {
    if (entry.kind === 'shot') return !autoReady && !!cue.shot && sameEntry(entry, { kind: 'shot', shot: cue.shot });
    if (entry.kind === 'lowerThird') return !!cue.lowerThird && sameEntry(entry, { kind: 'lowerThird', spec: cue.lowerThird });
    if (entry.kind === 'banner') return !!cue.banner && sameEntry(entry, { kind: 'banner', spec: cue.banner });
    if (entry.kind === 'autofeed') return autoReady;
    return entry.kind === 'pollClosing' && cuedCloseTs.includes(entry.closeT);
  };
  const unread = visibleNotifications.filter(item => !item.read).length;
  const happeningsId = useId();
  const happenings = `What's happening · ${unread} new`;
  const happeningsTrigger = <>What's happening <span className={`bcr-unread-badge${unread ? ' is-unread' : ''}`}>{unread} new</span></>;
  const hasInboxPanel = view === 'director' || view === 'graphics';
  const baseTitle = useRef('');
  useEffect(() => {
    baseTitle.current = document.title;
    return () => { document.title = baseTitle.current; };
  }, []);
  useEffect(() => {
    const updateTitle = () => { document.title = document.hidden && unread ? `(${unread}) ${baseTitle.current}` : baseTitle.current; };
    updateTitle();
    document.addEventListener('visibilitychange', updateTitle);
    return () => document.removeEventListener('visibilitychange', updateTitle);
  }, [unread]);

  const inboxButton = useRef<HTMLButtonElement>(null);
  const readyPin = (item: ShelfItem) => activateGraphic({ mode: 'cue', onCue: putCue, game, heldCloseT, onReadyAuto: () => { if (autoFeed.items.length) readyAuto(); } }, item.entry);
  /** Hold, resume, skip to the next graphic or take graphics off. In a room every browser does it together. */
  const applyOverlayAction = (action: 'hold' | 'resume' | 'next' | 'off') => {
    if (action === 'hold') setOverlayHeld(true);
    else if (action === 'resume') setOverlayHeld(false);
    else { setOverlayHeld(false); if (presented) leave(); }
  };
  const overlayAction = (action: 'hold' | 'resume' | 'next' | 'off') => {
    const l = linkRef.current;
    if (!l) { applyOverlayAction(action); return; }
    const id = presented?.id ?? null;
    l.send({ kind: 'overlay', action, activeId: id && /^[a-z\d][a-z\d_.:+-]{0,159}$/i.test(id) ? id : null });
  };
  const takeOff = () => { if (presented) overlayAction('off'); };
  const previewHasPages = previewPageCount > 1 && (view === 'director' || view === 'graphics');
  const canPage = programPageCount > 1 || previewHasPages;
  const pageShortcutTarget = () =>
    previewHasPages && (programPageCount < 2 || document.activeElement?.closest('[data-board-monitor="preview"]')) ? previewPages : programPages;
  const heldItem = waiting.find((item): item is ClosingItem => item.kind === 'closing' && item.closeT === heldCloseT);
  /** Closings whose countdown has started by itself, so a re-render cannot start it twice. */
  const autoCounted = useRef(new Set<number>());
  const startCountdown = () => {
    if (!heldItem) return;
    const l = linkRef.current;
    if (l) l.send({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'closing', closeT: heldItem.closeT, mode: 'live', feedId: heldItem.id }, transition: 'wipe' }] } });
    else runCountdown(heldItem);
  };
  useEffect(() => {
    if (!autoCountdown || !live || !heldItem || autoCounted.current.has(heldItem.closeT)) return;
    if (linkRef.current && role !== 'director') return;
    autoCounted.current.add(heldItem.closeT);
    startCountdown();
  });
  const shortcuts: Partial<Record<ShortcutAction, () => void>> = {
    playPause: runsClock ? () => { if (!finished) togglePlaying(); } : undefined,
    take: () => takeCue('all'),
    takeGraphics: () => takeCue('gfx'),
    takeOff,
    holdGraphic: () => {
      if (presented) overlayAction(overlayHeld ? 'resume' : 'hold');
      else if (canPage) pageShortcutTarget().toggleHold();
    },
    previousBoardPage: canPage ? () => pageShortcutTarget().step(-1) : undefined,
    nextBoardPage: canPage ? () => pageShortcutTarget().step(1) : undefined,
    escape: () => {
      if (keyboardPanel) { setKeyboardPanel(null); return; }
      if (recapOpen) { setRecapOpen(false); return; }
      const menu = document.querySelector<HTMLButtonElement>('.bix-menu-wrap button[aria-expanded="true"]');
      if (menu) { menu.click(); return; }
      const popover = [...document.querySelectorAll<HTMLElement>('.bcr-popover:popover-open')].at(-1);
      if (popover) { popover.hidePopover(); return; }
      if (ffRef.current) { stopFf(); return; }
      if (document.fullscreenElement) void document.exitFullscreen();
      else clearReady();
    },
    autoFeed: () => { const l = linkRef.current; if (l) { if (autoFeed.items.length) l.send({ kind: 'take', picture: { kind: 'auto' }, transition: autoTx }); } else goAuto(autoTx); },
    inbox: () => {
      if (hasInboxPanel) document.getElementById(happeningsId)?.focus();
      else if (!document.getElementById(happeningsId)?.closest(':popover-open')) inboxButton.current?.click();
    },
    readyNewest: () => {
      for (const entry of [...visibleNotifications].sort((a, b) => b.t - a.t)) {
        if (entry.read) continue;
        const actions = inboxActions(entry, inboxProps);
        const action = actions.find(a => a.primary) ?? actions[0];
        if (action && !action.disabled) { action.run(); readNotifications([entry.id], true); break; }
      }
    },
    runCountdown: startCountdown,
    skipClosing: () => { if (heldItem) skip([heldItem.id]); },
    ffVotes: () => { if (!finished) startFf('votes'); },
    ffClosing: () => { if (!finished) startFf('closing'); },
    slower: runsClock ? () => setSpeed(Math.max(-SLOW_SPEEDS.length, clockSpeed - 1)) : undefined,
    faster: runsClock ? () => setSpeed(Math.min(SPEEDS.length - 1, clockSpeed + 1)) : undefined,
    cheatSheet: () => setKeyboardPanel('help'),
  };
  viewChoices.forEach(v => { shortcuts[v.shortcut] = () => setView(v.id); });
  quickPins.forEach((item, index) => { shortcuts[`pinned${index + 1}` as ShortcutAction] = () => readyPin(item); });
  useShortcuts(keyboardPanel || recapOpen ? { escape: shortcuts.escape } : shortcuts, { keymap, enabled: keyboardPanel !== 'settings' });

  const primaryParties = game.scenario.cycleSeason?.parties ?? [];
  const previewBanners = cue.banner ? [bannerFor('preview-cue', cue.banner.tag, cue.banner.text, cue.banner.tone)] : frozen?.banners ?? banners;
  const previewLines = cue.crawl?.map((text, i) => ({ id: `preview-crawl:${i}`, text })) ?? frozen?.crawlLines ?? crawlLines;
  const previewCrawlAuto = cue.crawl === null && (frozen?.crawlAuto ?? crawlAuto);
  const programRef = useRef<HTMLElement>(null);
  const outputPhaseKey = presented ? `${presented.id}:${leadIn ? 'lead' : 'graphic'}` : '';
  const outputStageKey = `${stage.phase}:${stage.kind}`;
  if (outputPhaseKey !== outputClockRef.current.phaseKey) outputClockRef.current = { ...outputClockRef.current, phaseKey: outputPhaseKey, phaseAt: Date.now() };
  if (outputStageKey !== outputClockRef.current.stageKey) outputClockRef.current = { ...outputClockRef.current, stageKey: outputStageKey, stageAt: Date.now() };
  outputPublishRef.current = (forceScenario = false) => {
    const channel = outputChannelRef.current;
    if (!channel) return;
    let cached = outputSnapshotRef.current;
    if (!cached || cached.version !== game.version || cached.scenario !== game.scenario) {
      cached = { version: game.version, scenario: game.scenario, snapshot: game.snapshot() };
      outputSnapshotRef.current = cached;
    }
    const source = {
      sourceId: outputSourceRef.current, game, aired: [...onAir.aired()], station, primarySeason, primaryParties,
      nightOver, program, programBoard, page: programPages.index, stage: { phase: stage.phase, kind: stage.kind },
      animationStartedAt: outputPhaseKey ? outputClockRef.current.phaseAt : null,
      stageStartedAt: stage.phase === 'idle' ? null : outputClockRef.current.stageAt,
      presented, leadIn, overlayHeld, lt, banners, crawlAuto, crawlLines, headline: headlineOnAir,
    };
    const plain = buildBroadcastOutputFrame(source, false, cached.snapshot);
    // Compare the picture without serializing the (possibly large) snapshot every render; the snapshot
    // is included whenever the game version changes, and structured cloning keeps the message off JSON.
    const { snapshot: _snapshot, ...picture } = plain;
    const key = JSON.stringify(picture);
    const sent = outputLastRef.current;
    if (!forceScenario && sent && sent.key === key && sent.scenario === game.scenario && sent.snapshotVersion === cached.version) return;
    const includeScenario = forceScenario || !sent || sent.scenario !== game.scenario;
    const frame = includeScenario ? buildBroadcastOutputFrame(source, true, cached.snapshot) : plain;
    outputLastRef.current = { key, scenario: game.scenario, snapshotVersion: cached.version };
    outputSeqRef.current += 1;
    channel.postMessage({ type: 'frame', sourceId: outputSourceRef.current, seq: outputSeqRef.current, frame });
  };
  useEffect(() => { outputPublishRef.current(false); });
  const desktopShell = hasTauriShell();
  const outputButton = desktopShell
    ? <button type="button" className="btn" title="Open a clean on-air picture window for OBS capture" onClick={() => { void openBroadcastOutput().catch(error => console.error('Could not open the output window', error)); }}>Output window</button>
    : null;
  const musicButton = <button type="button" className="btn" title="Play your own music files as a looping playlist" onClick={() => localMusic.open()}>♫ Local music</button>;
  const toggleProgramFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void programRef.current?.requestFullscreen?.(); };
  const programMonitor = (hidden: boolean) => <section ref={programRef} className="bcr-area bcr-program" hidden={hidden} aria-label="On air monitor">
    <div className="bcr-monitor-label">
      <b className="bcr-tally">● On air</b><span>{nightOver ? 'Election night · Count complete' : <>{source === 'auto' ? 'Auto feed · ' : ''}{shotLabel(program)}</>}</span>
      <button type="button" className="bcr-fullscreen" onClick={toggleProgramFull} aria-label="Full-screen on air" title="Full screen (Esc returns)">⛶</button>
    </div>
    <Fit className="bcr-program-fit">
      <ProgramPicture
        game={game} air={air} station={station} year={year} primarySeason={primarySeason} primaryParties={primaryParties}
        nightOver={nightOver} program={program} programBoard={programBoard} page={programPages.index}
        stage={{ phase: stage.phase, kind: stage.kind }} presented={presented} leadIn={leadIn} overlayHeld={overlayHeld}
        lt={lt} banners={banners} crawlAuto={crawlAuto} crawlLines={crawlLines} headline={headlineOnAir}
        onLeadInDone={finishLeadIn} onClosingDone={closingDone} onGraphicDone={leave}
      />
    </Fit>
    {!nightOver && programPageCount > 1 && <BoardPageControls label="On air" clock={programPages} holdLabel={programPages.held ? 'Resume pages' : 'Hold page'} />}
    {!nightOver && presented && <div className="bcr-onair-gfx" aria-label="On air graphics"><b>ON AIR GFX</b><span>{graphicLabel}{queue.length > 1 ? ` · ${queue.length - 1} queued` : ''}</span>{role === 'director' && <><button type="button" onClick={() => overlayAction(overlayHeld ? 'resume' : 'hold')}>{overlayHeld ? 'Resume timer' : 'Hold'}</button><button type="button" onClick={() => overlayAction('next')}>Next</button><button type="button" onClick={() => overlayAction('off')}>Take off</button></>}</div>}
  </section>;

  const monitor = (shot: Shot | null, kind: 'preview' | 'auto', label: string) => <section className={`bcr-area bcr-monitor is-${kind}${kind === 'preview' && mirror ? ' is-mirroring' : ''}`} style={{ gridArea: kind }} aria-label={label} data-board-monitor={kind}>
    <div className={`bcr-monitor-label is-${kind}`}>
      <b className="bcr-tally">{label}</b>
      <span>{kind === 'preview' && mirror ? (nightOver ? 'Election night · Count complete' : 'Same as On air') : kind === 'preview' && autoReady ? 'Auto feed' : shot ? shotLabel(shot) : 'Loop is empty'}</span>
      {kind === 'preview' && !nightOver && previewOverlay && <button className="btn bcr-replay" type="button" onClick={() => setPreviewReplay(value => value + 1)}>▶ Replay</button>}
      {kind === 'auto' && playing && <small>{feedLeft}s left</small>}
    </div>
    <Fit className="bcr-program-fit">
      {kind === 'preview' && mirror && nightOver
        ? <div className="observer-app bcr-frame" style={style}><BroadcasterFinale game={game} station={station} result={nightOver} /></div>
        : shot && <ShotContext game={kind === 'preview' ? previewGame : air} shot={shot}>
          <div className="observer-app bcr-frame" style={style}>
            <main className={`main broadcast-main observer-main${kind === 'preview' && mirror ? ` bcr-stage tx-${stage.kind} is-${stage.phase}` : ''}`}>
              {kind === 'preview' && mirror ? <>
                <div className="bcr-layer" inert>
                  <ShotPicture board={programBoard} picture={air} page={programPages.index} shot={program} primarySeason={primarySeason} station={station} year={year} primaryParties={primaryParties} />
                  <OnAirGraphicView presented={presented} game={game} air={air} station={station} primarySeason={primarySeason} leadIn={leadIn} overlayHeld={overlayHeld} closingDelayMs={stage.phase === 'idle' ? 0 : REVEAL_MS[stage.kind]} duplicate />
                </div>
                <TransitionOverlays phase={stage.phase} kind={stage.kind} station={station.name} />
              </> : kind === 'preview' ? <ShotPicture board={previewBoard} picture={previewGame} page={previewPage} shot={previewShot} primarySeason={primarySeason} station={station} year={year} primaryParties={primaryParties} />
                : <TransitionedPicture shot={shot} how={playing?.transition ?? autoTx} station={station.name}>{shown => <ShotPicture board={dataForShot(shown)} page={programPages.index} picture={air} shot={shown} primarySeason={primarySeason} station={station} year={year} primaryParties={primaryParties} />}</TransitionedPicture>}
              {kind === 'preview' && !nightOver && previewOverlay && <BroadcasterOverlayPreview key={`${previewOverlay.id}:${previewReplay}:${JSON.stringify(previewOverlay.overlay)}`}
                game={game} air={previewGame} overlay={previewOverlay.overlay} feed={feed.items} events={nightEvents} station={station} />}
            </main>
            {kind === 'preview' && <>
              {(!mirror || !presented) && <ObserverChyron banners={previewBanners} stillAt={cue.banner ? 0 : frozen?.at} />}
              <Fragment key={frozen ? `frozen:${previewGame.version}` : 'mirror'}>
                <BroadcastRail game={previewGame} lt={cue.lowerThird ?? frozen?.lt ?? lt} shot={previewShot} primarySeason={primarySeason} station={station.name} headline={frozen ? frozen.headline : headlineOnAir} crawlAuto={previewCrawlAuto} crawlLines={previewLines} still={!mirror} />
              </Fragment>
            </>}
          </div>
        </ShotContext>}
    </Fit>
    {kind === 'preview' && !nightOver && previewHasPages && <BoardPageControls label="Up next" clock={previewPages} holdLabel="Hold on TAKE" />}
    {kind === 'preview' && takeBar}
  </section>;

  const fullFeed = (close?: () => void) => <section className="bcr-area bcr-feed" id={happeningsId} tabIndex={-1} style={{ gridArea: 'feed' }} aria-label="What's happening">
    {inbox(<>
      <label className="bcr-inline">House events<select value={houseVolume} onChange={e => setHouseVolume(e.target.value as typeof houseVolume)}><option value="watched">Watched only</option><option value="all">All</option><option value="off">Off</option></select></label>
      <label className="bcr-inline"><input type="checkbox" checked={showRivals} onChange={e => toggleRivals(e.target.checked)} />Rival networks</label>
      {close && <button type="button" aria-label="Close what's happening" onClick={close}>×</button>}
    </>)}
  </section>;

  const strip = <section className="bcr-strip" aria-label="Pinned graphics and updates">
    <b>★ Pinned</b>
    <div className="bcr-pins">
      {quickPins.map((item, index) => <button className="bcr-shot" type="button" key={item.id} aria-pressed={pinIsReady(item)} title={`Ready ${item.label}`} onClick={() => readyPin(item)}>{item.label} <KeyBadge combo={keymap[`pinned${index + 1}` as ShortcutAction]} /></button>)}
    </div>
    {hasInboxPanel
      ? <button className="btn" type="button" aria-label={happenings} aria-controls={happeningsId} onClick={() => document.getElementById(happeningsId)?.focus()}>{happeningsTrigger}</button>
      : <Popover key={view} label={happenings} trigger={happeningsTrigger} placement="drawer" buttonRef={inboxButton} lazy>
        {fullFeed}
      </Popover>}
  </section>;

  const crawl = <details className="bcr-crawl">
    <summary>Crawl</summary>
    <label><input type="checkbox" checked={crawlAuto} onChange={e => { if (!e.target.checked) putCue({ kind: 'crawl', lines: crawlItems(air, station.name).map(item => item.text) }); setCrawlAuto(e.target.checked); }} /> Run automatically</label>
    {!crawlAuto && <>
      <form className="bcr-compose" onSubmit={e => {
        e.preventDefault();
        if (!crawlDraft.trim()) return;
        putCue({ kind: 'crawl', lines: [...(cue.crawl ?? crawlLines.map(line => line.text)), crawlDraft.trim().toUpperCase()] });
        setCrawlDraft('');
      }}>
        <input aria-label="Crawl line" placeholder="Add a crawl line" maxLength={120} value={crawlDraft} onChange={e => setCrawlDraft(e.target.value)} />
        <button type="submit" className="btn" disabled={!crawlDraft.trim()}>Ready crawl</button>
      </form>
      <button type="button" className="btn" onClick={() => putCue({ kind: 'crawl', lines: crawlItems(air, station.name).map(item => item.text) })}>Ready latest results</button>
      <ul className="bcr-lines">{(cue.crawl ?? crawlLines.map(line => line.text)).map((text, index) => <li key={`${text}-${index}`}><span>{text}</span><button type="button" aria-label="Remove line" onClick={() => putCue({ kind: 'crawl', lines: (cue.crawl ?? crawlLines.map(line => line.text)).filter((_, i) => i !== index) })}>×</button></li>)}</ul>
    </>}
  </details>;

  // ── Job views ──────────────────────────────────────────────────────────────────────────────────────────────
  const library = {
    game: air, shelf, marks: deskMarks, markReason, deskWatch: deskWatchSet, onHideDeskRace: hideDeskRace,
    statusFor, canPin,
    onTogglePin: (item: Omit<ShelfItem, 'id'>) => editShelf(current => toggleShelfItem(current, item)),
  };

  const graphicsLibrary = (initialFilter: 'Full screen' | 'Lower thirds' | 'Banners') => <div className="bcr-area bcr-library">
    <BroadcasterGraphicsLibrary key={initialFilter} {...library} mode="cue" initialFilter={initialFilter} onCue={putCue}
      cued={cue} program={program} heldCloseT={heldCloseT} cuedCloseTs={cuedCloseTs} crawl={view === 'graphics' ? crawl : undefined}
      onReadyBanner={spec => { producerBanner.current = JSON.stringify(spec); putCue({ kind: 'banner', spec }); }}
      autoSource={view === 'director' || view === 'graphics' ? {
        available: autoFeed.items.length > 0,
        ready: autoReady,
        onAir: source === 'auto',
        onReady: readyAuto,
        onEdit: view === 'graphics' && allowedViews.includes('autofeed') ? () => setView('autofeed') : undefined,
      } : undefined} />
  </div>;

  const toggleWatch = (id: string) => {
    const l = linkRef.current;
    if (!l) { game.toggleStar(id); return; }
    l.send({ kind: 'watchlist', contestIds: game.starred.has(id) ? [...game.starred].filter(x => x !== id) : [...game.starred, id] });
  };
  let body: ReactNode;
  if (view === 'prep') {
    body = <BroadcasterPrep game={game} shelf={shelf} onShelf={editShelf} deskWatch={deskWatch} onHideDeskRace={hideDeskRace} autoFeed={autoFeed} statusFor={statusFor} marks={deskMarks}
      onAddToFeed={addToFeed} onOpenAutoFeed={() => setView('autofeed')} onToggleWatch={toggleWatch}
      live={link ? link.live : live} roomRole={link ? role : undefined} onRestart={link ? () => { linkRef.current?.send({ kind: 'restart-night' }); } : undefined} onGoLive={() => { if (allowedViews.includes('director')) setView('director'); const l = linkRef.current; if (l) { if (role === 'director' && !l.live) l.send({ kind: 'go-live' }); return; } if (!live) { setLive(true); game.setPlaying(true); } }} />;
  } else if (view === 'director') {
    body = <>{fullFeed()}{graphicsLibrary(link && role === 'producer' ? 'Banners' : 'Full screen')}{monitor(previewShot, 'preview', 'Up next')}</>;
  } else if (view === 'rail') {
    body = <>
      <section className="bcr-area bcr-rail" style={{ gridArea: 'board' }} aria-label="Races">
        <div className="bcr-rail-head"><span>{link && role !== 'director' ? 'Click a race to ready it in Up next' : 'Click a race to cut to it'}</span><TransitionSelect value={cutTx} onChange={setCutTx} label="Cut transition" /></div>
        <ShotContext game={air} shot={program} onSelect={chooseRace}>
          <LiveSidebar reads persistKey="bcr:rail" game={air} side="right" labels={RACE_LIST_LABELS} marks={deskMarks} markReason={markReason} deskWatch={deskWatchSet} onHideDeskRace={hideDeskRace} statusFor={statusFor} />
        </ShotContext>
      </section>
    </>;
  } else if (view === 'graphics') {
    body = <>{monitor(previewShot, 'preview', 'Up next')}{fullFeed()}{graphicsLibrary('Lower thirds')}</>;
  } else {
    body = <>
      <section className="bcr-area bcr-playlist" style={{ gridArea: 'playlist' }} aria-label="Auto feed loop">
        <header><h2>Auto feed loop</h2><span className="bcr-count">{autoFeed.items.length ? `${autoFeed.index + 1} of ${autoFeed.items.length} · loops` : 'empty'}</span>
          <button type="button" className={'btn' + (source === 'auto' ? ' primary' : '')} disabled={!autoFeed.items.length || source === 'auto'} onClick={() => { readyAuto(); setView('director'); }}>{source === 'auto' ? 'On air' : 'Ready auto feed'}</button>
          {autoTransitionControls}
        </header>
        <ol className="bcr-segments">
          {autoFeed.items.map((item, index) => {
            const now = index === autoFeed.index;
            return <li key={item.id} className={'bcr-seg-row' + (now ? ' is-live' : '')}>
              <button type="button" className="bcr-seg-num" onClick={() => jumpFeed(item.id)} title="Play this one now">{now ? '▶' : index + 1}</button>
              <div className="bcr-seg-main">
                <b>{sourceLabel(item.source)}{item.source.kind === 'slot' && <small> · smart</small>}</b>
                <div className="bcr-seg-opts">
                  <select aria-label={isRandomItem(item) ? 'Period length' : 'Length'} value={item.seconds} onChange={e => editFeed(a => updateFeedItem(a, item.id, { seconds: Number(e.target.value) }))}>{[...new Set([...(isRandomItem(item) ? RANDOM_PERIOD_OPTIONS : FEED_SECONDS), item.seconds])].sort((x, y) => x - y).map(s => <option key={s} value={s}>{s}s</option>)}</select>
                  {isRandomItem(item) && <select aria-label={randomKindOf(item.source) === 'state' ? 'Seconds per state' : 'Seconds per race'} value={item.raceSeconds ?? RANDOM_RACE_SECONDS} onChange={e => editFeed(a => updateFeedItem(a, item.id, { raceSeconds: Number(e.target.value) }))}>{[...new Set([...FEED_SECONDS, item.raceSeconds ?? RANDOM_RACE_SECONDS])].sort((x, y) => x - y).map(s => <option key={s} value={s}>{s}s a {randomKindOf(item.source) === 'state' ? 'state' : 'race'}</option>)}</select>}
                  <select aria-label="Transition in" value={item.transition} onChange={e => editFeed(a => updateFeedItem(a, item.id, { transition: e.target.value as TransitionKind }))}>{TRANSITIONS.map(t => <option key={t.kind} value={t.kind}>{t.label}</option>)}</select>
                </div>
                {randomKindOf(item.source) === 'race' && <RandomRaceFilters options={randomRaceOptionsOf(item)} offices={RANDOM_OFFICES.filter(office => gameOffices.has(office.id))} onChange={patch => editFeed(a => updateFeedItem(a, item.id, { randomRaces: patch }))} />}
                {randomNote?.itemId === item.id && <small className="bcr-seg-note" role="status">{randomNote.text}</small>}
              </div>
              <span className="bcr-seg-tag">{now ? `${feedLeft}s` : ''}</span>
              <span className="bcr-seg-move">
                <button type="button" aria-label="Move up" onClick={() => editFeed(a => moveFeedItem(a, item.id, -1))}>↑</button>
                <button type="button" aria-label="Move down" onClick={() => editFeed(a => moveFeedItem(a, item.id, 1))}>↓</button>
                <button type="button" aria-label="Remove" onClick={() => editFeed(a => removeFeedItem(a, item.id))}>×</button>
              </span>
            </li>;
          })}
          {!autoFeed.items.length && <li className="bcr-empty">Choose full-screen graphics, races or smart slots from the Graphics library. Set a length and transition for each item.</li>}
        </ol>
      </section>
      {monitor(feedShot, 'auto', 'Auto feed monitor')}
      <div className="bcr-area bcr-library">
        <BroadcasterGraphicsLibrary {...library} mode="autofeed" onAddToFeed={addToFeed} />
      </div>
    </>;
  }

  const report = recapOpen ? buildRecap(feed, game, shots, bannersWritten) : null;
  const recapDialog = report ? <RecapDialog game={game} report={report} station={station.name} finished={finished} onClose={() => setRecapOpen(false)} onNew={onNew} /> : null;
  const nightOverBanner = nightOver && !presented && role !== 'viewer'
    ? <div className="bcr-finale bcr-night-banner" role="status">
      <b>{station.name} · Count complete</b>
      <span>{nightOver.headline}</span>
      <button type="button" className="btn" onClick={() => setRecapOpen(true)}>Recap</button>
      <button type="button" className="btn primary" onClick={onNew}>New night</button>
    </div>
    : null;

  // ── The next primary, offered once a night has wrapped (control room only, never the program) ───────────────
  const wrappedNight = primarySeason && runsClock && !catchingUp ? finishedPrimaryNight(game) : null;
  const nextPrimary = wrappedNight && {
    date: primaryDate(wrappedNight.next.date),
    openT: wrappedNight.next.closeT - NIGHT_OPEN_LEAD_MIN,
    states: [...new Set(wrappedNight.next.contests.map(contest => contest.stateName))].sort(),
  };
  const uncalled = waiting.filter(item => item.kind === 'call').length;

  // ── Screens without a control room: the viewer's program, the anchor's script, the desk's race list ─────────
  if (link && (role === 'viewer' || role === 'anchor' || role === 'desk')) {
    const chambers = (['PRES', 'SEN', 'GOV', 'HOU'] as const).filter(kind => game.contests.some(c => c.kind === kind));
    const scriptFor = (graphic: AirGraphic | undefined | null) => !graphic ? null
      : graphic.kind === 'call' ? callText(graphic.contestId, graphic.cand)
      : graphic.kind === 'retraction' ? `Correction: ${station.name} is retracting its call in ${game.byId.get(graphic.contestId)?.title ?? 'this race'}.`
      : graphic.kind === 'president' ? `${station.name} projects the next president.`
      : graphic.kind === 'batch' ? `${graphic.contestIds.length} more projections: ${graphic.contestIds.slice(0, 4).map(raceName).join(', ')}${graphic.contestIds.length > 4 ? '…' : '.'}`
      : graphic.kind === 'event' ? `${graphic.event.headline}. ${graphic.event.detail}`
      : graphic.kind === 'closing' || graphic.kind === 'closingCue' ? `Polls are closing in ${graphic.states.length} ${graphic.states.length === 1 ? 'state' : 'states'}.`
      : graphic.kind === 'night' ? `Tonight's primaries: ${graphic.date}. Polls close soon in the states voting today.`
      : graphic.kind === 'nomination' ? `${game.scenario.cycleSeason?.rosters[graphic.party][graphic.index]?.name ?? 'A candidate'} clinches the ${graphic.party === 'D' ? 'Democratic' : 'Republican'} nomination.`
      : null;
    const script = scriptFor(presented);
    const next = queue[presented ? 1 : 0];
    const nextText = scriptFor(next) ?? (next ? 'Race alert' : queuedShot ? shotLabel(queuedShot.shot) : 'Nothing queued');
    const latest = feed.items.filter((item): item is CallItem => item.kind === 'call' && item.status === 'aired').slice(-5).reverse();
    const tally = clockPlaying ? 'LIVE' : link.live ? 'HOLD' : 'STANDBY';
    // Primaries always run read-only here: the AI desk makes the calls (a cycle room has no human desk yet).
    const humanDesk = game.scenario.observer?.stationMode === 'human' && !primarySeason;
    return <div className={`bcr-app bcr-screen is-${role}` + (ultrawide.on ? ' is-ultrawide' : '')} style={style}>
      {role !== 'viewer' && <header className="top desk-top observer-bar bcr-bar">
        <div className="brand" aria-label={`${station.name} ${role}`}><span className="observer-bug-mark" aria-hidden="true" /><b>{station.name}</b></div>
        <div className="desk-timeline">
          <div className="clock"><b>{clock.time}</b><small>{finished ? 'Count complete' : link.live ? (clockPlaying ? `${clock.day} · ET · ${displayedClockRate(clockSpeed)}` : 'Paused') : 'Not on air yet'}</small>{catchingUp && <span className="bcr-catching-up" role="status">Catching up</span>}</div>
          <div className="controls observer-controls">{roomBar}{outputButton}{musicButton}</div>
        </div>
      </header>}
      {role === 'viewer' && roomBar}
      {role === 'viewer' && catchingUp && <div className="bcr-viewer-catching-up" role="status">Catching up</div>}
      {finished && onFinished && <p className="bcr-finale" role="status">{onFinished.label === 'On to the conventions →' ? 'Waiting for the director to go on to the conventions' : 'Waiting for the director to go on to election night'}</p>}
      <div className="bcr-screen-main">
        {role === 'viewer' && programMonitor(false)}
        {role === 'anchor' && <div className="bcr-anchor-output">
          {programMonitor(false)}
          <div className="bcr-anchor bcr-anchor-notes" aria-label="Anchor notes">
            <div className={`bcr-anchor-tally is-${tally.toLowerCase()}`} role="status">{tally}</div>
            <section><h3>On screen</h3><p className="bcr-anchor-now">{graphicLabel ?? shotLabel(program)}</p>{script && <p className="bcr-anchor-script">{script}</p>}</section>
            <section><h3>Up next</h3><p className="bcr-anchor-now">{nextText}</p></section>
          </div>
        </div>}
        {role === 'anchor' && <aside className="bcr-anchor" aria-label="Election explorer">
          <h2>Election explorer</h2>
          <section><h3>Where it stands</h3><div className="bcr-anchor-balance">{chambers.map(kind => <div key={kind} className="observer-rundown"><Balance game={air} chamber={kind} label={LABEL_OF[kind]} /></div>)}</div></section>
          <section><h3>Latest calls</h3>{latest.length ? <ul>{latest.map(item => <li key={item.id}>{callText(item.contestId, item.cand)}</li>)}</ul> : <p>No calls on air yet.</p>}</section>
          <section className="bcr-area bcr-rail bcr-anchor-races" aria-label="Races">
            <BroadcastDeskCall game={air} contestId={deskPick} aired={onAir.isAired} readOnly status={deskPick ? deskStatus(game, game.byId.get(deskPick)!, onAir.isAired).label : undefined} />
            <ShotContext game={air} shot={deskPick ? { kind: 'race', contestId: deskPick } : program} onSelect={setDeskPick}>
              <LiveSidebar reads persistKey="bcr:anchor" game={air} side="right" labels={RACE_LIST_LABELS} marks={deskMarks} markReason={markReason} deskWatch={deskWatchSet} onHideDeskRace={hideDeskRace} statusFor={statusFor} />
            </ShotContext>
          </section>
        </aside>}
        {role === 'desk' && <section className="bcr-desk-map" aria-label="Election map">
          <nav className="observer-mode" aria-label="Map office">
            {chambers.map(kind => <button key={kind} type="button" className={kind === deskChamber ? 'on' : ''} aria-pressed={kind === deskChamber} onClick={() => setDeskChamber(kind)}>{LABEL_OF[kind]}</button>)}
          </nav>
          <ShotContext game={game} shot={deskPick ? { kind: 'race', contestId: deskPick } : null} onSelect={setDeskPick}>
            {deskChamber === 'HOU' ? <HouseGraphic game={game} /> : <MapPanel key={deskChamber} game={game} kind={deskChamber} />}
          </ShotContext>
        </section>}
        {role === 'desk' && <section className="bcr-area bcr-rail" aria-label="Races">
          <div className="bcr-rail-head"><span>{humanDesk ? 'Click a race to work it. Your calls go to Graphics; nothing airs until they take it.' : 'The AI desk is making the calls tonight'}</span></div>
          <BroadcastDeskCall key={deskPick} game={game} contestId={deskPick} aired={onAir.isAired} readOnly={!humanDesk} onDecide={decision => link.send({ kind: 'desk', decision })} />
          <ShotContext game={game} shot={deskPick ? { kind: 'race', contestId: deskPick } : program} onSelect={setDeskPick}>
            <LiveSidebar reads persistKey="bcr:desk" game={game} side="right" labels={RACE_LIST_LABELS} marks={deskMarks} markReason={markReason} deskWatch={deskWatchSet} onHideDeskRace={hideDeskRace} statusFor={statusFor} />
          </ShotContext>
        </section>}
      </div>
      {nightOverBanner}
      {role !== 'viewer' && recapDialog}
    </div>;
  }

  const showOnAir = view === 'director' || view === 'graphics' || view === 'rail';
  return <div className={`bcr-app view-${view}` + (link && role === 'producer' ? ' is-producer' : '') + (ultrawide.on ? ' is-ultrawide' : '')} style={style}>
    <header className="top desk-top observer-bar bcr-bar">
      <div className="brand" aria-label={`${station.name} control room`}><span className="observer-bug-mark" aria-hidden="true" /><b>{station.name}</b></div>
      <div className="desk-timeline">
        <div className="clock"><b>{clock.time}{clockSpeed < 3 && <span className="bcr-secs"> {String(Math.floor((((clockT % 1) + 1) % 1) * 60)).padStart(2, '0')}s</span>}</b><small>{finished ? 'Count complete' : link && !link.live ? 'Not on air yet' : !clockPlaying ? 'Paused' : `${clock.day} · ET · ${link ? displayedClockRate(clockSpeed) : speedLabel(clockSpeed)}`}</small>{catchingUp && <span className="bcr-catching-up" role="status">Catching up</span>}</div>
        <div className="controls observer-controls">
          {runsClock && <button type="button" className={'btn primary play' + (clockPlaying ? ' on' : '')} onClick={togglePlaying} disabled={finished} title={`Play or pause (${formatCombo(keymap.playPause)})`}>{clockPlaying ? 'Ⅱ Pause' : link && !link.live ? '● Go on air' : '▶ Play'}</button>}
          {runsClock && <Popover label="Skip ahead" disabled={catchingUp} trigger={ff ? '⏩ Skipping ahead' : '⏩ Skip ahead'} onOpen={() => {
            if (!clockPlaying || catchingUp) return;
            const l = linkRef.current;
            if (l) { manualRoomPause.current = true; l.send({ kind: 'play', playing: false }); }
            else game.setPlaying(false);
          }}>
            {close => <>
              <label>Continue at<select value={String(ffAfter)} disabled={catchingUp} onChange={e => setFfAfter(e.target.value === 'mine' ? 'mine' : Number(e.target.value))}>
                <option value="mine">Previous speed</option><option value="3">{link ? displayedClockRate(3) : '1×'}</option><option value="4">{link ? displayedClockRate(4) : '2×'}</option><option value="5">{link ? displayedClockRate(5) : '5×'}</option>
              </select></label>
              {ff ? <button className="btn" type="button" disabled={catchingUp} onClick={() => { stopFf(); close(); }}>Stop skipping</button> :
                ([['votes', 'Next votes'], ['call', 'Next desk call'], ['closing', 'Next poll closing']] as const).map(([until, label]) =>
                  <button key={until} className="btn" type="button" disabled={finished || catchingUp} onClick={() => { startFf(until); close(); }}>{label}</button>)}
              {primarySeason && link && <button className="btn" type="button" disabled={finished || catchingUp || nextPrimaryNightJump(game, link.targetT()) === null} onClick={() => {
                if (catchingUp) return;
                const target = nextPrimaryNightJump(game, link.targetT());
                if (target !== null) goToPrimary(target);
                close();
              }}>Next primary night</button>}
            </>}
          </Popover>}
          {nextPrimary && stayedNight === wrappedNight.date && <button type="button" className="btn bcr-next-primary" title={nextPrimary.states.join(', ')} onClick={() => goToPrimary(nextPrimary.openT)}>Next primary: {nextPrimary.date} →</button>}
          {roomBar}
          {!link && <button type="button" className="btn ghost bcr-save" onClick={() => void saveNamed(false)} title="Save this night now (Ctrl+S). Resume it from Saves.">Save</button>}
          {!link && <button type="button" className="btn ghost" onClick={() => setSavesOpen(true)} title="Every saved game in this browser">Saves</button>}
          {outputButton}
          {musicButton}
          <nav className="observer-mode bcr-views" aria-label="View">
            {viewChoices.length > 1 && viewChoices.map(v => <button key={v.id} type="button" aria-pressed={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)} title={v.hint}>{link && role === 'producer' && v.id === 'director' ? 'Stories' : v.label}{' '}{role === 'director' && v.id === 'director' && unreadPitchCount > 0 && <><span className="bcr-unread-badge is-unread" aria-label={`${unreadPitchCount} new pitches`}>{unreadPitchCount} new</span>{' '}</>}<KeyBadge combo={keymap[v.shortcut]} /></button>)}
          </nav>
          <Popover label="Control room settings" trigger="⋯">
            {close => <>
              {runsClock && <>
                <label>Speed<select value={clockSpeed} onChange={e => setSpeed(Number(e.target.value))}>
                  {Array.from({ length: SLOW_SPEEDS.length + SPEEDS.length }, (_, k) => k - SLOW_SPEEDS.length).map(i => <option key={i} value={i}>{link ? displayedClockRate(i) : speedLabel(i)}</option>)}
                </select></label>
                <label>Clock holds<select value={holdKey} onChange={e => chooseHold(e.target.value)}>{Object.entries(HOLD_PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></label>
                <label className="bcr-sound"><input type="checkbox" checked={autoCountdown} onChange={e => setAutoCountdown(e.target.checked)} /> Start poll countdowns automatically</label>
              </>}
              <ScenarioLine game={game} />
              {role === 'director' && <details><summary>Transitions</summary>
                <TransitionSelect label="Default cut transition" value={cutTx} onChange={setCutTx} />
                <TransitionSelect label="Default call graphic transition" value={callTx} onChange={setCallTx} />
                {autoTransitionControls}
              </details>}
              <details><summary>Graphics</summary><BalanceLayoutSelect className="bcr-inline" /></details>
              <button type="button" className="btn" onClick={() => { close(); setKeyboardPanel('settings'); }}>Keyboard</button>
              <button type="button" className="btn" onClick={() => { close(); setKeyboardPanel('help'); }}>Keyboard shortcuts</button>
              <label>Ultrawide<select value={ultrawide.setting} onChange={e => ultrawide.set(e.target.value as typeof ultrawide.setting)}>
                <option value="auto">Auto{ultrawide.detected ? ' (on)' : ''}</option><option value="on">On</option><option value="off">Off</option>
              </select></label>
              <ThemeToggle />
              <details><summary>Sound</summary>
                <label className="bcr-sound"><input type="checkbox" checked={musicOn} onChange={e => { setMusicOn(e.target.checked); observerScore.setMusicMuted(!e.target.checked); }} /> Built-in music</label>
                <label className="bcr-sound"><input type="checkbox" checked={soundsOn} onChange={e => { setSoundsOn(e.target.checked); observerScore.setSfxMuted(!e.target.checked); }} /> Sound effects</label>
                <label className="bcr-sound"><input type="checkbox" checked={chimeOn} onChange={e => setChimeOn(e.target.checked)} /> Notification chime</label>
              </details>
              {!link && !noCrew && <button type="button" className="btn" title="Start this night as a shared broadcast: invite a crew (graphics, producer, anchor, desk) and viewers" onClick={() => {
                const m = game.scenario.modes as { pres?: boolean; sen?: boolean; gov?: boolean; hou?: boolean };
                const chambers = `${m.pres ? 'p' : ''}${m.sen ? 's' : ''}${m.gov ? 'g' : ''}${m.hou ? 'h' : ''}`;
                const q = new URLSearchParams({ bcast: 'new', seed, chambers, station: station.name, color: station.color });
                if (confirm('Start this night over as a shared broadcast with a crew? (Your solo run stays saved.)')) location.assign(`${location.pathname}?${q}`);
              }}>Run with a crew…</button>}
              {role === 'director' && <button type="button" className="btn" onClick={() => { close(); setRecapOpen(true); }}>Recap</button>}
              {!link && <button type="button" className="btn" title="Save this night as another named save" onClick={() => { close(); void saveNamed(true); }}>Save as new copy</button>}
              <button type="button" className="btn" onClick={() => { if (confirm('Leave the control room? The night is kept in Saves.')) void leaveNight(); }}>Leave</button>
              <ObserverCredits />
            </>}
          </Popover>
        </div>
      </div>
    </header>
    {strip}
    <BroadcasterAlerts {...inboxProps} allEntries={visibleNotifications} watch={deskWatchSet} chime={soundsOn && chimeOn ? notificationChime : undefined} />
    <div className="bcr-room">{(showOnAir || presented) && programMonitor(!showOnAir)}{body}</div>
    <ShortcutCheatSheet open={keyboardPanel === 'help'} keymap={keymap} onClose={() => setKeyboardPanel(null)} />
    {keyboardPanel === 'settings' && <div className="bks-backdrop" onClick={() => setKeyboardPanel(null)}>
      <AccessibleDialog as="section" className="bks-sheet" ariaLabel="Keyboard settings" closeOnEscape={false} onClick={event => event.stopPropagation()}>
        <header><h2>Keyboard settings</h2><button type="button" onClick={() => setKeyboardPanel(null)}>Close</button></header>
        <ShortcutSettings keymap={keymap} onChange={changeKeymap} onClose={() => setKeyboardPanel(null)} />
      </AccessibleDialog>
    </div>}
    {finished && onFinished && !presented && <div className="bcr-finale" role="status"><b>{station.name} · season complete</b>{primarySeason && <span>Every primary is done. Next stop: the conventions.</span>}{!link || role === 'director' ? <button type="button" className="btn primary" onClick={onFinished.run}>{onFinished.label}</button> : <span>{onFinished.label === 'On to the conventions →' ? 'Waiting for the director to go on to the conventions' : 'Waiting for the director to go on to election night'}</span>}</div>}
    {nextPrimary && stayedNight !== wrappedNight.date && !presented && !busy && <div className="bcr-finale bcr-next-night" role="dialog" aria-label="Skip to the next primary">
      <div>
        <b>Tonight is done. Skip to the next primary?</b>
        {wrappedNight.counting && <small>Late ballots are still being counted. Skipping finishes them.</small>}
        <span><strong>{nextPrimary.date}</strong> · {nextPrimary.states.length > 6 ? `${nextPrimary.states.slice(0, 6).join(', ')} and ${nextPrimary.states.length - 6} more` : nextPrimary.states.join(', ')}</span>
        {uncalled > 0 && <small>{uncalled} desk call{uncalled === 1 ? '' : 's'} from tonight still waiting to air</small>}
      </div>
      <button type="button" className="btn" onClick={() => { offeredNight.current = wrappedNight.date; setStayedNight(wrappedNight.date); }}>Stay here</button>
      <button type="button" className="btn primary" onClick={() => goToPrimary(nextPrimary.openT)}>Skip to {nextPrimary.date} →</button>
    </div>}
    {nightOverBanner}
    {recapDialog}
    {savesOpen && <LazyBoundary label="Loading saves…"><LazySavesDialog game={null} only="broadcast" onLoad={openFromControlRoom} onClose={() => setSavesOpen(false)} /></LazyBoundary>}
    {toast && <div className="bcr-toast" role="status" aria-live="polite">{toast.text}</div>}
  </div>;
}
