import type { NightEvent } from './broadcast-graphics-types';
import type { Game } from '../sim/engine';
import type { ObserverTier } from '../sim/observer-types';
import type { PollClosing } from './election-bulletins';
import type { BoardKind, Chamber } from './broadcast-graphics-types';

/** Shared contract for broadcaster mode (pure logic only; no React, no styling).
 *  In broadcaster mode the station's AI decision desk still makes every call, but nothing reaches the
 *  "program" feed (what viewers see) until the player airs it. */

/** How a call reached air. `graphic` = full projection graphic; `banner` = on-air banner over the picture;
 *  `crawl` = ticker headline only; `batch` = one card listing several calls; `auto` = aired by automation. */
export type AirMethod = 'graphic' | 'banner' | 'crawl' | 'batch' | 'auto';

/** Where a feed item stands. `new` waits for the player. `withdrawn` = the desk retracted a call before it aired
 *  (nothing to correct). `missed` = a polls-closing countdown whose moment passed before it was run. */
export type FeedStatus = 'new' | 'aired' | 'skipped' | 'withdrawn' | 'missed';

type FeedBase = { id: string; /** sim minutes when the desk event happened */ t: number; status: FeedStatus;
  /** sim minutes when it aired (status 'aired') */ airedT?: number; method?: AirMethod };

export type FeedItem =
  | FeedBase & { kind: 'call'; contestId: string; cand: number; tier: ObserverTier; first: boolean; confidence: number }
  /** `pulled` = the retracted call had already aired, so the correction should go on air. */
  | FeedBase & { kind: 'retraction'; contestId: string; cand: number; tier: ObserverTier; pulled: boolean }
  | FeedBase & { kind: 'closing'; closeT: number; states: PollClosing[] }
  | FeedBase & { kind: 'rival'; contestId: string; cand: number; network: string; tier: ObserverTier }
  | FeedBase & { kind: 'tooClose'; contestId: string; tier: ObserverTier }
  /** A primary night is about to open: the card of tonight's states (`openT` is when the clock holds, `closeT` the first close). */
  | FeedBase & { kind: 'night'; date: string; openT: number; closeT: number }
  /** A party's nomination just clinched. */
  | FeedBase & { kind: 'nomination'; party: 'D' | 'R'; index: number };

export type FeedState = {
  items: FeedItem[];
  /** Plain-text ticker headlines for polls that just closed ("POLLS CLOSED: ..."), newest last, max 8. */
  closedHeadlines: { id: string; t: number; text: string }[];
};

/** Which desk items stop the clock until the player deals with them. Prototype default: closings only. */
export type HoldRules = { closings: boolean; major: boolean; all: boolean };

/** One shot the program feed showed, for the recap. */
export type ShotLogEntry = { t: number; shot: Shot };
export type Shot =
  | { kind: 'chamber'; view: 'president' | 'senate' | 'governors' | 'house' }
  | { kind: 'race'; contestId: string;
      /** Set by the auto feed on a primary night (see the board shot below): no later dates on screen. */
      tonight?: boolean }
  /** Shared state-by-state House map and paged district list. */
  | { kind: 'house-state'; state: string }
  /** A full-frame information board (see broadcast-graphics-types.ts). `state` for the state roundup. */
  | { kind: 'board'; board: BoardKind; contestId?: string; state?: string; closeT?: number; office?: Chamber;
      /** Set by the auto feed on a primary night: race rows come from tonight's primaries only. */
      tonight?: boolean }
  /** Primary season: the delegate count (both parties, or one). */
  | { kind: 'primary'; view: 'delegates'; party?: 'D' | 'R' };

export type BroadcastRecap = {
  callsAired: number;
  callsByMethod: Record<AirMethod, number>;
  /** Calls that were the first projection on any network AND aired before any rival had called the race. */
  firstOnAir: number;
  /** Median sim minutes between the desk's call and the player airing it; null if nothing aired. */
  medianDelayMin: number | null;
  correctionsAired: number;
  /** Desk calls retracted before they ever aired. */
  savedByWaiting: number;
  countdownsRun: number;
  /** Most-shown races by number of times cut to, max 5: contestId and count. */
  topRaces: { contestId: string; shots: number }[];
  bannersWritten: number;
};

/** The on-air view of a game: the same object for every read, except `calls` only holds aired calls. */
export type OnAir = {
  /** A stand-in for `game` that UI components read. `calls` is filtered to aired contests;
   *  `subscribe`/`getVersion` also fire when the aired set changes. Everything else passes through to `game`. */
  game: Game;
  air(contestIds: readonly string[]): void;
  unair(contestIds: readonly string[]): void;
  isAired(contestId: string): boolean;
  aired(): ReadonlySet<string>;
};

/** How the program changes picture. `wipe` is the observer's station-colour sweep. */
export type TransitionKind = 'cut' | 'wipe' | 'push' | 'dissolve' | 'stinger';

