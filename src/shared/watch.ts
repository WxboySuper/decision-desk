export type WatchClientMsg =
  | { type: 'watch-ready'; t: number }
  | { type: 'watch-hold'; t: number }
  | { type: 'watch-release'; t: number }
  | { type: 'watch-play'; playing: boolean }
  | { type: 'watch-speed'; speedIdx: number };

/** End cap for the server clock used by cycle watch parties. */
export const WATCH_CYCLE_END_MINUTES = 1_000_000;

export interface WatchState {
  t: number;
  playing: boolean;
  speedIdx: number;
  /** Server epoch ms this snapshot was computed. */
  at: number;
  hold: boolean;
  votes: { playing: boolean; count: number; needed: number } | null;
}

export type WatchServerMsg = { type: 'watch-state'; state: WatchState };
