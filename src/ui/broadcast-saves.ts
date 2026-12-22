// The broadcaster's saves: the named save of a night, the autosaves, the archives that keep a replaced autosave, and the
// rows the save manager shows for broadcaster sessions. Pure logic over an injected store (the browser's localStorage in
// the app), so it runs without a browser. The IndexedDB side is in broadcast-resume.ts.
import type { GameSnapshot, SetupOptions } from '../sim/types';
import { SESSION_VERSION, clearSession, saveSession, type BroadcasterSession } from './broadcaster-session';
import { clearActivity, loadActivity, type ResumeStore } from './resume-after-update';
import type { BroadcastMeta, SaveRecord } from './saves';

/** Broadcaster sessions are stored one per seed under this prefix. */
export const SESSION_PREFIX = 'decision-desk:broadcaster:session:';

/** The one named save of a night. Save overwrites it. Ids are stable, so a night never gets two of them. */
export const namedSaveId = (seed: string) => `broadcast-${seed}`;
/** A named save made with "Save as new copy": its own id, so the night's named save is left alone. */
export const newNamedSaveId = (seed: string, now: number) => `broadcast-${seed}-${now.toString(36)}`;
/** The autosave of a produced cycle: one entry, replaced as its stages change. */
export const autoCycleId = (cycleSeed: string) => `auto-cycle-${cycleSeed}`;
/** An autosave kept aside before a save is restored over it, so the newer progress is never lost. */
export const archiveSaveId = (seed: string, savedAt: number) => `archive-${seed}-${savedAt.toString(36)}`;

/** The name a save gets when it is first made: its stage and its clock. */
export function defaultBroadcastName(input: { stage: string; clock: string; cycle: boolean }): string {
  return input.cycle ? `Full cycle · ${input.stage} · ${input.clock}` : `${input.stage} · ${input.clock}`;
}

/** The type column of the save manager. */
export function broadcastTypeLabel(meta: { broadcast?: BroadcastMeta; cycle?: boolean }): string {
  const b = meta.broadcast;
  if (!b) return 'Solo desk';
  if (meta.cycle || b.stage) return `Full cycle · ${b.stage?.label ?? (b.primaries ? 'Primaries' : 'Election night')}`;
  return `Broadcast · ${b.primaries ? 'Primaries' : 'Election night'}`;
}

/** A placeholder setup for a broadcaster save. It reopens from its control-room URL, never from its setup. */
export function placeholderSetup(seed: string): SetupOptions {
  return {
    seed, generationVersion: 1, houseGeographyVersion: 3, network: 'Decision Desk', assist: 'analyst', playMode: 'live',
    modes: { pres: true, sen: true, gov: true, hou: true },
  } as unknown as SetupOptions;
}

/** A standalone session as a save record: the autosave becomes an entry in the list. */
export function sessionAsRecord(session: BroadcasterSession, id: string, name: string, auto: boolean): SaveRecord {
  return {
    id, name, savedAt: session.savedAt, auto, clock: session.clock, turn: null, points: 0, calls: 0, mode: 'live',
    seed: session.seed, setup: placeholderSetup(session.seed), snapshot: session.snapshot,
    broadcast: { state: session.state, ...(session.url ? { url: session.url } : {}), primaries: !!session.primaries },
  };
}

/** A save record with its broadcaster meta (and, for a cycle, the stage game) added. */
export function buildBroadcastRecord(base: SaveRecord, broadcast: BroadcastMeta, stage?: GameSnapshot): SaveRecord {
  return stage ? { ...base, broadcast, stage } : { ...base, broadcast };
}

/** The broadcaster session a save resumes into: a standalone night, or a produced cycle's open stage. Null for a save
 *  that is not a broadcast. */
export function workingSessionFor(rec: SaveRecord): BroadcasterSession | null {
  const b = rec.broadcast;
  if (!b) return null;
  if (rec.cycle) {
    if (!b.stage || !rec.stage) return null;
    return { version: SESSION_VERSION, seed: b.stage.seed, savedAt: rec.savedAt, clock: b.stage.clock, snapshot: rec.stage, state: b.state, primaries: b.primaries, cycleSeed: rec.seed };
  }
  return { version: SESSION_VERSION, seed: rec.seed, savedAt: rec.savedAt, clock: rec.clock, snapshot: rec.snapshot, state: b.state, ...(b.url ? { url: b.url } : {}), primaries: b.primaries };
}

export type SessionRow = { seed: string; name: string; savedAt: number; clock: string; url?: string; primaries: boolean };

/** Every standalone broadcaster session in this browser, newest first. A produced cycle's stage session is left out:
 *  the cycle's own save lists it. */
export function sessionRows(store: ResumeStore & { keys(): string[] }): SessionRow[] {
  const rows: SessionRow[] = [];
  for (const key of store.keys()) {
    if (!key.startsWith(SESSION_PREFIX)) continue;
    try {
      const parsed = JSON.parse(store.getItem(key) ?? 'null') as BroadcasterSession | null;
      if (!parsed || parsed.version !== SESSION_VERSION || parsed.seed !== key.slice(SESSION_PREFIX.length) || parsed.cycleSeed) continue;
      const primaries = !!parsed.primaries;
      rows.push({
        seed: parsed.seed,
        name: parsed.name?.trim() || `Autosave · ${primaries ? 'Primaries' : 'Election night'}`,
        savedAt: parsed.savedAt, clock: parsed.clock, primaries,
        ...(parsed.url ? { url: parsed.url } : {}),
      });
    } catch { /* a damaged session is not listed */ }
  }
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}

/** Gives a session its name in the list. False when there is no such session. */
export function renameSessionIn(store: ResumeStore | null, seed: string, name: string): boolean {
  try {
    const raw = store?.getItem(SESSION_PREFIX + seed);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as BroadcasterSession;
    store?.setItem(SESSION_PREFIX + seed, JSON.stringify({ ...parsed, name: name.trim() }));
    return true;
  } catch {
    return false;
  }
}

/** Leaving the control room keeps its night. Only its open-activity pointer is dropped, and only if it is this night's. */
export function leaveControlRoom(seed: string, store: ResumeStore | null): void {
  const activity = loadActivity(store);
  if (activity?.kind === 'control-room' && activity.seed === seed) clearActivity('control-room', store);
}

/** Start over is the explicit way to remove a control room's night: its session and its open-activity pointer. */
export function startOverControlRoom(seed: string, store: ResumeStore | null): void {
  clearSession(seed);
  leaveControlRoom(seed, store);
}

/** The line a save or session shows for its age. */
export function savedAgo(savedAt: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - savedAt) / 60_000));
  return minutes === 0 ? 'just now' : `${minutes} min ago`;
}

/** A clock time for a confirmation, such as "10:42 PM". */
export function savedAtText(at: number): string {
  return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** Writes a session the save manager resumes, keeping its saved time. The control room reads it on the next load. */
export function writeSessionFrom(session: BroadcasterSession): boolean {
  return saveSession({
    seed: session.seed, clock: session.clock, snapshot: session.snapshot, state: session.state,
    ...(session.url ? { url: session.url } : {}), ...(session.primaries !== undefined ? { primaries: session.primaries } : {}),
    ...(session.cycleSeed ? { cycleSeed: session.cycleSeed } : {}),
  }, session.savedAt);
}
