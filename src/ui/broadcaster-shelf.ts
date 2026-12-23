import type { ShelfEntry, ShelfItem } from './broadcaster-types';
import { slotLabel } from './broadcaster-autofeed';
import { delegateCountLabel } from './broadcaster-cue';
import { fmtCloseHour } from './format';

const keyFor = (seed: string) => `decision-desk:broadcaster:shelf:${seed}`;

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable((value as Record<string, unknown>)[key])]));
  return value;
}

export function sameEntry(a: ShelfEntry, b: ShelfEntry): boolean {
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

export function toggleShelfItem(shelf: ShelfItem[], item: Omit<ShelfItem, 'id'>): ShelfItem[] {
  const existing = shelf.find(pin => sameEntry(pin.entry, item.entry));
  return existing ? removeShelfItem(shelf, existing.id) : addShelfItem(shelf, item);
}

export function addShelfItem(shelf: ShelfItem[], item: Omit<ShelfItem, 'id'>): ShelfItem[] {
  if (shelf.some(existing => sameEntry(existing.entry, item.entry))) return shelf;
  const used = new Set(shelf.map(existing => existing.id));
  let n = 1;
  while (used.has(`shelf-${n}`)) n++;
  return [...shelf, { ...item, id: `shelf-${n}` }];
}

export function removeShelfItem(shelf: ShelfItem[], id: string): ShelfItem[] {
  return shelf.some(item => item.id === id) ? shelf.filter(item => item.id !== id) : shelf;
}

export function moveShelfItem(shelf: ShelfItem[], id: string, delta: -1 | 1): ShelfItem[] {
  const from = shelf.findIndex(item => item.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= shelf.length) return shelf;
  const next = [...shelf];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export function renameShelfItem(shelf: ShelfItem[], id: string, label: string): ShelfItem[] {
  if (!shelf.some(item => item.id === id)) return shelf;
  return shelf.map(item => item.id === id ? { ...item, label } : item);
}

export function shelfLabel(entry: ShelfEntry, labelShot: (shot: Extract<ShelfEntry, { kind: 'shot' }>['shot']) => string): string {
  if (entry.kind === 'shot') {
    const label = labelShot(entry.shot);
    return label || (entry.shot.kind === 'primary' ? delegateCountLabel(entry.shot.party) : label);
  }
  if (entry.kind === 'banner') return entry.spec.tag.trim() || entry.spec.text.trim() || 'Banner';
  if (entry.kind === 'slot') return slotLabel(entry.slot);
  if (entry.kind === 'autofeed') return 'Auto feed';
  if (entry.kind === 'pollClosing') return `Polls closing · ${fmtCloseHour(entry.closeT)}`;
  const spec = entry.spec;
  if (spec.kind === 'auto') return 'Auto lower third';
  if (spec.kind === 'off') return 'Lower third off';
  if (spec.kind === 'race') return 'Race lower third';
  return `${spec.chamber} balance lower third`;
}

export function loadShelf(seed: string): ShelfItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(keyFor(seed));
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value as ShelfItem[] : [];
  } catch { return []; }
}

export function saveShelf(seed: string, shelf: ShelfItem[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(keyFor(seed), JSON.stringify(shelf));
  } catch { /* Storage may be disabled or full. */ }
}
