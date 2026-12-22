import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { Candidate } from '../sim/types';

export type PortraitAsset = { original: Blob; cutout?: Blob; selection: 'original' | 'cutout' };
type Person = Pick<Candidate, 'party' | 'name'>;
type Persistence = { read(key: string): Promise<PortraitAsset | null>; write(key: string, asset: PortraitAsset): Promise<void> };
type Entry = { source: string; asset: PortraitAsset | null; loaded: boolean; revision: number; pending?: Promise<void>; legacyPending?: Promise<PortraitAsset | null> };
type StoreOptions = {
  /** Optional second place to look when nothing is stored locally (cross-device sync). */
  fallback?: (key: string) => Promise<PortraitAsset | null>;
  persistence: Persistence;
  legacySource(key: string): string;
  removeLegacy(key: string): void;
  fetchLegacy(source: string): Promise<Blob>;
  createURL(blob: Blob): string;
  revokeURL(source: string): void;
};

export const portraitKey = (candidate: Person) => `decision-desk:portrait:${candidate.party}:${candidate.name}`;

function checkedAsset(value: unknown): PortraitAsset | null {
  if (!value || typeof value !== 'object') return null;
  const asset = value as PortraitAsset;
  if (!(asset.original instanceof Blob) || !asset.original.size) return null;
  const cutout = asset.cutout instanceof Blob && asset.cutout.size ? asset.cutout : undefined;
  return { original: asset.original, cutout, selection: asset.selection === 'cutout' && cutout ? 'cutout' : 'original' };
}

/** Shared image state, independent of game saves and simulation data. */
export class PortraitStore {
  private entries = new Map<string, Entry>();
  private listeners = new Map<string, Set<() => void>>();
  private writes = new Map<string, Promise<boolean>>();
  constructor(private options: StoreOptions) {}

  private entry(key: string): Entry {
    let entry = this.entries.get(key);
    if (!entry) {
      let source = '';
      try { source = this.options.legacySource(key); } catch { /* Storage can be denied. */ }
      entry = { source, asset: null, loaded: false, revision: 0 };
      this.entries.set(key, entry);
    }
    return entry;
  }

  getSource = (key: string) => this.entry(key).source;

  subscribe(key: string, listener: () => void) {
    let listeners = this.listeners.get(key);
    if (!listeners) this.listeners.set(key, listeners = new Set());
    listeners.add(listener);
    return () => { listeners!.delete(listener); if (!listeners!.size) this.listeners.delete(key); };
  }

  private publish(key: string, entry: Entry, asset: PortraitAsset) {
    const previous = entry.source;
    entry.asset = asset;
    entry.source = this.options.createURL(asset.selection === 'cutout' ? asset.cutout! : asset.original);
    this.listeners.get(key)?.forEach(listener => listener());
    if (previous.startsWith('blob:') && previous !== entry.source) {
      // An already-mounted portrait or in-flight image decode may still hold this URL
      // until React commits the replacement. Never revoke it in the publishing turn.
      const timer = setTimeout(() => this.options.revokeURL(previous), 30_000);
      (timer as unknown as { unref?: () => void }).unref?.();
    }
  }

  private load(key: string): Promise<void> {
    const entry = this.entry(key);
    if (entry.loaded) return Promise.resolve();
    if (entry.pending) return entry.pending;
    const revision = entry.revision;
    entry.pending = this.options.persistence.read(key).then(async value => {
      if (entry.revision !== revision) return;
      let asset = checkedAsset(value);
      if (!asset && this.options.fallback) {
        asset = checkedAsset(await this.options.fallback(key).catch(() => null));
        if (asset && entry.revision === revision) this.options.persistence.write(key, asset).catch(() => { /* shown anyway; cached next time */ });
      }
      if (entry.revision !== revision) return;
      if (asset) this.publish(key, entry, asset);
    }).catch(() => { /* Keep the legacy portrait if IndexedDB is unavailable. */ }).finally(() => {
      if (entry.revision === revision) entry.loaded = true;
      entry.pending = undefined;
    });
    return entry.pending;
  }

  async loadSource(key: string): Promise<string> {
    await this.load(key);
    return this.entry(key).source;
  }

