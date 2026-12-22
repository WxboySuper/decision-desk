export interface Me {
  signedIn: boolean;
  available?: boolean;
  /** Sign-in providers the server has configured (present when signed out). */
  providers?: ('github' | 'google')[];
  provider?: 'github' | 'google';
  name?: string;
  avatar?: string;
}

export interface SyncSaveMeta {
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
  setup: Record<string, unknown>;
  etag: string;
  size: number;
}

export interface SyncPortraitMeta {
  key: string;
  size: number;
  updatedAt: number;
}

export interface SyncPortraitMeta { key: string; size: number; updatedAt: number }
