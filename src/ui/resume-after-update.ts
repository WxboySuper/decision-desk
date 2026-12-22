// Save and resume across an in-app desktop update. The app keeps a small "current activity" record (what the player
// is in and what is needed to reopen it). Before an install, the night is saved and a one-shot flag is set; the next
// launch consumes the flag and reopens that activity. Pure logic with an injected store, so it can be tested without
// a browser or Tauri.
import type { StorageLike } from './desktop-updater';
import { loadSession } from './broadcaster-session';
import type { GameSnapshot } from '../sim/types';

export type Activity =
  /** Solo night, station view, primary or full cycle: reopened from the pre-install save. */
  | { kind: 'desk'; seed: string; playMode: 'turn' | 'live' }
  /** Broadcaster control room: reopened at its URL, with its saved session resumed. */
  | { kind: 'control-room'; seed: string; url: string }
  /** Shared broadcast room: reopened at `?bcast=CODE`, rejoined with the credentials this browser already holds. */
  | { kind: 'broadcast-room'; code: string }
  /** Multiplayer room: rejoined with the saved room session. */
  | { kind: 'room'; code: string; name: string };
export type ActivityKind = Activity['kind'];

/** Storage used here: the updater's key/value shape plus removal. */
export type ResumeStore = StorageLike & { removeItem(key: string): void };

/** This browser's local storage, or null where there is none. */
export function browserResumeStore(): ResumeStore | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export const ACTIVITY_KEY = 'decision-desk:current-activity';
export const RESUME_KEY = 'decision-desk:resume-after-update';
/** The pre-install save of a solo night. A fixed id, so it never piles up in the saves list. */
export const RESUME_SAVE_ID = 'resume-after-update';
const VERSION = 1;

const KINDS: readonly ActivityKind[] = ['desk', 'control-room', 'broadcast-room', 'room'];

function parseActivity(raw: unknown): Activity | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Partial<Activity> & { kind?: unknown };
  if (!KINDS.includes(a.kind as ActivityKind)) return null;
  if (a.kind === 'desk') {
    const b = a as { seed?: unknown; playMode?: unknown };
    return typeof b.seed === 'string' && (b.playMode === 'turn' || b.playMode === 'live') ? { kind: 'desk', seed: b.seed, playMode: b.playMode } : null;
  }
  if (a.kind === 'control-room') {
    const b = a as { seed?: unknown; url?: unknown };
    return typeof b.seed === 'string' && typeof b.url === 'string' ? { kind: 'control-room', seed: b.seed, url: b.url } : null;
  }
  if (a.kind === 'broadcast-room') {
    const b = a as { code?: unknown };
    return typeof b.code === 'string' && b.code ? { kind: 'broadcast-room', code: b.code } : null;
  }
  const b = a as { code?: unknown; name?: unknown };
  return typeof b.code === 'string' && b.code && typeof b.name === 'string' ? { kind: 'room', code: b.code, name: b.name } : null;
}

function read(store: ResumeStore | null, key: string): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** The activity the player is in right now, or null. */
export function loadActivity(store: ResumeStore | null): Activity | null {
  return parseActivity(read(store, ACTIVITY_KEY));
}

/** Records (or replaces) the current activity. Storage failures are harmless: the update just resumes nothing. */
export function recordActivity(activity: Activity, store: ResumeStore | null): void {
  try { store?.setItem(ACTIVITY_KEY, JSON.stringify(activity)); } catch { /* nothing to remember */ }
}

/** Drops the current activity. With a kind, only when it is that kind, so leaving one mode never clears another. */
export function clearActivity(kind: ActivityKind | 'any', store: ResumeStore | null): void {
  try {
    if (kind !== 'any' && loadActivity(store)?.kind !== kind) return;
    store?.removeItem(ACTIVITY_KEY);
  } catch { /* nothing to clear */ }
}

// Savers: the mounted screen that owns an activity registers how to save it right now. Returns true when the save is
// written; false or a throw means the save failed and the install must not go ahead.
export type Saver = () => boolean | Promise<boolean>;
const savers = new Map<ActivityKind, Saver>();

/** Registers the save for an activity kind. The returned function unregisters it (call it on unmount). */
export function registerSaver(kind: ActivityKind, saver: Saver): () => void {
  savers.set(kind, saver);
  return () => { if (savers.get(kind) === saver) savers.delete(kind); };
}

const browserHasSession = (seed: string) => loadSession(seed) !== null;

/** Saves the activity before an install. Every mounted saver for it runs, and all must succeed. A produced cycle is a
 *  cycle activity whose open stage also has a control-room session, so that session is saved with the cycle. With no
 *  saver mounted, the activity is checked against what this browser still holds. Returns false when a save failed. */
