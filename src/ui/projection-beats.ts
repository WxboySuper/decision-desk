import type { CSSProperties } from 'react';
import type { Cue, Shot } from './broadcaster-types';

/** Projection timeline, in milliseconds from the moment the projection goes on air. One set of numbers drives the
 *  CSS beats (through `projectionBeatStyle`) and the overlay's hold and advance timers, so they cannot drift. The call
 *  cue (audio-cues.ts) only opens the projection; the picture keeps its own readable pace after it. */
export const PROJECTION_BEATS = {
  /** Tension builds from the neutral map: the push-in starts here and accelerates into the slam. */
  riserMs: 1900,
  /** Winner reveal: the party colour, name and mark fade in. */
  slamMs: 2700,
  /** First and second supporting facts (vote share, then margin). */
  factOneMs: 5200,
  factTwoMs: 6300,
  /** The picture hands off to the results layout, fading over `resultsFadeMs`. */
  resultsMs: 9000,
  resultsFadeMs: 900,
  /** Results have settled; the projection ends and the race results picture stays on air. */
  settledMs: 14500,
  /** House districts: the camera moves to the seat while the map is still neutral. */
  zoomMs: 1200,
  zoomDurationMs: 900,
  /** Length of the blank map's riser stripes, which end on the reveal. */
  stripeMs: 800,
} as const;

/** The custom properties the projection's CSS reads, so the stylesheet and the timers share one set of numbers. */
export function projectionBeatStyle(): CSSProperties {
  const b = PROJECTION_BEATS;
  return {
    '--beat-riser': `${b.riserMs}ms`,
    '--beat-slam': `${b.slamMs}ms`,
    '--beat-fact-1': `${b.factOneMs}ms`,
    '--beat-fact-2': `${b.factTwoMs}ms`,
    '--beat-results': `${b.resultsMs}ms`,
    '--beat-fade': `${b.resultsFadeMs}ms`,
    '--beat-zoom': `${b.zoomMs}ms`,
    '--beat-zoom-duration': `${b.zoomDurationMs}ms`,
    '--beat-stripe': `${b.stripeMs}ms`,
    '--beat-slam-remaining': `${b.slamMs - b.riserMs}ms`,
  } as CSSProperties;
}


/** The results picture a projection leaves on air: the race it called. */
export function projectionLandingShot(contestId: string): Shot {
  return { kind: 'race', contestId };
}

/** Up next takes the picture a projection covers, but only when Up next is empty: a readied item is never replaced. */
export function readyPreviousShot(cue: Cue, shot: Shot | null): Cue {
  if (!shot || cue.shot) return cue;
  return { ...cue, shot };
}
