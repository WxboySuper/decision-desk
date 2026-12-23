import { useSyncExternalStore } from 'react';
import type { Me, SyncSaveMeta } from '../shared/sync';
import { apiUrl } from './desktop';
import { clearDesktopToken, desktopToken } from './desktop-auth';
import { deleteSave, getSave, listSaves, putSave, type SaveMeta, type SaveRecord } from './saves';

/**
 * Optional cross-device sync. Everything here is explicit or slow on purpose: the Worker plan has a
 * monthly request allowance, so there is no polling and no per-turn traffic (see docs/accounts.md).
 */
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
// The website sends its cookie; the desktop app calls the live site with its own session token.
const defaultFetch: Fetcher = (input, init) => {
  if (!publicOriginIsRemote()) return fetch(input, { credentials: 'same-origin', ...init });
  const headers = new Headers(init?.headers);
  const token = desktopToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(apiUrl(input), { ...init, headers, credentials: 'omit' });
};
const publicOriginIsRemote = () => apiUrl('/') !== '/';
let doFetch: Fetcher = defaultFetch;
export function setCloudFetch(next: Fetcher | null) { doFetch = next ?? defaultFetch; }

export class CloudError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
const MESSAGES: Record<string, string> = {
  unauthorized: 'Sign in again to sync.',
  csrf: 'Sync request was refused. Reload the page and try again.',
  invalid: 'The server rejected that save.',
  not_found: 'That cloud save no longer exists.',
  limit: 'Cloud storage is full (20 saves, 10 portraits). Delete one first.',
  quota: 'That save is too large for your cloud storage.',
  rate_limited: 'You have used today’s cloud writes. Try again tomorrow; local saves still work.',
  disabled: 'Cloud sync is switched off right now.',
};
async function fail(response: Response): Promise<never> {
  let code = response.status === 401 ? 'unauthorized' : response.status === 429 ? 'rate_limited' : response.status === 413 ? 'quota' : 'invalid';
  try { const body = await response.json() as { error?: string }; if (body?.error) code = body.error; } catch { /* keep status-derived code */ }
  throw new CloudError(code, MESSAGES[code] ?? `Cloud sync failed (${response.status}).`);
}

const WRITE = { 'X-DD-Sync': '1' };

// ---- who am I (cached; /api/auth/me is cheap and never touches storage) ----
interface State { me: Me | null; loading: boolean }
let state: State = { me: null, loading: false };
const listeners = new Set<() => void>();
const publish = (next: State) => { state = next; listeners.forEach(l => l()); };

export async function refreshMe(): Promise<Me> {
  publish({ ...state, loading: true });
  try {
    const response = await doFetch('/api/auth/me', { cache: 'no-cache' });
    const me = response.ok ? await response.json() as Me : { signedIn: false, available: false };
    publish({ me, loading: false });
    if (me.signedIn) void primePortraits();
    return me;
  } catch {
    const me: Me = { signedIn: false, available: false };
    publish({ me, loading: false });
    return me;
  }
}
export function useMe(): State {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => state, () => state);
}
export const currentMe = () => state.me;
export const signInUrl = (provider: 'github' | 'google') => `/api/auth/login/${provider}`;
export async function signOut(): Promise<void> {
  if (desktopToken()) clearDesktopToken();
  else await doFetch('/api/auth/logout', { method: 'POST', headers: WRITE });
  etags.clear();
  publish({ me: { signedIn: false, available: true }, loading: false });
}
export async function deleteAccount(): Promise<void> {
  const response = await doFetch('/api/sync/account', { method: 'DELETE', headers: WRITE });
  if (!response.ok && response.status !== 204) await fail(response);
  etags.clear();
  clearDesktopToken();
  publish({ me: { signedIn: false, available: true }, loading: false });
}

// ---- saves ----
const etags = new Map<string, string>();
let cachedList: SyncSaveMeta[] = [];
export async function cloudList(): Promise<SyncSaveMeta[]> {
  const previous = etags.get('saves');
  const response = await doFetch('/api/sync/saves', previous ? { headers: { 'If-None-Match': previous } } : undefined);
  if (response.status === 304) return cachedList;
  if (!response.ok) await fail(response);
  const next = await response.json() as SyncSaveMeta[];
  const tag = response.headers.get('ETag');
  if (tag) etags.set('saves', tag);
  cachedList = next;
  return next;
}
export async function cloudPush(record: SaveRecord): Promise<void> {
  const response = await doFetch(`/api/sync/saves/${encodeURIComponent(record.id)}`, { method: 'PUT', headers: { ...WRITE, 'content-type': 'application/json' }, body: JSON.stringify(record) });
  if (!response.ok && response.status !== 204) await fail(response);
  etags.delete('saves');
}
export async function cloudPull(id: string): Promise<SaveRecord> {
  const response = await doFetch(`/api/sync/saves/${encodeURIComponent(id)}`);
  if (!response.ok) await fail(response);
  return await response.json() as SaveRecord;
}
export async function cloudDelete(id: string): Promise<void> {
  const response = await doFetch(`/api/sync/saves/${encodeURIComponent(id)}`, { method: 'DELETE', headers: WRITE });
  if (!response.ok && response.status !== 204) await fail(response);
  etags.delete('saves');
}

