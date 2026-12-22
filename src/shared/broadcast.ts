import type { ObserverOptions, ObserverTier } from '../sim/observer-types';
import type { RoomOptions, StagedCall } from './protocol';
import type {
  AirMethod, AutoFeedItem, BannerSpec, FeedStatus, HoldRules, LowerThirdSpec,
  OverlaySpec, ShelfItem, Shot, TransitionKind,
} from '../ui/broadcaster-types';

export type {
  AutoFeedItem, BannerSpec, HoldRules, LowerThirdSpec, OverlaySpec, ShelfItem, Shot, TransitionKind,
} from '../ui/broadcaster-types';

export interface BroadcastOptions {
  version: 1;
  observer: ObserverOptions;
  /** Set in Prep and frozen at Go on air. */
  deskMode: 'ai' | 'human';
}

/** Both the public create route and the Room use this reader. Undefined means a legacy room. */
export function readBroadcastOptions(input: { broadcast?: unknown; watch?: unknown; primary?: unknown; cycle?: unknown }): BroadcastOptions | undefined | null {
  if (input.broadcast === undefined) return undefined;
  if (input.watch !== undefined || input.primary !== undefined) return null;
  const value = input.broadcast as Partial<BroadcastOptions>;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.version !== undefined && value.version !== 1) return null;
  if (value.deskMode !== undefined && value.deskMode !== 'ai' && value.deskMode !== 'human') return null;
  // A cycle crew room runs the primaries with the AI desk only in this version.
  if (input.cycle !== undefined && value.deskMode === 'human') return null;
  const observer = value.observer === undefined ? {} : value.observer;
  if (!observer || typeof observer !== 'object' || Array.isArray(observer)) return null;
  if (observer.reckless !== undefined && observer.reckless !== true && observer.reckless !== false && observer.reckless !== 'random') return null;
  const station = observer.station;
  if (station !== undefined) {
    if (!station || typeof station !== 'object' || Array.isArray(station)) return null;
    if (station.name !== undefined && (typeof station.name !== 'string' || !station.name.trim() || station.name.length > 160 || /[\u0000-\u001f\u007f-\u009f]/.test(station.name))) return null;
    if ([station.color, station.accent].some(color => color !== undefined && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)))) return null;
  }
  return {
    version: 1,
    deskMode: value.deskMode ?? 'ai',
    observer: {
      ...(observer.reckless === undefined ? {} : { reckless: observer.reckless }),
      ...(station === undefined ? {} : { station: { name: station.name, color: station.color, accent: station.accent } }),
    },
  };
}

export const BROADCAST_JOBS = ['graphics', 'producer', 'anchor', 'desk'] as const;
export type BroadcastJob = typeof BROADCAST_JOBS[number];
export type BroadcastRole = 'director' | BroadcastJob | 'viewer';
export type BroadcastConnection = 'crew' | 'viewer';
export const BROADCAST_CREW_GRACE_MS = 15_000;
export const BROADCAST_LANE_OWNER = {
  picture: 'director', graphics: 'graphics', producer: 'producer',
  desk: 'desk', clock: 'director', crew: 'director',
} as const satisfies Record<string, BroadcastRole>;
export type BroadcastLane = keyof typeof BROADCAST_LANE_OWNER;
export type BroadcastLaneRevisions = Record<BroadcastLane, number>;

export interface BroadcastCredentials {
  directorCredential: string;
  crewInvite: string;
  viewerInvite: string;
}
export interface BroadcastCreateResponse extends BroadcastCredentials { code: string }
export interface BroadcastJoinAccess {
  connection: BroadcastConnection;
  /** Director credential, crew invite/resume credential, or viewer invite. Never a member ID. */
  credential: string;
}
export interface BroadcastMember {
  id: string;
  name: string;
  connected: boolean;
}
export interface BroadcastCrew {
  directorId: string;
  /** The director can name one crew member. Only clock control transfers during an absence. */
  backupDirectorId: string | null;
  clockControllerId: string | null;
  jobs: Record<BroadcastJob, string | null>;
  members: BroadcastMember[];
}

export type Picture = { kind: 'manual'; shot: Shot } | { kind: 'auto' };
export type Crawl = { kind: 'auto' | 'off' } | { kind: 'written'; lines: string[] };
export type AirPatch = {
  lowerThird?: LowerThirdSpec;
  banner?: BannerSpec | null;
  crawl?: Crawl;
  overlays?: { spec: OverlaySpec; transition: TransitionKind }[];
};
/** What a crew member pitches to the director: anything they could ready into Up next themselves. */
export type PitchSource =
  | { kind: 'shot'; shot: Shot }
  | { kind: 'story'; feedId: string }
  | { kind: 'overlay'; spec: OverlaySpec; label: string }
  | { kind: 'lowerThird'; spec: LowerThirdSpec }
  | { kind: 'banner'; spec: BannerSpec }
  | { kind: 'crawl'; lines: string[] }
  | { kind: 'auto' };
