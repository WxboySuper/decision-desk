import type { Scenario } from './types';

export const CYCLE_PRIMARY_LEAD_MINUTES = 20;
export const CYCLE_PRIMARY_TAIL_MINUTES = 600;
export const CYCLE_CONVENTION_MINUTES = 90;
export const CYCLE_RECAP_MINUTES = 60;
export const CYCLE_GENERAL_MINUTES = 30_000;

export type CycleTimelinePlace =
  | { stage: 'primaries'; simT: number }
  | { stage: 'convention'; index: number; progress: number }
  | { stage: 'recap'; progress: number }
  | { stage: 'general'; simT: number }
  | { stage: 'done' };

export interface CycleTimeline {
  totalMinutes: number;
  primaryMinutes: number;
  conventionStart(index: number): number;
  recapStart: number;
  generalStart: number;
  locate(t: number): CycleTimelinePlace;
  primaryToTimeline(simT: number): number;
  generalToTimeline(simT: number): number;
}

export function buildCycleTimeline(primary: Scenario): CycleTimeline {
  const eventTimes = (primary.cycleSeason?.events ?? []).flatMap(event => {
    const time = (event as unknown as { simT?: unknown }).simT;
    return typeof time === 'number' && Number.isFinite(time) ? [time] : [];
  });
  const points = [
    ...primary.contests.map(contest => contest.closeT),
    ...eventTimes,
  ].filter(Number.isFinite).sort((a, b) => a - b);
  const windows: Array<{ start: number; end: number; offset: number }> = [];
  for (const point of points) {
    const start = point - CYCLE_PRIMARY_LEAD_MINUTES;
    const end = point + CYCLE_PRIMARY_TAIL_MINUTES;
    const previous = windows.at(-1);
    if (previous && start <= previous.end) previous.end = Math.max(previous.end, end);
    else windows.push({ start, end, offset: 0 });
  }
  let primaryMinutes = 0;
  for (const window of windows) {
    window.offset = primaryMinutes;
    primaryMinutes += window.end - window.start;
  }
  const partyCount = primary.cycleSeason?.parties.length ?? 0;
  const recapStart = primaryMinutes + partyCount * CYCLE_CONVENTION_MINUTES;
  const generalStart = recapStart + CYCLE_RECAP_MINUTES;
  const totalMinutes = generalStart + CYCLE_GENERAL_MINUTES;
  const primaryToTimeline = (simT: number): number => {
    const t = Number.isFinite(simT) ? simT : 0;
    for (let i = 0; i < windows.length; i++) {
      const window = windows[i];
      if (t < window.start) return window.offset;
      if (t <= window.end) return window.offset + t - window.start;
    }
    return primaryMinutes;
  };
  const conventionStart = (index: number): number => primaryMinutes + index * CYCLE_CONVENTION_MINUTES;
  const locate = (input: number): CycleTimelinePlace => {
    const t = Math.max(0, Number.isFinite(input) ? input : 0);
    if (t < primaryMinutes) {
      for (let i = 0; i < windows.length; i++) {
        const window = windows[i];
        const end = window.offset + window.end - window.start;
        if (t < end || i === windows.length - 1) return { stage: 'primaries', simT: window.start + t - window.offset };
      }
    }
    for (let index = 0; index < partyCount; index++) {
      const start = conventionStart(index);
      if (t < start + CYCLE_CONVENTION_MINUTES) return { stage: 'convention', index, progress: (t - start) / CYCLE_CONVENTION_MINUTES };
    }
    if (t < generalStart) return { stage: 'recap', progress: (t - recapStart) / CYCLE_RECAP_MINUTES };
    if (t < totalMinutes) return { stage: 'general', simT: t - generalStart };
    return { stage: 'done' };
  };
  return { totalMinutes, primaryMinutes, conventionStart, recapStart, generalStart, locate, primaryToTimeline, generalToTimeline: simT => generalStart + Math.max(0, Math.min(CYCLE_GENERAL_MINUTES, simT)) };
}
