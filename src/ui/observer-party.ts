import { useEffect, useRef } from 'react';
import type { Game } from '../sim/engine';

/** What a watch-party room gives the broadcast desk: the server's clock and the way to ask it for changes.
 *  Absent in a solo observer night, where the desk drives its own clock. */
export interface PartyControls {
  isHost: boolean;
  playing: boolean;
  speedIdx: number;
  /** An open pause/resume vote, if any. */
  votes: { playing: boolean; count: number; needed: number } | null;
  /** Connected viewers in the room (host included). */
  viewers: number;
  /** The server clock extrapolated to this instant (sim seconds). */
  targetT(): number;
  /** Host: applies immediately. Viewer: casts a vote. */
  setPlaying(playing: boolean): void;
  /** Host only; ignored for viewers. */
  setSpeed(speedIdx: number): void;
  /** This viewer stopped at sim time `t` to air a graphic: the room's clock must wait. */
  hold(t: number): void;
  release(t: number): void;
}

/** Drives the observer's sim: a solo desk ticks its own clock; a party desk chases the server's, stopping at every
 *  event boundary so its graphics air in lockstep with the other viewers. */
export function useObserverClock(game: Game, party: PartyControls | undefined, isBusy: () => boolean) {
  const partyRef = useRef(party);
  partyRef.current = party;
  const busyRef = useRef(isBusy);
  busyRef.current = isBusy;
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const p = partyRef.current;
      if (!p) game.tick(dt);
      else if (!busyRef.current()) {
        const target = p.targetT();
        if (target > game.t) game.runTo(target);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  // Tell the room while this viewer has a graphic on air, so nobody races ahead of it.
  const holding = useRef(false);
  return (busy: boolean) => {
    const p = partyRef.current;
    if (!p || busy === holding.current) return;
    holding.current = busy;
    if (busy) p.hold(game.t); else p.release(game.t);
  };
}