export type StorySuggestion = { id: string; source: PitchSource; note: string };
export type BroadcastDeskDecision = StagedCall | { contestId: string; tooClose: true } | { contestId: string; retractCallId: string };

export type BroadcastRoleOp =
  | { kind: 'assign'; job: BroadcastJob; memberId: string | null }
  | { kind: 'claim' | 'release'; job: BroadcastJob }
  | { kind: 'backup-director'; memberId: string | null }
  | { kind: 'revoke-crew'; memberId: string }
  /** Generate a fresh 32-byte random token encoded as lowercase hex. The room retains only its hash. */
  | { kind: 'rotate-invite'; connection: BroadcastConnection; credential: string };

/** Which stage of the show the room is in. A cycle room runs primaries first, then election night.
 *  Every other broadcast room is always on 'night'. */
export type BroadcastStage = 'primaries' | 'convention' | 'recap' | 'night';
export const CONVENTION_STAGE_MS = 75_000;
export const RECAP_STAGE_MS = 45_000;
export interface BroadcastInterlude { index: number; startMs: number; durationMs: number }

export type BroadcastProgramOp =
  | { kind: 'go-live' }
  | { kind: 'restart-night' }
  | { kind: 'next-stage' }
  | { kind: 'desk-mode'; mode: BroadcastOptions['deskMode'] }
  | { kind: 'take'; picture?: Picture; transition?: TransitionKind; graphics?: AirPatch; directorTake?: true }
  | { kind: 'overlay'; action: 'hold' | 'resume' | 'next' | 'off'; activeId: string | null }
  | { kind: 'dismiss-feed'; ids: string[] }
  | { kind: 'playlist'; items: AutoFeedItem[] }
  | { kind: 'playlist-jump'; itemId: string }
  | { kind: 'pins'; items: ShelfItem[] }
  | { kind: 'watchlist'; contestIds: string[] }
  | { kind: 'suggest'; action: 'add'; suggestion: StorySuggestion }
  | { kind: 'suggest'; action: 'dismiss'; id: string }
  | { kind: 'play'; playing: boolean }
  | { kind: 'speed'; speedIdx: number }
  | { kind: 'hold-rules'; rules: HoldRules }
  | { kind: 'skip'; until: 'votes' | 'closing' | 'call'; afterSpeedIdx: number; capT?: number }
  | { kind: 'hold-call'; id: string }
  | { kind: 'desk'; decision: BroadcastDeskDecision };
export type BroadcastOp = BroadcastRoleOp | BroadcastProgramOp;

/** Editable lanes whose current revisions an intent must carry. */
export function lanesForBroadcastOp(op: BroadcastOp): BroadcastLane[] {
  switch (op.kind) {
    // The director owns program: the picture and every full-screen graphic. Graphics runs the lower third and crawl;
    // the producer runs banners (headlines).
    case 'take': return [
      ...(op.picture || op.graphics?.overlays?.length ? ['picture'] as const : []),
      ...(op.graphics?.lowerThird || op.graphics?.crawl ? ['graphics'] as const : []),
      ...(op.graphics && op.graphics.banner !== undefined ? ['producer'] as const : []),
    ];
    case 'overlay': return ['picture'];
    // Any crew member with a job can dismiss a feed item or pitch; only the director clears a pitch.
    case 'dismiss-feed': return [];
    case 'playlist': case 'playlist-jump': case 'pins': case 'watchlist': return ['producer'];
    case 'suggest': return op.action === 'add' ? [] : ['picture'];
    case 'restart-night': return [];
    case 'go-live': case 'next-stage': case 'play': case 'speed': case 'hold-rules': case 'skip': case 'hold-call': return ['clock'];
    case 'desk': return ['desk'];
    case 'desk-mode': return ['clock', 'desk'];
    default: return ['crew'];
  }
}

export interface BroadcastOpMsg {
  type: 'broadcast-op';
  epoch: string;
  opId: string;
  bases: Partial<BroadcastLaneRevisions>;
  op: BroadcastOp;
}

