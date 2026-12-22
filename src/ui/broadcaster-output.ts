import { Game } from '../sim/engine';
import type { Scenario, GameSnapshot } from '../sim/types';
import type { StationSpec } from '../sim/observer-types';
import type { BoardData } from './broadcast-graphics-types';
import type { ChyronBanner } from './ObserverChyron';
import type { Line } from './BroadcasterParts';
import type { Shot } from './broadcaster-types';
import type { NightOverState } from './broadcaster-finale';
import type { AirGraphic, LowerThird, ProgramStage } from './broadcaster-program';
import { makeOnAir } from './broadcaster-onair';
export { pollClosingTimeline } from './PollClosingGraphic';

export const BROADCAST_OUTPUT_CHANNEL = 'decision-desk-broadcast-output';

/** The serializable picture state sent from the control room to the native output window. */
export type BroadcastOutputFrame = {
  v: 1;
  sourceId: string;
  scenario?: Scenario;
  snapshot: GameSnapshot;
  aired: string[];
  station: StationSpec;
  primarySeason: boolean;
  primaryParties: ('D' | 'R')[];
  nightOver: NightOverState | null;
  program: Shot;
  programBoard: BoardData | null;
  page: number;
  stage: ProgramStage;
  /** Host wall-clock time when the active graphic (or its lead-in) started. */
  animationStartedAt: number | null;
  /** Host wall-clock time when the current transition phase started. */
  stageStartedAt: number | null;
  presented: AirGraphic | null;
  leadIn: boolean;
  overlayHeld: boolean;
  lt: LowerThird;
  banners: ChyronBanner[];
  crawlAuto: boolean;
  crawlLines: Line[];
  headline: Line | null;
};

export type BroadcastOutputSource = Omit<BroadcastOutputFrame, 'v' | 'scenario' | 'snapshot' | 'aired' | 'primaryParties' | 'station' | 'animationStartedAt' | 'stageStartedAt'> & {
  game: Game;
  aired: readonly string[];
  station: StationSpec;
  primaryParties: readonly ('D' | 'R')[];
  animationStartedAt?: number | null;
  stageStartedAt?: number | null;
};

export type BroadcastOutputMessage =
  | { type: 'frame'; sourceId: string; seq: number; frame: BroadcastOutputFrame }
  | { type: 'ready' }
  | { type: 'stop'; sourceId: string };

/** Build a frame from the live host game. The first frame includes the scenario; later frames omit it. */
export function buildBroadcastOutputFrame(source: BroadcastOutputSource, includeScenario = true, snapshot?: GameSnapshot): BroadcastOutputFrame {
  const { game, aired, station, primaryParties, sourceId, animationStartedAt, stageStartedAt, ...picture } = source;
  return {
    v: 1,
    sourceId,
    ...(includeScenario ? { scenario: game.scenario } : {}),
    snapshot: snapshot ?? game.snapshot(),
    aired: [...aired],
    station: { ...station },
    primaryParties: [...primaryParties],
    animationStartedAt: animationStartedAt ?? null,
    stageStartedAt: stageStartedAt ?? null,
    ...picture,
  };
}

export function encodeOutputMessage(message: BroadcastOutputMessage): string {
  return JSON.stringify(message);
}

export function decodeOutputMessage(raw: unknown): BroadcastOutputMessage | null {
  let value: unknown;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { return null; }
  } else value = raw;
  if (!value || typeof value !== 'object') return null;
  const message = value as Partial<BroadcastOutputMessage> & { frame?: Partial<BroadcastOutputFrame> };
  if (message.type === 'ready') return { type: 'ready' };
  if (message.type === 'stop' && typeof message.sourceId === 'string') return { type: 'stop', sourceId: message.sourceId };
  if (message.type !== 'frame' || typeof message.sourceId !== 'string' || typeof message.seq !== 'number' || !message.frame) return null;
  const frame = message.frame;
  if (frame.v !== 1 || typeof frame.sourceId !== 'string' || !frame.snapshot || typeof frame.snapshot !== 'object' || !Array.isArray(frame.aired)) return null;
  const startedAt = typeof frame.animationStartedAt === 'number' ? frame.animationStartedAt : null;
  const stageStartedAt = typeof frame.stageStartedAt === 'number' ? frame.stageStartedAt : null;
  return { type: 'frame', sourceId: message.sourceId, seq: message.seq, frame: { ...(frame as BroadcastOutputFrame), animationStartedAt: startedAt, stageStartedAt } };
}

/** Restored base game reused by the output window across picture-only and advancing frames. */
export type OutputPictureCache = {
  sourceId: string;
  scenario: Scenario;
  snapshotVersion: number | undefined;
  snapshotT: number;
  snapshotPtr: number;
  game: Game;
  onAir: ReturnType<typeof makeOnAir>;
};

export type OutputPicture = {
  game: Game;
  air: Game;
  cache: OutputPictureCache;
};

/** Rebuild the readable picture in the output window: full desk game for graphics, plus the aired-only game.
 *  A cached picture is reused when the source and scenario match; snapshot updates apply in place, and
 *  picture-only changes skip the snapshot entirely. */
export function restoreOutputPicture(frame: BroadcastOutputFrame, scenario: Scenario, previous?: OutputPictureCache | null): OutputPicture {
  const snapshot = frame.snapshot;
  const meta = snapshot as Record<string, unknown>;
  const snapshotVersion = typeof meta.version === 'number' ? meta.version : undefined;
  const snapshotT = typeof meta.t === 'number' ? meta.t : 0;
  const snapshotPtr = typeof meta.ptr === 'number' ? meta.ptr : 0;
  if (previous && previous.sourceId === frame.sourceId && previous.scenario === scenario) {
    if (previous.snapshotVersion !== snapshotVersion || previous.snapshotT !== snapshotT || previous.snapshotPtr !== snapshotPtr) {
      previous.game.applySnapshot(snapshot);
      previous.snapshotVersion = snapshotVersion;
      previous.snapshotT = snapshotT;
      previous.snapshotPtr = snapshotPtr;
    }
    previous.onAir.air(frame.aired);
    return { game: previous.game, air: previous.onAir.game, cache: previous };
  }
  const game = Game.restore(scenario, snapshot);
  const onAir = makeOnAir(game);
  onAir.air(frame.aired);
  const cache: OutputPictureCache = {
    sourceId: frame.sourceId, scenario,
    snapshotVersion, snapshotT, snapshotPtr, game, onAir,
  };
  return { game, air: onAir.game, cache };
}

/** Milliseconds between a host animation start and now, clamped at zero. */
export function animationElapsedMs(startedAt: number | null | undefined, now = Date.now()): number {
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return 0;
  return Math.max(0, now - startedAt);
}

type SeekableAnimation = { currentTime: CSSNumberish | null };
type SeekableRoot = { getAnimations?: (options?: { subtree?: boolean }) => SeekableAnimation[] };

/** Jump every animation under `root` (or just its own, when `subtree` is false) to `elapsedMs` on its timeline. */
export function seekAnimations(root: SeekableRoot | null | undefined, elapsedMs: number, subtree = true): number {
  if (!root || !(elapsedMs > 0) || typeof root.getAnimations !== 'function') return 0;
  const animations = root.getAnimations({ subtree });
  for (const animation of animations) animation.currentTime = elapsedMs;
  return animations.length;
}
