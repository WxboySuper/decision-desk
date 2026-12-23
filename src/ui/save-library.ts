// The save manager's model: one list from the saves on this device, the broadcaster sessions and the account, what each
// one holds, search and sort, copies, and export/import files. Pure logic, so it runs without a browser. Nothing here
// writes to or deletes from storage.
import type { SetupOptions } from '../sim/types';
import type { SyncSaveMeta } from '../shared/sync';
import { broadcastTypeLabel, type SessionRow } from './broadcast-saves';
import type { BroadcastMeta, SaveMeta, SaveRecord } from './saves';

export type SaveKind = 'night' | 'primary' | 'cycle' | 'broadcast';
/** Where a save is kept. `differs`: on this device and in the account, but the two copies are not the same. */
export type SaveWhere = 'device' | 'synced' | 'account' | 'differs';
export type SaveSort = 'newest' | 'oldest' | 'name' | 'points';
export type PlaceFilter = 'all' | 'device' | 'account';

export interface SaveEntry {
  key: string;
  /** The id in the saves store and the account. A broadcaster session has none. */
  id?: string;
  name: string;
  seed: string;
  clock: string;
  savedAt: number;
  auto: boolean;
  kind: SaveKind;
  /** What is in it, in words. */
  contents: string;
  /** Null for broadcasts, which keep no score. */
  points: number | null;
  calls: number | null;
  where: SaveWhere;
  /** When the account copy was saved. */
  accountSavedAt?: number;
  session?: SessionRow;
}

type AnyMeta = Omit<SaveMeta, 'setup'> & { setup?: Partial<SetupOptions>; broadcast?: BroadcastMeta };

export const kindOf = (m: AnyMeta): SaveKind => (m.broadcast ? 'broadcast' : m.cycle ? 'cycle' : m.setup?.primary ? 'primary' : 'night');

const OFFICES = [['pres', 'President'], ['sen', 'Senate'], ['gov', 'Governor'], ['hou', 'House']] as const;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a save holds: the races, how it was being played, and on what settings. */
export function contentsOf(m: AnyMeta): string {
  // A broadcast's setup is a placeholder (it reopens from its control room), so only its own facts are listed.
  if (m.broadcast) return broadcastTypeLabel(m);
  const setup = m.setup ?? {};
  const offices = OFFICES.filter(([k]) => setup.modes?.[k]).map(([, label]) => label);
  const parts = [
    m.cycle ? 'Full election cycle' : setup.primary ? 'Primary season' : offices.length ? offices.join(', ') : 'Election night',
    m.mode === 'turn' ? `Turn-based${m.turn ? `, turn ${m.turn}` : ''}` : 'Live clock',
  ];
  if (typeof setup.difficulty === 'string') parts.push(`${capital(setup.difficulty)} difficulty`);
  if (setup.observer) parts.push('Observer');
  if (typeof setup.network === 'string' && setup.network) parts.push(setup.network);
  return parts.join(' · ');
}

const fromMeta = (m: AnyMeta, where: SaveWhere): SaveEntry => {
  const kind = kindOf(m);
  return {
    key: m.id, id: m.id, name: m.name, seed: m.seed, clock: m.clock, savedAt: m.savedAt, auto: m.auto, kind, where,
    contents: contentsOf(m),
    points: kind === 'broadcast' ? null : m.points,
    calls: kind === 'broadcast' ? null : m.calls,
  };
};

/** One list. A save that is both here and in the account appears once, described by the copy on this device. */
export function buildEntries(local: SaveMeta[], sessions: SessionRow[], account: SyncSaveMeta[] = []): SaveEntry[] {
  const remote = new Map(account.map((a) => [a.id, a]));
  const entries = local.map((m) => {
    const other = remote.get(m.id);
    if (!other) return fromMeta(m, 'device');
    remote.delete(m.id);
    const same = other.savedAt === m.savedAt && other.name === m.name;
    return { ...fromMeta(m, same ? 'synced' : 'differs'), accountSavedAt: other.savedAt };
  });
  // The account keeps every field but the snapshot, so these read like local ones.
  for (const a of remote.values()) entries.push({ ...fromMeta(a as unknown as AnyMeta, 'account'), accountSavedAt: a.savedAt });
  for (const s of sessions) {
    const type = `Broadcast · ${s.primaries ? 'Primaries' : 'Election night'}`;
    entries.push({ key: `session:${s.seed}`, name: s.name, seed: s.seed, clock: s.clock, savedAt: s.savedAt, auto: true, kind: 'broadcast', contents: type, points: null, calls: null, where: 'device', session: s });
  }
  return entries;
}