  async loadAsset(key: string): Promise<PortraitAsset | null> {
    await this.load(key);
    const entry = this.entry(key);
    if (entry.asset || !entry.source) return entry.asset;
    if (entry.legacyPending) return entry.legacyPending;
    const revision = entry.revision;
    entry.legacyPending = this.options.fetchLegacy(entry.source).then(original => {
      if (entry.revision !== revision) return entry.asset;
      const asset = checkedAsset({ original, selection: 'original' });
      if (asset) entry.asset = asset;
      return asset;
    }).catch(() => null).finally(() => { entry.legacyPending = undefined; });
    return entry.legacyPending;
  }

  async save(key: string, value: PortraitAsset): Promise<{ persistent: boolean }> {
    const asset = checkedAsset(value);
    if (!asset) throw new Error('Choose a valid portrait image.');
    const entry = this.entry(key);
    entry.revision++;
    entry.loaded = true;
    this.publish(key, entry, asset);
    // Serialize saves for each person. A slow first write must not overwrite a
    // newer choice after the editor has already shown that newer portrait.
    const previous = this.writes.get(key);
    const write = (previous ?? Promise.resolve(true)).then(async () => {
      try {
        await this.options.persistence.write(key, asset);
        try { this.options.removeLegacy(key); } catch { /* DB is authoritative now. */ }
        return true;
      } catch { return false; }
    });
    this.writes.set(key, write);
    const persistent = await write;
    if (this.writes.get(key) === write) this.writes.delete(key);
    return { persistent };
  }
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Portrait storage unavailable')); return; }
    const request = indexedDB.open('decision-desk-portraits', 1);
    let finished = false;
    const fail = () => { if (finished) return; finished = true; clearTimeout(timer); reject(new Error('Portrait storage unavailable')); };
    const timer = setTimeout(fail, 4000);
    request.onupgradeneeded = () => { request.result.createObjectStore('portraits'); };
    request.onerror = fail;
    request.onblocked = fail;
    request.onsuccess = () => {
      if (finished) { request.result.close(); return; }
      finished = true; clearTimeout(timer);
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('portraits', mode);
    const request = operation(tx.objectStore('portraits'));
    const timer = setTimeout(() => { try { tx.abort(); } catch {} reject(new Error('Portrait storage timed out')); }, 4000);
    tx.oncomplete = () => { clearTimeout(timer); resolve(request.result); };
    tx.onabort = tx.onerror = () => { clearTimeout(timer); reject(tx.error ?? new Error('Portrait storage unavailable')); };
  });
}

let cloudFallback: ((key: string) => Promise<PortraitAsset | null>) | undefined;
/** Cross-device sync registers a lookup that runs only when a portrait is missing on this device. */
export function setPortraitFallback(fn: ((key: string) => Promise<PortraitAsset | null>) | undefined) { cloudFallback = fn; }

const store = new PortraitStore({
  fallback: key => cloudFallback ? cloudFallback(key) : Promise.resolve(null),
  persistence: {
    read: async key => checkedAsset(await transaction('readonly', objectStore => objectStore.get(key))),
    write: async (key, asset) => { await transaction('readwrite', objectStore => objectStore.put(asset, key)); },
  },
  legacySource: key => typeof localStorage === 'undefined' ? '' : localStorage.getItem(key) || '',
  removeLegacy: key => { if (typeof localStorage !== 'undefined') localStorage.removeItem(key); },
  fetchLegacy: async source => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(source, { signal: controller.signal });
      if (!response.ok) throw new Error('Portrait unavailable');
      return await response.blob();
    } finally { clearTimeout(timer); }
  },
  createURL: blob => URL.createObjectURL(blob),
  revokeURL: source => URL.revokeObjectURL(source),
});

export function usePortraitSource(candidate: Person): string {
  const key = portraitKey(candidate);
  const subscribe = useCallback((listener: () => void) => store.subscribe(key, listener), [key]);
  const snapshot = useCallback(() => store.getSource(key), [key]);
  const source = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { void store.loadSource(key); }, [key]);
  return source;
}

export const loadPortraitSource = (candidate: Person) => store.loadSource(portraitKey(candidate));
export const loadPortraitAsset = (candidate: Person) => store.loadAsset(portraitKey(candidate));
export const savePortraitAsset = (candidate: Person, asset: PortraitAsset) => store.save(portraitKey(candidate), asset);

export async function listPortraitKeys(): Promise<string[]> {
  const keys = await transaction('readonly', objectStore => objectStore.getAllKeys());
  return keys.filter((k): k is string => typeof k === 'string');
}
export const loadPortraitAssetByKey = (key: string) => store.loadAsset(key);
