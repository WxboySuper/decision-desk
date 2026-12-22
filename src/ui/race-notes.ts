import { useSyncExternalStore } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { leaderIdx } from './format';
import { noteLabEvent } from './lab-telemetry';

/** Lab prototype: your own marks and timestamped notes on races. Kept in the browser, per seed. Never part of a save. */
export type MarkKind = 'close' | 'long' | 'almost' | 'waiting' | 'doubt' | 'flip' | 'eday' | 'counties' | 'surprise';
export const MARKS: { kind: MarkKind; label: string; hint: string }[] = [
  { kind: 'close', label: 'Close race', hint: 'Margin is tight right now; track it as a close race' },
  { kind: 'surprise', label: 'Surprise', hint: 'Primary: the leader is not the pre-night favourite, or the favourite is well under expectation' },
  { kind: 'long', label: 'Long haul', hint: 'Close race to keep watching for hours or days' },
  { kind: 'almost', label: 'Almost ready', hint: 'Close to calling; needs one more batch or one more thing' },
  { kind: 'waiting', label: 'Waiting on a batch', hint: 'Waiting for a specific county, vote type or block' },
  { kind: 'flip', label: 'Projected flip', hint: 'I expect the leader to change before the count ends' },
  { kind: 'eday', label: 'Waiting on Election Day vote', hint: 'Need Election Day ballots before I trust the early-vote picture' },
  { kind: 'counties', label: 'Waiting on more counties', hint: 'Need more counties to report before the lead is safe' },
  { kind: 'doubt', label: 'Looks off', hint: 'The model or the count looks wrong to me' },
];

export interface RaceNote {
  id: string;
  contestId: string;
  /** In-game minutes since the 6 PM election-day start. */
  t: number;
  pctIn: number;
  /** Model confidence when the note was written (null when the model has no reading). */
  confidence: number | null;
  leader: string | null;
  text: string;
}
export interface NotesState { seed: string; marks: Record<string, Partial<Record<MarkKind, number>>>; notes: RaceNote[] }

const key = (seed: string) => `lab.raceNotes:${seed}`;
let state: NotesState = { seed: '', marks: {}, notes: [] };
// Read through globalThis so the worker type-check (no DOM lib) can include this file via shared types.
type NotesStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void };
const notesStorage = () => (globalThis as { localStorage?: NotesStorage }).localStorage;
const listeners = new Set<() => void>();

function load(seed: string): NotesState {
  try {
    const raw = notesStorage()?.getItem(key(seed)) ?? null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NotesState>;
      return { seed, marks: parsed.marks ?? {}, notes: Array.isArray(parsed.notes) ? parsed.notes : [] };
    }
  } catch { /* corrupt or unavailable storage: start empty */ }
  return { seed, marks: {}, notes: [] };
}
function commit(next: NotesState) {
  state = next;
  try { notesStorage()?.setItem(key(next.seed), JSON.stringify({ marks: next.marks, notes: next.notes })); } catch { /* not persisted */ }
  listeners.forEach(listener => listener());
}
function bind(seed: string) { if (state.seed !== seed) state = load(seed); }

export function useRaceNotes(game: Game): NotesState {
  bind(game.scenario.seed);
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state, () => state);
}
export function readRaceNotes(seed: string): NotesState { bind(seed); return state; }

function context(c: Contest) {
  const li = leaderIdx(c);
  return {
    contestId: c.id,
    pctIn: Math.round(c.pctIn * 10000) / 10000,
    confidence: c.model ? Math.round((c.model.callConfidence ?? c.model.p) * 10000) / 10000 : null,
    leader: li >= 0 ? `${c.cands[li].last} (${c.cands[li].party})` : null,
  };
}

export function hasMark(s: NotesState, contestId: string, kind: MarkKind): boolean { return s.marks[contestId]?.[kind] !== undefined; }
export function markCount(s: NotesState, contestId: string): number { return Object.keys(s.marks[contestId] ?? {}).length; }

export function toggleMark(game: Game, c: Contest, kind: MarkKind) {
  bind(game.scenario.seed);
  const current = { ...(state.marks[c.id] ?? {}) };
  const on = current[kind] === undefined;
  if (on) current[kind] = game.t; else delete current[kind];
  const marks = { ...state.marks };
  if (Object.keys(current).length) marks[c.id] = current; else delete marks[c.id];
  commit({ ...state, marks });
  noteLabEvent('mark', { ...context(c), mark: kind, on });
}

export function addNote(game: Game, c: Contest, text: string): RaceNote | null {
  const clean = text.trim();
  if (!clean) return null;
  bind(game.scenario.seed);
  const ctx = context(c);
  const note: RaceNote = { id: `n${Date.now().toString(36)}${state.notes.length}`, contestId: c.id, t: game.t, pctIn: ctx.pctIn, confidence: ctx.confidence, leader: ctx.leader, text: clean.slice(0, 600) };
  commit({ ...state, notes: [...state.notes, note] });
  noteLabEvent('note', { ...ctx, noteId: note.id, text: note.text });
  return note;
}

export function deleteNote(game: Game, id: string) {
  bind(game.scenario.seed);
  const note = state.notes.find(n => n.id === id);
  if (!note) return;
  commit({ ...state, notes: state.notes.filter(n => n.id !== id) });
  noteLabEvent('note-delete', { contestId: note.contestId, noteId: id });
}