export interface SaveQuery { search: string; kind: SaveKind | 'all'; place: PlaceFilter; sort: SaveSort }

const byName = (a: SaveEntry, b: SaveEntry) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const SORTS: Record<SaveSort, (a: SaveEntry, b: SaveEntry) => number> = {
  newest: (a, b) => b.savedAt - a.savedAt,
  oldest: (a, b) => a.savedAt - b.savedAt,
  name: (a, b) => byName(a, b) || b.savedAt - a.savedAt,
  points: (a, b) => (b.points ?? -Infinity) - (a.points ?? -Infinity) || b.savedAt - a.savedAt,
};

/** Every word of the search must appear in the name, seed, clock or contents. */
export function queryEntries(entries: SaveEntry[], q: SaveQuery): SaveEntry[] {
  const words = q.search.toLowerCase().split(/\s+/).filter(Boolean);
  return entries
    .filter((e) => q.kind === 'all' || e.kind === q.kind)
    .filter((e) => q.place === 'all' || (q.place === 'device' ? e.where !== 'account' : e.where !== 'device'))
    .filter((e) => { const text = `${e.name} ${e.seed} ${e.clock} ${e.contents}`.toLowerCase(); return words.every((w) => text.includes(w)); })
    .sort(SORTS[q.sort]);
}

export const newSaveId = (now = Date.now()) => `s${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** "Night" → "Night (copy)", "Night (copy 2)", never a name already taken. */
export function copyName(name: string, taken: Iterable<string>, max = 60): string {
  const used = new Set(taken);
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const next = base.slice(0, max - suffix.length) + suffix;
    if (!used.has(next)) return next;
  }
}

/** A separate save with the same night in it. The original is left alone. */
export const copyOf = (rec: SaveRecord, name: string, now = Date.now()): SaveRecord => ({ ...rec, id: newSaveId(now), name, savedAt: now, auto: false });

/** One save keeps the single-save file older versions read; several go in one `saves` list. */
export function exportText(records: SaveRecord[]): string {
  return JSON.stringify(records.length === 1 ? { app: 'decision-desk', version: 1, ...records[0] } : { app: 'decision-desk', version: 1, saves: records });
}

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
export function exportFileName(records: SaveRecord[], now = Date.now()): string {
  return records.length === 1
    ? `decision-desk-${slug(records[0].seed)}-${slug(records[0].name)}.json`
    : `decision-desk-saves-${new Date(now).toISOString().slice(0, 10)}.json`;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Reads an export file: one save or many. Each gets a new id, so importing never replaces a save you have. */
export function parseSaveFile(text: string, now = Date.now()): { records: SaveRecord[]; skipped: number } {
  let file: unknown;
  try { file = JSON.parse(text); } catch { throw new Error('That file is not a Decision Desk save.'); }
  if (!isObject(file) || file.app !== 'decision-desk') throw new Error('That file is not a Decision Desk save.');
  const list: unknown[] = Array.isArray(file.saves) ? file.saves : [file];
  const records: SaveRecord[] = [];
  for (const item of list) {
    if (!isObject(item) || !isObject(item.snapshot) || !isObject(item.setup)) continue;
    const { app: _a, version: _v, ...rest } = item as Record<string, unknown>;
    const r = rest as unknown as SaveRecord;
    records.push({
      ...r,
      id: newSaveId(now),
      name: typeof r.name === 'string' && r.name ? r.name : 'Imported save',
      savedAt: Number.isFinite(r.savedAt) ? r.savedAt : now,
      seed: typeof r.seed === 'string' ? r.seed : String((r.setup as Partial<SetupOptions>).seed ?? ''),
      clock: typeof r.clock === 'string' ? r.clock : '',
      mode: r.mode === 'turn' ? 'turn' : 'live',
      turn: typeof r.turn === 'number' ? r.turn : null,
      points: Number.isFinite(r.points) ? r.points : 0,
      calls: Number.isFinite(r.calls) ? r.calls : 0,
      auto: false,
    });
  }
  if (!records.length) throw new Error('That file has no saves in it.');
  return { records, skipped: list.length - records.length };
}