export type SyncPlan = { push: string[]; pull: string[] };
/** Newest copy wins; identical timestamps are left alone. Pure, so it is easy to test. */
export function planSync(local: Pick<SaveMeta, 'id' | 'savedAt'>[], cloud: Pick<SyncSaveMeta, 'id' | 'savedAt'>[]): SyncPlan {
  const remote = new Map(cloud.map(s => [s.id, s.savedAt]));
  const mine = new Map(local.map(s => [s.id, s.savedAt]));
  const push = local.filter(s => !remote.has(s.id) || s.savedAt > remote.get(s.id)!).map(s => s.id);
  const pull = cloud.filter(s => !mine.has(s.id) || s.savedAt > mine.get(s.id)!).map(s => s.id);
  return { push, pull };
}
export interface SyncResult { pushed: number; pulled: number; error?: string }
/** Two-way merge of saved nights. Stops at the first server refusal and reports what already went through. */
export async function syncSaves(): Promise<SyncResult> {
  const result: SyncResult = { pushed: 0, pulled: 0 };
  try {
    const plan = planSync(await listSaves(), await cloudList());
    for (const id of plan.pull) { await putSave(await cloudPull(id)); result.pulled++; }
    for (const id of plan.push) {
      const record = await getSave(id);
      if (record) { await cloudPush(record); result.pushed++; }
    }
  } catch (error) {
    result.error = (error as Error).message;
  }
  return result;
}
export async function removeEverywhere(id: string): Promise<void> {
  await deleteSave(id);
  if (currentMe()?.signedIn) await cloudDelete(id).catch(() => { /* already gone */ });
}

// ---- autosave: slow, only when something changed ----
export const AUTOSYNC_INTERVAL_MS = 15 * 60_000;
let lastAutoPush = new Map<string, number>();
export async function maybePushAutosave(record: SaveRecord, now = Date.now(), min = AUTOSYNC_INTERVAL_MS): Promise<boolean> {
  if (!currentMe()?.signedIn) return false;
  const last = lastAutoPush.get(record.id) ?? 0;
  if (now - last < min) return false;
  lastAutoPush.set(record.id, now);
  try { await cloudPush(record); return true; } catch { return false; }
}
export const __resetCloudForTests = () => { etags.clear(); cachedList = []; lastAutoPush = new Map(); publish({ me: null, loading: false }); };

// ---- portraits (the displayed image only, shrunk to fit the server cap) ----
import { listPortraitKeys, loadPortraitAssetByKey, setPortraitFallback, type PortraitAsset } from './portrait-store';
import type { SyncPortraitMeta } from '../shared/sync';

export async function portraitHash(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
}
const PORTRAIT_LIMIT = 300_000;
async function shrink(blob: Blob): Promise<string | null> {
  if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') return null;
  const bitmap = await createImageBitmap(blob);
  for (const side of [512, 384, 256]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.55]) {
      const url = canvas.toDataURL('image/webp', quality);
      if (url.startsWith('data:image/webp') && url.length <= PORTRAIT_LIMIT) return url;
    }
  }
  return null;
}
const dataUrlToBlob = async (url: string) => (await fetch(url)).blob();

let cloudPortraits = new Set<string>();
let portraitTag: string | undefined;
let portraitCache: SyncPortraitMeta[] = [];
export async function cloudPortraitList(): Promise<SyncPortraitMeta[]> {
  const response = await doFetch('/api/sync/portraits', portraitTag ? { headers: { 'If-None-Match': portraitTag } } : undefined);
  if (response.status === 304) return portraitCache;
  if (!response.ok) await fail(response);
  portraitCache = await response.json() as SyncPortraitMeta[];
  portraitTag = response.headers.get('ETag') ?? undefined;
  cloudPortraits = new Set(portraitCache.map(p => p.key));
  return portraitCache;
}
async function fetchCloudPortrait(key: string): Promise<PortraitAsset | null> {
  if (!currentMe()?.signedIn || !cloudPortraits.has(await portraitHash(key))) return null;
  const response = await doFetch(`/api/sync/portraits/${await portraitHash(key)}`);
  if (!response.ok) return null;
  return { original: await dataUrlToBlob(await response.text()), selection: 'original' };
}
/** One list request after sign-in; images are fetched later, only for a portrait this device is missing. */
export async function primePortraits(): Promise<void> {
  setPortraitFallback(fetchCloudPortrait);
  try { await cloudPortraitList(); } catch { /* sync is optional */ }
}
export async function syncPortraits(): Promise<{ pushed: number; error?: string }> {
  const out = { pushed: 0 } as { pushed: number; error?: string };
  try {
    setPortraitFallback(fetchCloudPortrait);
    const have = new Set((await cloudPortraitList()).map(p => p.key));
    for (const key of await listPortraitKeys()) {
      const hash = await portraitHash(key);
      if (have.has(hash)) continue;
      const asset = await loadPortraitAssetByKey(key);
      const blob = asset ? (asset.selection === 'cutout' && asset.cutout ? asset.cutout : asset.original) : null;
      const url = blob ? await shrink(blob) : null;
      if (!url) continue;
      const response = await doFetch(`/api/sync/portraits/${hash}`, { method: 'PUT', headers: { ...WRITE, 'content-type': 'text/plain' }, body: url });
      if (!response.ok && response.status !== 204) await fail(response);
      have.add(hash); out.pushed++;
    }
    portraitTag = undefined;
  } catch (error) { out.error = (error as Error).message; }
  return out;
}
