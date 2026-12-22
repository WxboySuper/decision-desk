import type { GameSnapshot } from '../sim/types';
import type { EventTracker, NightEvent } from './broadcast-graphics-types';
import type { DeskMarks } from './desk-marks';
import type { AutoFeedState, Cue, FeedState, Shot, ShotLogEntry } from './broadcaster-types';

/** Broadcaster mode saves the night as it goes, so a refresh (e.g. to pick up a new build) can resume it.
 *  One session per seed in localStorage; plain JSON; versioned so an incompatible shape is rejected, not misread. */

export const SESSION_VERSION = 1;

/** Everything the control room needs besides the game itself. Pinned items and hidden desk races persist on their own. */
export type BroadcasterSessionState = {
  view: string;
  live: boolean;
  holdKey: string;
  feed: FeedState;
  nightEvents: NightEvent[];
  readEntries: Record<string, boolean>;
  tracker: EventTracker;
  deskMarks: DeskMarks;
  cue: Cue;
  program: Shot;
  source: 'manual' | 'auto';
  shots: ShotLogEntry[];
  lt: unknown;
  crawlAuto: boolean;
  crawlLines: { id: string; text: string }[];
  bannersWritten: number;
  autoFeed: AutoFeedState;
  aired: string[];
  released: number[];
  /** Primary season: the nights whose card has been run or skipped. */
  releasedNights?: string[];
  tooCloseSeen: string[];
  honored: string[];
};

export type BroadcasterSession = {
  version: number; seed: string; savedAt: number; clock: string; snapshot: GameSnapshot; state: BroadcasterSessionState;
  /** A standalone night's control-room URL (its options), so it reopens as it was. Not set on older sessions. */
  url?: string;
  /** A name given in the save manager. */
  name?: string;
  /** A primary season, for the list's type. */
  primaries?: boolean;
  /** A produced cycle's stage: the cycle it belongs to. Such a session is listed through the cycle's save instead. */
  cycleSeed?: string;
};

const key = (seed: string) => `decision-desk:broadcaster:session:${seed}`;
const storage = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/** Save the session. Returns false (never throws) when storage is missing or full. */
export function saveSession(session: Omit<BroadcasterSession, 'version' | 'savedAt'>, now = Date.now()): boolean {
  const store = storage();
  if (!store) return false;
  try { store.setItem(key(session.seed), JSON.stringify({ ...session, version: SESSION_VERSION, savedAt: now })); return true; }
  catch { return false; }
}

/** The saved session for this seed, or null if there is none or it can't be used. */
export function loadSession(seed: string): BroadcasterSession | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(key(seed));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BroadcasterSession;
    if (parsed?.version !== SESSION_VERSION || parsed.seed !== seed || !parsed.snapshot || !parsed.state) return null;
    return parsed;
  } catch { return null; }
}

export function clearSession(seed: string): void {
  try { storage()?.removeItem(key(seed)); } catch { /* nothing to clear */ }
}
