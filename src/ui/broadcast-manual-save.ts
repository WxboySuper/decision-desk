// The manual Save in the broadcaster control room. It has its own slot: the autosave is per seed and the pre-install save
// belongs to updates, so neither can overwrite or delete this one. A standalone night reopens at its control-room URL. A
// produced cycle also keeps the whole cycle in the saves store under MANUAL_SAVE_ID (see saves.ts), and the open stage's
// session is restored alongside it. Pure logic with an injected store, so it runs without a browser.
import type { ResumeStore } from './resume-after-update';
import { SESSION_VERSION, saveSession, type BroadcasterSession } from './broadcaster-session';

export const MANUAL_SAVE_KEY = 'decision-desk:broadcast:manual-save';
/** The fixed save id of a produced cycle's manual save. Hidden from the saves list, like the pre-install save. */
export const MANUAL_SAVE_ID = 'broadcast-manual-save';
const VERSION = 1;

/** Where the save reopens: a standalone control room at its URL, or a produced cycle from the saves store. */
export type ManualTarget = { kind: 'control-room'; url: string } | { kind: 'cycle' };
export type ManualSave = { version: number; label: string; target: ManualTarget; session: BroadcasterSession };

export function buildManualSave(input: { label: string; target: ManualTarget; session: BroadcasterSession }): ManualSave {
  return { version: VERSION, label: input.label, target: input.target, session: input.session };
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

/** The save as stored, or null when it is not a whole, current save. Anything else is refused, never misread. */
export function parseManualSave(raw: unknown): ManualSave | null {
  if (!isObject(raw) || raw.version !== VERSION || typeof raw.label !== 'string' || !raw.label) return null;
  const target = raw.target;
  if (!isObject(target)) return null;
  const parsedTarget: ManualTarget | null = target.kind === 'cycle'
    ? { kind: 'cycle' }
    : target.kind === 'control-room' && typeof target.url === 'string' && target.url ? { kind: 'control-room', url: target.url } : null;
  if (!parsedTarget) return null;
  const session = raw.session;
  if (!isObject(session) || session.version !== SESSION_VERSION || typeof session.seed !== 'string' || !session.seed) return null;
  if (typeof session.savedAt !== 'number' || typeof session.clock !== 'string' || !isObject(session.snapshot) || !isObject(session.state)) return null;
  return { version: VERSION, label: raw.label, target: parsedTarget, session: session as unknown as BroadcasterSession };
}

/** The manual save in this browser, or null when there is none or it cannot be read. */
export function loadManualSave(store: ResumeStore | null): ManualSave | null {
  try {
    const raw = store?.getItem(MANUAL_SAVE_KEY);
    return raw ? parseManualSave(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Replaces the manual save. Returns false (never throws) when storage is missing or full. */
export function writeManualSave(save: ManualSave, store: ResumeStore | null): boolean {
  try {
    if (!store) return false;
    store.setItem(MANUAL_SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

/** Forgets the manual save. Nothing else is touched. */
export function clearManualSave(store: ResumeStore | null): void {
  try { store?.removeItem(MANUAL_SAVE_KEY); } catch { /* nothing to clear */ }
}

/** Puts the saved open stage back as this seed's session, at its saved time, so the control room resumes it exactly.
 *  The manual save itself stays where it is. Returns false when the session cannot be written. */
export function restoreStageSession(save: ManualSave): boolean {
  const { seed, clock, snapshot, state, savedAt } = save.session;
  return saveSession({ seed, clock, snapshot, state }, savedAt);
}

/** The start screen's line: what was saved, the clock, and how long ago. */
export function manualSaveLine(save: ManualSave, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - save.session.savedAt) / 60_000));
  return `${save.label} · ${save.session.clock} · saved ${minutes === 0 ? 'just now' : `${minutes} min ago`}`;
}

/** A clock time for the confirmation, such as "10:42 PM". */
export function savedAtText(at: number): string {
  return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
