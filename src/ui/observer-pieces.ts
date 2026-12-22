/** Two original pieces for the observer broadcast, written to the same brief as the two reference tracks
 *  (a bright driving news bed in a major key, and a darker, heavier, slower-burning tense bed). They are data: a
 *  chord per bar, a handful of rhythm patterns over sixteen steps, and a melody per chord. The ObserverScore plays
 *  them with its orchestra (trumpets, horns, strings, tuba, timpani, snare, cymbal). */

export type PieceId = 'bulletin' | 'tension';

export type Chord = {
  /** Tuba/bass note. */
  root: number;
  /** Notes the strings cycle through as an ostinato (kept in the strings' recorded range, 57-72). */
  ostinato: number[];
  /** The brass chord for stabs. */
  stab: number[];
  /** The trumpet melody over this chord: [step, midi note, length in steps]. */
  melody: [number, number, number][];
};

export type Piece = {
  id: PieceId;
  bpm: number;
  /** Chord names, one per bar; the piece loops after the last. */
  bars: string[];
  chords: Record<string, Chord>;
  /** Sixteenth-note steps (0-15) within a bar. */
  pattern: { bass: number[]; ostinato: number[]; stabs: number[]; snare: number[]; ghost: number[]; kick: number[]; timpani: number[]; hats: number[] };
  /** The trumpet starts carrying the tune from this bar. */
  melodyFromBar: number;
};

/** Bright, driving, hopeful: C major, 124 bpm. I-V-vi-IV and a lift to the dominant. */
const BULLETIN: Piece = {
  id: 'bulletin',
  bpm: 124,
  bars: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G', 'C', 'G', 'Am', 'F', 'Dm', 'F', 'G', 'G'],
  chords: {
    C: { root: 36, ostinato: [60, 64, 67, 72], stab: [60, 64, 67, 72], melody: [[0, 76, 4], [4, 79, 4], [8, 84, 6], [14, 79, 2]] },
    G: { root: 43, ostinato: [59, 62, 67, 71], stab: [59, 62, 67, 71], melody: [[0, 74, 4], [4, 79, 4], [8, 83, 6], [14, 79, 2]] },
    Am: { root: 45, ostinato: [60, 64, 69, 72], stab: [60, 64, 69, 72], melody: [[0, 76, 4], [4, 81, 4], [8, 81, 6], [14, 76, 2]] },
    F: { root: 41, ostinato: [60, 65, 69, 72], stab: [60, 65, 69, 72], melody: [[0, 77, 4], [4, 81, 4], [8, 84, 6], [14, 81, 2]] },
    Dm: { root: 38, ostinato: [62, 65, 69, 62], stab: [62, 65, 69, 74], melody: [[0, 74, 4], [4, 77, 4], [8, 81, 8]] },
  },
  pattern: {
    bass: [0, 6, 8, 14],
    ostinato: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    stabs: [0, 6, 10],
    snare: [4, 12],
    ghost: [7, 15],
    kick: [0, 8],
    timpani: [0, 10],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
  },
  melodyFromBar: 8,
};

/** Dark, heavy, building: A minor, 150 bpm. Low pulse, hammered drums, minor brass hits, long trumpet lines. */
const TENSION: Piece = {
  id: 'tension',
  bpm: 150,
  bars: ['Am', 'Am', 'F', 'G', 'Am', 'F', 'Dm', 'E', 'Am', 'Am', 'F', 'G', 'Am', 'F', 'Dm', 'E'],
  chords: {
    Am: { root: 45, ostinato: [57, 60, 64, 69], stab: [57, 60, 64, 69], melody: [[0, 69, 8], [8, 72, 8]] },
    F: { root: 41, ostinato: [60, 65, 69, 72], stab: [60, 65, 69, 72], melody: [[0, 72, 8], [8, 69, 8]] },
    G: { root: 43, ostinato: [59, 62, 67, 71], stab: [59, 62, 67, 71], melody: [[0, 71, 8], [8, 74, 8]] },
    Dm: { root: 38, ostinato: [62, 65, 69, 62], stab: [62, 65, 69, 74], melody: [[0, 74, 8], [8, 69, 8]] },
    E: { root: 40, ostinato: [59, 64, 68, 71], stab: [59, 64, 68, 71], melody: [[0, 71, 8], [8, 68, 8]] },
  },
  pattern: {
    bass: [0, 2, 4, 6, 8, 10, 12, 14],
    ostinato: [0, 2, 4, 6, 8, 10, 12, 14],
    stabs: [0, 6],
    snare: [4, 12],
    ghost: [10, 14],
    kick: [0, 8],
    timpani: [0, 3, 8, 11],
    hats: [],
  },
  melodyFromBar: 4,
};

export const PIECES: Record<PieceId, Piece> = { bulletin: BULLETIN, tension: TENSION };
