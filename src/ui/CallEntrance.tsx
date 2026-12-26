import { useEffect, useState, type ReactNode } from 'react';
import { COVER_MS, REVEAL_MS, StationStinger, type TransitionPhase } from './BroadcasterParts';

/** Embedded calls already have a stage transition. For desk calls, mount the
 * graphic and its opener only once the station covers the entire screen. */
export function CallEntrance({ embedded, station, children }: { embedded?: boolean; station: string; children: ReactNode }) {
  const [phase, setPhase] = useState<TransitionPhase>(() =>
    embedded || typeof window === 'undefined' || !window.setTimeout
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'idle' : 'cover');
  useEffect(() => {
    if (phase === 'idle') return;
    const covering = phase === 'cover';
    const timer = window.setTimeout(() => setPhase(covering ? 'reveal' : 'idle'),
      covering ? COVER_MS.stinger : REVEAL_MS.stinger);
    return () => window.clearTimeout(timer);
  }, [phase]);
  return <>
    {phase !== 'cover' && children}
    {phase !== 'idle' && <div className="desk-stinger"><StationStinger phase={phase} station={station} /></div>}
  </>;
}
