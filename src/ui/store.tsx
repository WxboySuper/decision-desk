import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import type { Game } from '../sim/engine';
import type { TurnReportProgress } from '../shared/protocol';
import type { SharedTurnReport } from './mp/shared-report';

export type View = 'broadcast' | 'overview' | 'president' | 'senate' | 'governors' | 'house' | 'board' | 'scoreboard';

export interface MpCtx {
  /** Watching a player room: no calls, no barrier participation, no score. */
  spectating?: boolean;
  /** Explicit non-winner projections are supported by this room's protocol. */
  tooCloseProjections?: boolean;
  /** A public, resolved-turn presentation shared by every network. */
  sharedReport?: SharedTurnReport;
  sharedReportPending?: boolean;
  sharedReportAutoplay?: boolean;
  report?: TurnReportProgress | null;
  readyForNextTurn?: () => void;
  you: string;
  code: string;
  players: { id: string; name: string; connected: boolean; host: boolean }[];
  /** calls staged this turn, hidden from others until the turn resolves */
  staged: Map<string, number>;
  stage: (contestId: string, cand: number) => void;
  unstage: (contestId: string) => void;
  locked: boolean;
  lockIn: () => void;
  readyForNextVote: (skipCalledRaces?: boolean) => void;
  waitingFor: string[];
  /** player ids that have locked in this turn */
  submitted: string[];
  skipVotes: string[];
  skipCalledVotes: string[];
  turn: number;
  /** when the server will go ahead without an offline player (epoch ms), or null */
  graceUntil: number | null;
  deadline: number | null;
  connected: boolean;
  leave: () => void;
}

export interface UiCtx {
  mp: MpCtx | null;
  game: Game;
  selected: string | null;
  select: (id: string | null) => void;
  /** Open race analysis without replacing the currently displayed map or board. */
  inspectRace?: (id: string) => void;
  view: View;
  setView: (v: View) => void;
  openReport: () => void;
  openSaves: () => void;
  openHelp?: () => void;
  /** Called only after a successful committed user call. */
  onCall?: (contestId: string) => void;
}

export const Ctx = createContext<UiCtx>(null as unknown as UiCtx);
export const useUi = () => useContext(Ctx);

/** Re-render whenever the game notifies. */
export function useGameVersion(game: Game): number {
  return useSyncExternalStore(
    (cb) => game.subscribe(cb),
    () => game.getVersion(),
    () => game.getVersion(),
  );
}

/** Drives game.tick from requestAnimationFrame. */
export function useGameLoop(game: Game) {
  const last = useRef(performance.now());
  useEffect(() => {
    let raf = 0;
    last.current = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last.current) / 1000);
      last.current = now;
      game.tick(dt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [game]);
}
