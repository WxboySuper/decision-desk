// Resuming a broadcaster save, and the start screen's pick of the latest one. The IndexedDB side of broadcast-saves.ts.
// Resuming never overwrites progress that is newer than the save: the night's current autosave is kept as an archive
// before the save takes its place.
import { loadSession } from './broadcaster-session';
import { archiveSaveId, autoCycleId, broadcastTypeLabel, sessionAsRecord, sessionRows, workingSessionFor, writeSessionFrom } from './broadcast-saves';
import { armStageResume, browserResumeStore, consumeStageResume, restoreUrl, type ResumeStore } from './resume-after-update';
import { getSave, listSaves, putSave, type SaveRecord } from './saves';

const PENDING_KEY = 'decision-desk:pending-resume';

/** Resumes a broadcaster save. Returns the message to show, or null once the page is leaving for the control room (a
 *  produced cycle is loaded in place by `loadCycle`, the app's own loader). */
export async function resumeBroadcastRecord(rec: SaveRecord, loadCycle: (rec: SaveRecord) => boolean): Promise<string | null> {
  const working = workingSessionFor(rec);
  if (!working) return 'That save is not a broadcast.';
  const storageFull = 'Couldn’t reopen your broadcast: this browser’s storage is full or blocked. Nothing was changed.';
  if (!rec.cycle) {
    // A standalone night: its current autosave is archived first, unless it is the very save being resumed.
    const current = loadSession(rec.seed);
    if (current && current.savedAt !== rec.savedAt) await putSave(sessionAsRecord(current, archiveSaveId(rec.seed, current.savedAt), 'Autosave before resume', true));
    if (!writeSessionFrom(working)) return storageFull;
    location.assign(restoreUrl(working.url ?? `${location.pathname}?broadcaster=${rec.seed}`));
    return null;
  }
  // A produced cycle: the cycle's autosave is archived first, then the cycle loads and its open stage resumes its own
  // session, as after an update.
  const autoId = autoCycleId(rec.seed);
  if (rec.id !== autoId) {
    const current = await getSave(autoId);
    if (current) await putSave({ ...current, id: archiveSaveId(rec.seed, current.savedAt), name: 'Autosave before resume', auto: true });
  }
  if (!writeSessionFrom(working)) return storageFull;
  armStageResume(rec.seed);
  if (!loadCycle(rec)) {
    consumeStageResume(rec.seed);
    return 'Couldn’t reopen your broadcast: the saved cycle could not be loaded. It is kept.';
  }
  return null;
}

/** Asks the start screen to resume a save. The control room uses it to leave for a produced cycle, which only the start
 *  screen can load. */
export function setPendingResume(id: string): void {
  try { browserResumeStore()?.setItem(PENDING_KEY, id); } catch { /* nothing to remember */ }
}

/** Reads and removes the pending resume, so it happens once. */
export function takePendingResume(): string | null {
  const store = browserResumeStore();
  try {
    const id = store?.getItem(PENDING_KEY) ?? null;
    store?.removeItem(PENDING_KEY);
    return id;
  } catch {
    return null;
  }
}

/** This browser's localStorage, with its keys listed (sessions are found by prefix). Null where there is none. */
export function browserSessionStore(): (ResumeStore & { keys(): string[] }) | null {
  const store = browserResumeStore();
  if (!store) return null;
  return { getItem: (k) => store.getItem(k), setItem: (k, v) => store.setItem(k, v), removeItem: (k) => store.removeItem(k), keys: () => { try { return Object.keys(localStorage); } catch { return []; } } };
}

export type LatestBroadcast = { id?: string; url?: string; seed: string; label: string; clock: string; savedAt: number };

/** The most recently saved broadcast in this browser: a save from the list, or a session. Null when there is none. */
export async function latestBroadcast(): Promise<LatestBroadcast | null> {
  const candidates: LatestBroadcast[] = [];
  try {
    for (const meta of await listSaves()) {
      if (meta.broadcast) candidates.push({ id: meta.id, seed: meta.seed, label: broadcastTypeLabel(meta), clock: meta.clock, savedAt: meta.savedAt });
    }
  } catch { /* no saves database: only sessions can be offered */ }
  const store = browserSessionStore();
  if (store) {
    for (const row of sessionRows(store)) {
      candidates.push({ url: row.url, seed: row.seed, label: `Broadcast · ${row.primaries ? 'Primaries' : 'Election night'}`, clock: row.clock, savedAt: row.savedAt });
    }
  }
  return candidates.sort((a, b) => b.savedAt - a.savedAt)[0] ?? null;
}
