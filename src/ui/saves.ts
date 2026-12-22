import type { Game } from '../sim/engine';
import type { CycleGame } from '../sim/cycle-game';
import type { GameSnapshot, SetupOptions } from '../sim/types';
import type { BroadcasterSessionState } from './broadcaster-session';
import { fmtClock } from './format';
import { RESUME_SAVE_ID } from './resume-after-update';

export interface SaveMeta {
  id: string;
  name: string;
  savedAt: number;
  auto: boolean;
  clock: string;
  turn: number | null;
  points: number;
  calls: number;
  mode: 'live' | 'turn';
  seed: string;
  /** Everything needed to regenerate the (deterministic) scenario this save belongs to. */
  setup: SetupOptions;
  /** A full election cycle save: `snapshot` is a CycleSnapshot, not a single game's snapshot. */
  cycle?: boolean;
  /** A broadcaster night (standalone or a produced cycle): what the control room needs to reopen it as it was. */
  broadcast?: BroadcastMeta;
}
/** What a broadcaster save adds: the control-room state, and where it reopens. */
export interface BroadcastMeta {
  state: BroadcasterSessionState;
  /** A standalone night reopens at this control-room URL (its options), without the resume marker. */
  url?: string;
  /** A produced cycle: the open stage's seed and clock. Its game is `SaveRecord.stage`. */
  stage?: { seed: string; clock: string; label: string };
  /** A primary season (the type column), otherwise election night. */
  primaries: boolean;
}
export interface SaveRecord extends SaveMeta {
  snapshot: GameSnapshot;
  /** The open stage's game of a produced cycle save (a cycle's `snapshot` is the whole cycle). */
  stage?: GameSnapshot;
}

const DB = 'decision-desk';
const META = 'meta';
const SNAP = 'snapshots';
const stageKey = (id: string) => `${id}#stage`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(META, { keyPath: 'id' });
      db.createObjectStore(SNAP);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const get = <T,>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export function setupOf(game: Game): SetupOptions {
  const sc = game.scenario;
  return {
    seed: sc.seed,
    generationVersion: sc.generationVersion ?? 1,
    houseGeographyVersion: sc.houseGeographyVersion ?? 1,
    // A Random choice is saved as Random, so the save reloads the same night and still hides it.
    ...(sc.randomized?.difficulty ? { difficulty: 'random' as const } : sc.difficulty && sc.difficulty !== 'normal' ? { difficulty: sc.difficulty } : {}),
    ...(sc.presidentialCandidates ? { presidentialCandidates: sc.presidentialCandidates } : {}),
    ...(sc.observer ? { observer: { station: { ...sc.observer.station }, reckless: sc.randomized?.desk ? 'random' as const : sc.observer.reckless } } : {}),
    ...(sc.primary ? { primary: { ...sc.primary.config, candidates: [...sc.primary.config.candidates] } } : {}),
    modes: sc.modes,
    network: sc.network,
    assist: sc.assist,
    playMode: sc.playMode,
    turnMinutes: sc.turnMinutes,
    humanRivals: sc.rivals.filter((r) => r.human).map((r) => r.name),
    aiRivalCount: sc.rivals.filter((r) => !r.human).length,
  };
}

const cycleOwner = new WeakMap<Game, CycleGame>();
/** Registers a cycle's games so every existing save path (autosave, quick save, dialog) writes a whole-cycle save. */
export function adoptCycle(cycle: CycleGame) {
  cycleOwner.set(cycle.primary, cycle);
  if (cycle.general) cycleOwner.set(cycle.general, cycle);
}
const CYCLE_STAGE: Record<string, string> = { primaries: 'Primaries', convention: 'Conventions', recap: 'Recap', general: 'Election night', done: 'Complete' };

