/** The recorded openers for the night's big moments (public/audio/cues, credited in public/audio/CREDITS.md).
 *  One cue plays at a time: a new one fades the last one out, so back-to-back calls never pile up.
 *  A cue may outlast its graphic; nothing here times the picture. */
import type { Contest } from '../sim/types';
import type { NightEvent } from './broadcast-graphics-types';

export type CueId = 'house' | 'governor' | 'senate-president' | 'president-270' | 'majority' | 'polls-close';

/** The recordings are mastered at different loudness, so each is trimmed to sit together. */
export const CUE_LEVELS: Record<CueId, number> = {
  house: 0.75, governor: 0.7, 'senate-president': 0.75, 'president-270': 0.85, majority: 0.75, 'polls-close': 0.45,
};
export const cueSource = (id: CueId) => `/audio/cues/${id}.mp3`;

export function raceCue(contest: Pick<Contest, 'kind'>): CueId {
  return contest.kind === 'HOU' ? 'house' : contest.kind === 'GOV' ? 'governor' : 'senate-president';
}

/** The opener for a graphic going on air, or null when it has none here (retractions and alerts use other cues). */
export function graphicCue(
  contests: { get(id: string): Pick<Contest, 'kind'> | undefined },
  item: { kind: string; contestId?: string; contestIds?: readonly string[]; event?: NightEvent },
): CueId | null {
  if (item.kind === 'president' || item.kind === 'nomination') return 'president-270';
  if (item.kind === 'closing') return 'polls-close';
  if (item.kind === 'event') return item.event?.kind === 'control' && (item.event.chamber === 'SEN' || item.event.chamber === 'HOU') ? 'majority' : null;
  if (item.kind !== 'call' && item.kind !== 'batch') return null;
  const contest = contests.get(item.contestId ?? item.contestIds?.[0] ?? '');
  return contest ? raceCue(contest) : null;
}

const SFX_KEY = 'decision-desk:audio:observer-sfx-muted';
const LEGACY_KEY = 'decision-desk:audio:observer-muted';
const effectsMuted = () => {
  try { return (localStorage.getItem(SFX_KEY) ?? localStorage.getItem(LEGACY_KEY)) === 'true'; } catch { return false; }
};

let playing: { id: CueId; audio: HTMLAudioElement; timer?: number } | null = null;

function fadeOut(audio: HTMLAudioElement, ms: number) {
  const from = audio.volume, started = Date.now();
  const step = window.setInterval(() => {
    const left = 1 - (Date.now() - started) / ms;
    if (left > 0) audio.volume = from * left;
    else { window.clearInterval(step); audio.pause(); }
  }, 40);
}

export function stopCue(fadeMs = 250) {
  if (!playing) return;
  window.clearTimeout(playing.timer);
  fadeOut(playing.audio, fadeMs);
  playing = null;
}

export function playCue(id: CueId, delayMs = 0) {
  if (typeof Audio === 'undefined' || effectsMuted()) return;
  stopCue();
  const audio = new Audio(cueSource(id));
  audio.volume = CUE_LEVELS[id];
  // Autoplay can be refused before the first click or key press; the picture simply runs silent then.
  const start = () => { void audio.play()?.catch(() => {}); };
  playing = { id, audio, timer: delayMs > 0 ? window.setTimeout(start, delayMs) : undefined };
  if (!delayMs) start();
}