export async function saveForUpdate(
  activity: Activity,
  store: ResumeStore | null,
  saver: (kind: string) => Saver | undefined = (kind) => savers.get(kind as ActivityKind),
  hasSession: (seed: string) => boolean = browserHasSession,
): Promise<boolean> {
  const runners = [saver(activity.kind), activity.kind === 'desk' ? saver('control-room') : undefined].filter((run): run is Saver => !!run);
  if (runners.length) {
    for (const run of runners) {
      try { if ((await run()) === false) return false; } catch { return false; }
    }
    return true;
  }
  if (activity.kind === 'desk') { clearActivity('desk', store); return true; } // no night in memory: stale
  // An unmounted control room has nothing to write. Its night, if it has one, is already in the session slot that the
  // restore reads. A control room that never went on air has no session, and the restore reopens it from its URL, so
  // a missing session never blocks the install (#60). The check stays in the signature for callers that pass it.
  if (activity.kind === 'control-room') { void hasSession; return true; }
  return true; // rooms keep their state on the server; only the local session matters
}

export type StageResult = { ok: true } | { ok: false; reason: string };

/** Before an install: saves the current night and sets the one-shot flag. A failed save means: do not install. */
export async function stageResumeAfterUpdate(
  store: ResumeStore | null,
  save: (activity: Activity) => Promise<boolean> = (activity) => saveForUpdate(activity, store),
): Promise<StageResult> {
  const activity = loadActivity(store);
  if (!activity) return { ok: true };
  let saved = false;
  try { saved = await save(activity); } catch { saved = false; }
  if (!saved) return { ok: false, reason: 'Couldn’t save your game first, so the update was not installed. Your progress is unchanged.' };
  const current = loadActivity(store); // a stale activity may have been dropped while saving
  if (!current) return { ok: true };
  try { store?.setItem(RESUME_KEY, JSON.stringify({ version: VERSION, activity: current })); } catch {
    return { ok: false, reason: 'Couldn’t remember where you were, so the update was not installed.' };
  }
  return { ok: true };
}

/** A failed or cancelled install: removes the flag and changes nothing else. */
export function cancelResumeAfterUpdate(store: ResumeStore | null): void {
  try { store?.removeItem(RESUME_KEY); } catch { /* nothing to remove */ }
}

/** On launch: returns the activity to reopen and removes the flag, so it happens once. Null when there is none. */
export function takeResumeAfterUpdate(store: ResumeStore | null): Activity | null {
  const raw = read(store, RESUME_KEY) as { version?: unknown; activity?: unknown } | null;
  cancelResumeAfterUpdate(store);
  if (!raw || raw.version !== VERSION) return null;
  return parseActivity(raw.activity);
}

// Produced stages: after an update restore, the cycle's open stage resumes its own broadcaster session without asking.
// Armed only by that restore (keyed by the cycle's seed) and consumed by the first produced stage that mounts, so a
// normal load of an old cycle never picks up a session.
const armedCycles = new Set<string>();
export function armStageResume(cycleSeed: string): void { armedCycles.add(cycleSeed); }
export function isStageResumeArmed(cycleSeed: string): boolean { return armedCycles.has(cycleSeed); }
export function consumeStageResume(cycleSeed: string): void { armedCycles.delete(cycleSeed); }

/** Whether the control room writes its session now. The timer skips a night that is not on air yet, so a refresh does
 *  not offer to resume it. An update restarts the app, so it always writes: the setup done in prep would be lost. */
export function sessionDue(gameT: number, reason: 'timer' | 'update'): boolean {
  return reason === 'update' || gameT >= 0;
}

/** A session can be used only if it was saved at the same sim minute as the restored cycle's game. */
export function stageSessionAgrees(snapshot: GameSnapshot, gameT: number): boolean {
  const t = (snapshot as { t?: unknown }).t;
  return typeof t === 'number' && t === gameT;
}

/** The control-room URL to reopen, marked so the route resumes its saved session without asking again. */
export function restoreUrl(url: string): string {
  const [path, query = ''] = url.split('?');
  const params = new URLSearchParams(query);
  params.set('resumed', '1');
  return `${path}?${params}`;
}

/** Removes the resume marker from a search string once the route has read it. */
export function stripResumedParam(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (!params.has('resumed')) return search;
  params.delete('resumed');
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Why a desk activity cannot be reopened from its save, or null when it can. The save itself is never deleted. */
export function deskRestoreProblem(activity: Extract<Activity, { kind: 'desk' }>, record: { seed: string } | null): string | null {
  if (!record) return 'Couldn’t reopen your game after the update: its save is missing. Your other saves are kept.';
  if (record.seed !== activity.seed) return 'Couldn’t reopen your game after the update: the saved night is not the one you were playing. Your saves are kept.';
  return null;
}
