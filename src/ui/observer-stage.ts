import { useCallback, useEffect, useRef } from 'react';
import type { DirectorItem, ObserverDirectorItem } from './observer-director';

import { useStageTransition } from './BroadcasterParts';
/** How long the "alert" card holds before a projection graphic. */
export const LEAD_IN_MS = 1600;

export type WipePhase = 'idle' | 'cover' | 'reveal';

/** Corrections and batch cards get a station alert before they air. */
export const needsLeadIn = (item: DirectorItem): boolean => item.kind === 'retraction' || item.kind === 'batch';

const racesOf = (item: ObserverDirectorItem): readonly string[] =>
  'contestIds' in item ? item.contestIds : 'contestId' in item ? [item.contestId] : [];

/** The picture under a graphic never shows the race being announced: its fade starts transparent. */
export const raceUnderGraphic = (selected: string | null, item: ObserverDirectorItem): string | null =>
  selected !== null && racesOf(item).includes(selected) ? null : selected;

/** Once the graphic is done, and the wipe covers the stage, its race takes the picture. */
export const raceAfterGraphic = (selected: string | null, item: ObserverDirectorItem): string | null =>
  racesOf(item)[0] ?? selected;

/** Cuts become transitions: wipe over the stage, make the change while it is fully covered, then wipe away.
 *  Only one wipe runs at a time; a request made during one is declined so the caller can try again. */
export function useStageWipe() {
  const { phase, kind, run, isBusy } = useStageTransition();
  const wipeTo = useCallback((swap: () => void, after?: () => void) => run('wipe', swap, after), [run]);
  return { phase, kind, run, wipeTo, isBusy };
}

/** Leave the current on-air item through a stage wipe, retrying after 150ms if another wipe is already in flight. */
export function useWipeLeave(
  wipeTo: (swap: () => void, after?: () => void) => boolean,
  onClear: () => void,
) {
  const leaving = useRef(false);
  const clearRef = useRef(onClear);
  clearRef.current = onClear;
  const retryTimer = useRef<number | null>(null);
  useEffect(() => () => { if (retryTimer.current !== null) window.clearTimeout(retryTimer.current); }, []);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    const started = wipeTo(() => { clearRef.current(); }, () => { leaving.current = false; });
    if (!started) {
      leaving.current = false;
      retryTimer.current = window.setTimeout(leave, 150);
    }
  }, [wipeTo]);
  return leave;
}

