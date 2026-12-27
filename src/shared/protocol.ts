// Shared by the Cloudflare Durable Object (src/worker) and the browser client (src/ui/mp).
// Multiplayer is simultaneous turn-based: every client runs the same deterministic sim from the same seed.
// The server only coordinates turns and keeps each player's staged calls hidden until everyone has locked in.
import type { CycleOptions, DifficultyChoice, PrimaryOptions } from '../sim/types';
import type { ObserverOptions } from '../sim/observer-types';
import type { WatchClientMsg, WatchServerMsg } from './watch';
import { readBroadcastOptions, type BroadcastClientMsg, type BroadcastJoinAccess, type BroadcastOptions, type BroadcastServerMsg } from './broadcast';

export { readBroadcastOptions } from './broadcast';

export type AssistLevel = 'rookie' | 'analyst' | 'veteran';

export interface RoomOptions {
  /** Missing on original persisted general rooms: those use generator 1. Missing on legacy primary rooms: generator 3. */
  generationVersion?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Missing/1 preserves older House units. Fixed for the life of a room. */
  houseGeographyVersion?: 1 | 2 | 3;
  /** New rooms pause between turns for every network to finish the shared call report. */
  collectiveReports?: boolean;
  /** Explicit status projections require clients that understand the -1 decision token. */
  tooCloseProjections?: boolean;
  /** V4 situation difficulty. Missing in saved rooms means normal. `random` is resolved from the seed on every client. */
  difficulty?: DifficultyChoice;
  /** Versioned primary roster/rules; omitted for all existing general-election rooms. */
  primary?: PrimaryOptions;
  /** Full cycle rooms keep one primary-to-general turn log. */
  cycle?: CycleOptions;
  /** Observer watch party settings. Missing on all existing rooms. */
  watch?: { observer: ObserverOptions };
  /** Versioned broadcaster settings for a broadcast room. A cycle room runs primaries, then election night. */
  broadcast?: BroadcastOptions;
  seed: string;
  modes: { pres: boolean; sen: boolean; hou: boolean; gov?: boolean };
  assist: AssistLevel;
  /** sim minutes per turn */
  turnMinutes: number;
  /** 0 = wait for every player; otherwise the turn auto-resolves after this many seconds */
  turnSeconds: number;
}

export interface PlayerInfo {
  id: string; // stable across reconnects (stored client-side)
  name: string;
  connected: boolean;
  host: boolean;
}

export interface StagedCall {
  contestId: string;
  /** Candidate index, or -1 for an explicit too-close-to-call declaration (never a winner). */
  cand: number;
}

export type ClientMsg =
  | { type: 'join'; name: string; playerId?: string; resumeToken?: string; protocolVersion?: number; spectate?: boolean; broadcast?: BroadcastJoinAccess }
  | { type: 'options'; options: RoomOptions } // host only, before start
  | { type: 'start' } // host only
  | { type: 'submit'; turn: number; calls: StagedCall[]; skipToNextVote?: boolean; skipCalledRaces?: boolean } // lock in calls and vote for how to advance
  | { type: 'advance-vote'; turn: number; skipToNextVote: boolean; skipCalledRaces?: boolean } // change only the advance vote after locking calls
  | { type: 'report-ready'; turn: number } // finished the just-resolved shared call report
  | BroadcastClientMsg
  | WatchClientMsg
  | { type: 'ping' };

export interface TurnResolution {
  turn: number;
  /** playerId -> calls made that turn (only revealed once the turn resolves) */
  submissions: Record<string, StagedCall[]>;
  /** Whether every player chose to skip quiet time for this turn. */
  skipToNextVote?: boolean;
  /** Whether every player chose to skip vote batches in races they have called. */
  skipCalledRaces?: boolean;
}

export interface TurnReportProgress {
  /** The resolved turn being reviewed; progress.turn is already the next turn. */
  turn: number;
  ready: string[];
}

export type ServerMsg =
  | { type: 'welcome'; you: string; code: string; resumeToken?: string }
  | { type: 'lobby'; players: PlayerInfo[]; options: RoomOptions; started: boolean; spectators?: number }
  /** Player order here defines the network slots; identical for everyone. */
  | { type: 'started'; options: RoomOptions; players: PlayerInfo[]; spectators?: number }
  /** Who has locked in the current turn (not what they called). deadline = epoch ms or null. */
  | { type: 'progress'; turn: number; submitted: string[]; skipVotes: string[]; skipCalledVotes: string[]; deadline: number | null; graceUntil?: number | null; report?: TurnReportProgress | null }
  | { type: 'resolved'; turn: number; submissions: Record<string, StagedCall[]>; skipToNextVote?: boolean; skipCalledRaces?: boolean }
  /** Sent after (re)joining a started room so the client can replay the night deterministically. */
  | { type: 'history'; turns: TurnResolution[]; currentTurn: number }
  | { type: 'error'; message: string; fatal?: boolean; code?: 'resume-token-rejected' }
  | BroadcastServerMsg
  | WatchServerMsg
  | { type: 'pong' };