/** The auto feed: a looping playlist the producer programs (boards, races and smart slots, each with a length and a
 *  transition). It always runs; the director can switch program to it when things are quiet. */
/** `random` cuts between randomly chosen closed races; its item carries `raceSeconds` (see broadcaster-autofeed.ts). */
export type FeedSlot = 'closest' | 'latestCall' | 'justClosed' | 'random';
export type AutoFeedSource = { kind: 'shot'; shot: Shot } | { kind: 'slot'; slot: FeedSlot };
/** Offices a random races period may cut to. */
export type RandomOffice = 'PRES' | 'SEN' | 'GOV' | 'HOU';
/** How often a random races pick is a race the desk has already called: `occasional` 1 in 5 picks, `frequent` 1 in 3, `off` only when nothing else is ready. */
export type CalledChance = 'occasional' | 'frequent' | 'off';
/** The filters on a random races period. Each one is a preference: a pick widens past it when nothing else is ready. */
export type RandomRaceOptions = { calledChance: CalledChance; offices: RandomOffice[]; /** 0 = any margin; else the margin in points */ closeWithin: 0 | 2 | 5 | 10; /** 0 = none; else percent of the vote in */ minVoteIn: 0 | 5 | 10 | 25 | 50 };
export type AutoFeedItem = { id: string; source: AutoFeedSource; /** wall-clock seconds on screen (for `random`, the whole period) */ seconds: number; transition: TransitionKind;
  /** `random` only: wall-clock seconds on each race before the next cut. */ raceSeconds?: number;
  /** Random races only. Missing on saves from before the filters: read it through randomRaceOptionsOf. */ randomRaces?: RandomRaceOptions };
export type AutoFeedState = { items: AutoFeedItem[]; /** index of the item now playing */ index: number; /** next id number */ seq: number };

// ── Cue, then TAKE (see docs/broadcaster-mode.md) ────────────────────────────────────────────────────────────────

export type LowerThirdSpec = { kind: 'auto' } | { kind: 'off' } | { kind: 'balance'; chamber: 'PRES' | 'SEN' | 'HOU' | 'GOV' } | { kind: 'race'; contestId: string };
export type BannerSpec = { tag: string; text: string; tone: 'first' | 'rival' | 'close' };
/** Things that play over the picture once taken. They reference feed items / events by id. */
export type OverlaySpec =
  /** `style` (graphic only): 'cutscene' plays the projection straight onto program (default); 'alert' shows the
   *  station alert card first. */
  | { kind: 'calls'; feedIds: string[]; method: Exclude<AirMethod, 'auto'>; style?: 'cutscene' | 'alert' }
  | { kind: 'correction'; feedId: string; method: 'graphic' | 'crawl' }
  /** live: the held closing (moves the clock to the closing at :00); preview/replay: play without moving the clock. */
  | { kind: 'closing'; closeT: number; mode: 'live' | 'preview' | 'replay'; feedId?: string }
  /** An event card for a NightEvent. */
  | { kind: 'event'; eventId: string; /** Carried in a shared room: other browsers sample their own events. */ event?: NightEvent }
  /** A rival-call or too-close banner from the feed. */
  | { kind: 'alert'; feedId: string }
  /** Primary season: tonight's card of states and races, and a clinched nomination. */
  | { kind: 'night'; date: string; feedId?: string }
  | { kind: 'nomination'; party: 'D' | 'R'; index: number; feedId?: string };
export type CueAction =
  | { kind: 'shot'; shot: Shot }
  | { kind: 'lowerThird'; spec: LowerThirdSpec }
  | { kind: 'banner'; spec: BannerSpec }
  | { kind: 'overlay'; overlay: OverlaySpec; label: string }
  | { kind: 'crawl'; lines: string[] };
export type CueOverlay = { id: string; overlay: OverlaySpec; label: string };
export type Cue = { shot: Shot | null; lowerThird: LowerThirdSpec | null; banner: BannerSpec | null; overlays: CueOverlay[]; crawl: string[] | null; seq: number };
/** One step of a TAKE, in the order it should happen. */
export type TakeStep =
  | { kind: 'shot'; shot: Shot }
  | { kind: 'lowerThird'; spec: LowerThirdSpec }
  | { kind: 'banner'; spec: BannerSpec }
  | { kind: 'crawl'; lines: string[] }
  | { kind: 'overlay'; overlay: OverlaySpec };

/** Pinned graphics are stored per election, including Auto feed's smart slots. */
export type ShelfEntry = Extract<CueAction, { kind: 'shot' | 'lowerThird' | 'banner' }>
  | { kind: 'pollClosing'; closeT: number }
  | { kind: 'slot'; slot: FeedSlot }
  | { kind: 'autofeed' };
export type ShelfItem = { id: string; label: string; entry: ShelfEntry };
