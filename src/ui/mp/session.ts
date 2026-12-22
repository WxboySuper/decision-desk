// What a browser remembers so a refresh (or a new deploy) drops you straight back into your multiplayer game.
import type { StagedCall } from '../../shared/protocol';

const SESSION_KEY = 'dd-mp-session';

export interface MpSession {
  code: string;
  name: string;
}

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSession(): MpSession | null {
  try {
    const raw = store()?.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<MpSession>;
    return typeof s.code === 'string' && typeof s.name === 'string' && s.code && s.name ? { code: s.code, name: s.name } : null;
  } catch {
    return null;
  }
}
export function saveSession(s: MpSession) {
  try {
    store()?.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: rejoin just won't be automatic */
  }
}
export function clearSession() {
  try {
    store()?.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

// Calls you have staged but not locked in yet. Kept per room, player and turn so a reload cannot lose them.
const stagedKey = (code: string, playerId: string) => `dd-mp-staged-${code}-${playerId}`;

export function saveStaged(code: string, playerId: string, turn: number, calls: StagedCall[]) {
  try {
    if (calls.length === 0) store()?.removeItem(stagedKey(code, playerId));
    else store()?.setItem(stagedKey(code, playerId), JSON.stringify({ turn, calls }));
  } catch {
    /* ignore */
  }
}

/** Returns the saved calls only if they belong to exactly this turn. */
export function loadStaged(code: string, playerId: string, turn: number): StagedCall[] | null {
  try {
    const raw = store()?.getItem(stagedKey(code, playerId));
    if (!raw) return null;
    const j = JSON.parse(raw) as { turn?: number; calls?: unknown };
    if (j.turn !== turn || !Array.isArray(j.calls)) return null;
    return j.calls.filter((c): c is StagedCall => !!c && typeof (c as StagedCall).contestId === 'string' && Number.isInteger((c as StagedCall).cand) && (c as StagedCall).cand >= -1 && (c as StagedCall).cand <= 9);
  } catch {
    return null;
  }
}
