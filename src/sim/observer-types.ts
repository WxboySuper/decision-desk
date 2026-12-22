/** Shared contract for Observer mode (follow a station's decision desk). Types only; keep it dependency-free. */

export type StationSpec = { name: string; color: string; accent?: string };

/** Setup flag. Absent = normal game. Added alongside existing options; never changes their semantics. */
export type ObserverOptions = { station?: Partial<StationSpec>; /** `random` is resolved from the seed and stays hidden until the report. */ reckless?: boolean | 'random'; stationMode?: 'ai' | 'human';
  /** A full-cycle night run from the control room (Broadcast → Producer). Only the UI reads it: the sim ignores it. */
  producing?: boolean };

/** Seeded desk personality, derived from the desk's own rng stream (never the main game rng). */
export type DeskPersonality = {
  boldness: number;   // min call confidence (0..1) before the desk will call
  delay: number;      // mean seconds from "confident" to on-air call
  caution: number;    // extra confidence required to stay on a call; below boldness - caution the desk retracts
  reckless: boolean;
};

export type ObserverTier = 'PRES' | 'SEN' | 'GOV' | 'HOU';

export type ObserverEvent =
  | { id: string; t: number; kind: 'pollsCountdown'; closeT: number; units: string[]; weight: number }
  | { id: string; t: number; kind: 'pollsClosing'; units: string[]; weight: number }
  | { id: string; t: number; kind: 'deskCall'; contestId: string; cand: number; tier: ObserverTier; first: boolean; confidence: number }
  | { id: string; t: number; kind: 'deskRetraction'; contestId: string; cand: number; tier: ObserverTier }
  | { id: string; t: number; kind: 'rivalCall'; contestId: string; cand: number; network: string; tier: ObserverTier }
  | { id: string; t: number; kind: 'raceTooClose'; contestId: string; tier: ObserverTier }
  | { id: string; t: number; kind: 'deskTooClose'; contestId: string };

/** What the desk knows about one contest at one moment. Must contain nothing derived from final votes. */
export type DeskObservation = { t: number; contestId: string; leader: number; confidence: number; pctIn: number; tier: ObserverTier };

export type DeskAction = { type: 'hold' } | { type: 'call'; cand: number; at: number } | { type: 'retract' };