export function makeRecord(game: Game, name: string, auto = false, id?: string): SaveRecord {
  const cycle = cycleOwner.get(game);
  if (cycle) {
    const score = cycle.score();
    const clock = new Date(Date.parse(cycle.season.primary!.startDate) + cycle.primary.t * 60_000).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
    return {
      id: id ?? `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name, savedAt: Date.now(), auto,
      clock: `${CYCLE_STAGE[cycle.stage] ?? cycle.stage}${cycle.stage === 'primaries' ? ' · ' + clock : ''}`,
      turn: cycle.season.playMode === 'turn' ? game.turn : null,
      points: Math.round(score.total), calls: game.calls.size + (cycle.general && game !== cycle.general ? cycle.general.calls.size : 0) + (cycle.general && game === cycle.general ? cycle.primary.calls.size : 0),
      mode: cycle.season.playMode, seed: cycle.setup.seed, setup: cycle.setup, cycle: true,
      snapshot: cycle.snapshot() as unknown as GameSnapshot,
    };
  }
  const s = game.score();
  return {
    id: id ?? `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    savedAt: Date.now(),
    auto,
    clock: game.scenario.primary ? new Date(Date.parse(game.scenario.primary.startDate) + game.t * 60_000).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : fmtClock(game.t, game.scenario.env.year),
    turn: game.scenario.playMode === 'turn' ? game.turn : null,
    points: Math.round(s.points),
    calls: game.calls.size,
    mode: game.scenario.playMode,
    seed: game.scenario.seed,
    setup: setupOf(game),
    snapshot: game.snapshot(),
  };
}

export async function putSave(rec: SaveRecord): Promise<void> {
  const db = await open();
  const tx = db.transaction([META, SNAP], 'readwrite');
  const { snapshot, stage, ...meta } = rec;
  tx.objectStore(META).put(meta);
  tx.objectStore(SNAP).put(snapshot, rec.id);
  if (stage) tx.objectStore(SNAP).put(stage, stageKey(rec.id));
  else tx.objectStore(SNAP).delete(stageKey(rec.id));
  await done(tx);
  db.close();
}

/** The pre-install save is an internal slot, not a save the player made. Broadcast saves are listed like any other. */
export function isInternalSave(id: string): boolean {
  return id === RESUME_SAVE_ID;
}

export async function listSaves(): Promise<SaveMeta[]> {
  const db = await open();
  const all = await get(db.transaction(META).objectStore(META).getAll() as IDBRequest<SaveMeta[]>);
  db.close();
  return all.filter((m) => !isInternalSave(m.id)).sort((a, b) => b.savedAt - a.savedAt);
}

export async function getSave(id: string): Promise<SaveRecord | null> {
  const db = await open();
  const tx = db.transaction([META, SNAP]);
  const [meta, snapshot, stage] = await Promise.all([
    get(tx.objectStore(META).get(id) as IDBRequest<SaveMeta | undefined>),
    get(tx.objectStore(SNAP).get(id) as IDBRequest<GameSnapshot | undefined>),
    get(tx.objectStore(SNAP).get(stageKey(id)) as IDBRequest<GameSnapshot | undefined>),
  ]);
  db.close();
  if (!meta || !snapshot) return null;
  return stage ? { ...meta, snapshot, stage } : { ...meta, snapshot };
}

export async function deleteSave(id: string): Promise<void> {
  const db = await open();
  const tx = db.transaction([META, SNAP], 'readwrite');
  tx.objectStore(META).delete(id);
  tx.objectStore(SNAP).delete(id);
  tx.objectStore(SNAP).delete(stageKey(id));
  await done(tx);
  db.close();
}

/** Renames a save in place. The snapshot is not read or rewritten. */
export async function renameSave(id: string, name: string): Promise<void> {
  const db = await open();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const req = store.get(id);
  req.onsuccess = () => { if (req.result) store.put({ ...(req.result as SaveMeta), name }); };
  await done(tx);
  db.close();
}

export function downloadSave(rec: SaveRecord) {
  const blob = new Blob([JSON.stringify({ app: 'decision-desk', version: 1, ...rec })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `decision-desk-${rec.seed}-${rec.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function readSaveFile(file: File): Promise<SaveRecord> {
  const j = JSON.parse(await file.text());
  if (j?.app !== 'decision-desk' || !j.snapshot || !j.setup) throw new Error('That file is not a Decision Desk save.');
  const { app: _a, version: _v, ...rec } = j;
  return { ...(rec as SaveRecord), id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, auto: false };
}