/** Multiplayer rooms always run exactly this many AI networks alongside the human players. */
export const MP_AI_RIVALS = 2;
export const MAX_PLAYERS = 4;
/** Protocol 11 supports v4 general rooms, 12 adds v4 primaries, 13 adds district-based House counties, 14 adds v4 difficulty, 15 adds v5 shake-ups, 16 adds cycle rooms, 17 adds broadcaster rooms, 18 adds district-based presidential counties (House geography 3), 19 adds Random difficulty and Random station desks, 20 adds random races in the auto feed loop, 21 adds v6 counting variation, 22 adds v7 counting variation. */
export const MP_PROTOCOL_VERSION = 22;
export const generationForRoom = (options: RoomOptions): 1 | 2 | 3 | 4 | 5 | 6 | 7 => options.generationVersion ?? (options.cycle ? 5 : options.primary ? 3 : 1);
export const houseGeographyForRoom = (options: RoomOptions): 1 | 2 | 3 => options.houseGeographyVersion === undefined ? 1 : options.houseGeographyVersion;
export function canJoinRoom(options: RoomOptions, protocolVersion: unknown): boolean {
  if (readBroadcastOptions(options) === null) return false;
  const generation = generationForRoom(options);
  const houseGeography = houseGeographyForRoom(options);
  const difficulty = options.difficulty ?? 'normal';
  if (!['calm', 'normal', 'wild', 'chaos', 'random'].includes(difficulty)) return false;
  if (houseGeography !== 1 && houseGeography !== 2 && houseGeography !== 3) return false;
  if (options.primary && options.primary.version !== 1 && options.primary.version !== 2 && options.primary.version !== 3) return false;
  if (options.primary && ((generation !== 3 && generation !== 4) || !options.collectiveReports)) return false;
  if (options.cycle && (!readCycleOptions(options.cycle) || generation !== 5 || !options.collectiveReports || options.primary)) return false;
  const supported = protocolVersion === undefined || protocolVersion === 1 ? 1 : Number.isInteger(protocolVersion) && (protocolVersion as number) >= 2 && (protocolVersion as number) <= MP_PROTOCOL_VERSION ? protocolVersion as number : 0;
  const primaryMinimum = options.primary ? options.primary.version + 5 : 6;
  // Old clients would resolve Random differently or not at all, so they may not join a room that uses it.
  const usesRandom = difficulty === 'random' || options.broadcast?.observer?.reckless === 'random' || options.watch?.observer.reckless === 'random';
  return (!usesRandom || supported >= 19) && (!options.broadcast || supported >= 20) && (houseGeography < 2 || supported >= 13) && (houseGeography < 3 || (generation >= 4 && supported >= 18)) && (generation < 4 || difficulty === 'normal' || supported >= 14) && generation <= 7 && supported >= generation && (generation < 3 || supported >= 5) && (generation < 4 || supported >= 11) && (generation < 5 || supported >= 15) && (generation < 6 || supported >= 21) && (generation < 7 || supported >= 22) && (!options.primary || generation < 4 || supported >= 12) && (!options.collectiveReports || supported >= 3) && (!options.primary || supported >= primaryMinimum) && (!options.cycle || supported >= 16) && (!options.broadcast || supported >= 17) && (!options.modes.gov || supported >= 9) && (!options.tooCloseProjections || !!options.primary || supported >= 10);
}

export function readCycleOptions(value: unknown): CycleOptions | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Partial<CycleOptions>;
  const newsLevel = input.newsLevel;
  if (input.version !== 1 || !Array.isArray(input.parties) || input.parties.length < 1 || input.parties.some(p => p !== 'D' && p !== 'R') || new Set(input.parties).size !== input.parties.length || (newsLevel !== 'minimal' && newsLevel !== 'normal' && newsLevel !== 'rich')) return null;
  return { version: 1, parties: [...input.parties], newsLevel };
}

/** Strict shared boundary for untrusted room settings. Never silently replace a malformed roster. */
export function readPrimaryOptions(value: unknown): PrimaryOptions | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Partial<PrimaryOptions>;
  if ((input.version !== 1 && input.version !== 2 && input.version !== 3) || (input.party !== 'D' && input.party !== 'R')) return null;
  if (!Array.isArray(input.candidates) || input.candidates.length < 2 || input.candidates.length > 6) return null;
  const candidates: string[] = [];
  for (const name of input.candidates) {
    if (typeof name !== 'string' || /[\u0000-\u001f\u007f]/.test(name)) return null;
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean || clean.length > 40 || candidates.some(existing => existing.toLocaleLowerCase('en-US') === clean.toLocaleLowerCase('en-US'))) return null;
    candidates.push(clean);
  }
  return { version: input.version, party: input.party, candidates };
}
export const DEFAULT_ROOM_OPTIONS = (seed: string): RoomOptions => ({
  generationVersion: 7,
  houseGeographyVersion: 3,
  collectiveReports: true,
  tooCloseProjections: true,
  seed,
  modes: { pres: true, sen: true, hou: true },
  assist: 'rookie',
  difficulty: 'normal',
  turnMinutes: 5,
  turnSeconds: 0,
});