export interface BroadcastClockState {
  anchorMs: number;
  anchorT: number;
  playing: boolean;
  speedIdx: number;
  nextCapT: number | null;
  /** Closing closeTs the room has released (countdown run, skipped or played through). */
  releasedClosings?: number[];
}
export interface BroadcastTransition { kind: TransitionKind; startMs: number; endMs: number }
export interface BroadcastOverlay {
  id: string;
  spec: OverlaySpec;
  transition: TransitionKind;
}
export interface BroadcastActiveOverlay extends BroadcastOverlay {
  phaseStartedMs: number;
  /** Null while running. A held overlay retains its elapsed wall time. */
  heldElapsedMs: number | null;
}
export interface AiredProjection {
  contestId: string;
  callId: string;
  cand: number;
  tier: ObserverTier;
  first: boolean;
  confidence: number;
  acceptedT: number;
  airedT: number;
}
export interface BroadcastDeskRecord {
  revision: number;
  decisionId: string;
  decision: BroadcastDeskDecision;
  t: number;
}
export interface BroadcastFeedDisposition {
  revision: number;
  id: string;
  status: FeedStatus;
  t: number;
  method?: AirMethod;
}

/** Only fields safe to send to a viewer belong here. Active graphics can include their own aired data. */
export interface BroadcastProgram {
  stage: BroadcastStage;
  interlude: BroadcastInterlude | null;
  live: boolean;
  clock: BroadcastClockState;
  picture: Picture;
  resolvedShot: Shot;
  shotTransition: BroadcastTransition | null;
  activeOverlay: BroadcastActiveOverlay | null;
  lowerThird: { spec: LowerThirdSpec; loopEpochMs: number };
  banners: { id: string; spec: BannerSpec; expiresMs: number }[];
  crawl: { spec: Crawl; epochMs: number; headlineIds: string[] };
  airedProjections: Record<string, AiredProjection>;
  /** Includes a corrected projection if it is still needed by the graphic on air. */
  activeGraphicProjections: AiredProjection[];
}
export interface BroadcastProduction {
  waitingOverlays: BroadcastOverlay[];
  playlist: { items: AutoFeedItem[]; slotId: string | null; deadlineMs: number | null };
  pins: ShelfItem[];
  watchlist: string[];
  suggestions: StorySuggestion[];
  holdRules: HoldRules;
}

/** Phase 1 crew-only relay record. The program reducer will commit field changes instead. */
export interface BroadcastAcceptedOp {
  revision: number;
  effectiveMs: number;
  t: number;
  memberId: string;
  opId: string;
  op: BroadcastProgramOp;
}
interface BroadcastSnapshotBase {
  type: 'broadcast-snapshot';
  options: RoomOptions & { broadcast: BroadcastOptions };
  revision: number;
  serverMs: number;
  program: BroadcastProgram;
}
export type BroadcastSnapshot =
  | BroadcastSnapshotBase & { stream: 'public' }
  | BroadcastSnapshotBase & {
    stream: 'crew';
    lanes: BroadcastLaneRevisions;
    writeEpoch: string;
    crew: BroadcastCrew;
    production: BroadcastProduction;
    history: { desk: BroadcastDeskRecord[]; feed: BroadcastFeedDisposition[]; nextCursor: string | null };
  };

interface BroadcastDeltaBase {
  type: 'broadcast-delta';
  revision: number;
  effectiveMs: number;
  t: number;
  program?: Partial<BroadcastProgram>;
  broadcastOptions?: BroadcastOptions;
}
export type BroadcastDelta =
  | BroadcastDeltaBase & { stream: 'public'; acceptedOp?: BroadcastAcceptedOp }
  | BroadcastDeltaBase & {
    stream: 'crew';
    lanes: BroadcastLaneRevisions;
    crew?: BroadcastCrew;
    production?: Partial<BroadcastProduction>;
    desk?: BroadcastDeskRecord[];
    feed?: BroadcastFeedDisposition[];
    acceptedOp?: BroadcastAcceptedOp;
  };
export type BroadcastOpResult =
  | { type: 'broadcast-ack'; opId: string; revision: number }
  | { type: 'broadcast-error'; opId: string; code: 'invalid-op' | 'forbidden' | 'conflict' | 'stale-epoch' | 'rate-limit'; message: string; lanes: BroadcastLaneRevisions };
export type BroadcastClientMsg = BroadcastOpMsg | { type: 'broadcast-resync' };
export interface BroadcastNotice {
  type: 'broadcast-notice';
  kind: 'restart';
  message: string;
  effectiveMs: number;
}
export type BroadcastServerMsg = BroadcastSnapshot | BroadcastDelta | BroadcastOpResult | BroadcastNotice
  | { type: 'broadcast-log'; fromIndex: number; ops: BroadcastAcceptedOp[]; done: boolean }
  | { type: 'broadcast-welcome'; connection: 'crew'; you: string; resumeCredential?: string }
  | { type: 'broadcast-welcome'; connection: 'viewer' }
  | { type: 'broadcast-presence'; crew: BroadcastCrew }
  | { type: 'pong'; serverMs?: number; clientMs?: number };
