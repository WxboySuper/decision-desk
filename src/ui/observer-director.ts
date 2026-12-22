import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import type { ObserverEvent, ObserverTier } from '../sim/observer-types';
import { emptyTracker, isPrimaryNight, pickups, scanEvents } from './broadcast-graphics';
import { mostRecentClosing } from './broadcast-graphics';
import type { BoardKind, ContestKind, EventTracker, NightEvent } from './broadcast-graphics-types';
import { closingsAt, type PollClosing } from './election-bulletins';
import { CallPresentationQueue, type PresidentialAnnouncement } from './presidential-projection';

/** One thing the director wants on air. */
export type DirectorItem =
  | { id: string; kind: 'call'; contestId: string; cand: number; tier: ObserverTier; first: boolean }
  | { id: string; kind: 'president'; contestId: string; cand: number; tier: 'PRES'; announcement: PresidentialAnnouncement }
  | { id: string; kind: 'retraction'; contestId: string; cand: number; tier: ObserverTier }
  | { id: string; kind: 'batch'; contestIds: string[]; tier: 'HOU' }
  /** The polls-closing countdown. It airs five seconds of sim time before the polls close. */
  | { id: string; kind: 'closing'; closeT: number; states: PollClosing[]; tier: 'PRES' };

export type ObserverDirectorItem = DirectorItem | { id: string; kind: 'event'; event: NightEvent; tier: ObserverTier };

export type ObserverEventCurationState = { lastHouseFlipT: number; contestKinds: ReadonlyMap<string, ContestKind> };
export const emptyObserverEventCuration = (game?: Game): ObserverEventCurationState => ({
  lastHouseFlipT: Number.NEGATIVE_INFINITY,
  contestKinds: new Map(game?.contests.map(contest => [contest.id, contest.kind]) ?? []),
});

/** Select the event cards that make sense for the automatic observer broadcast. */
export function observerEventItems(events: NightEvent[], state: ObserverEventCurationState): { items: ObserverDirectorItem[]; state: ObserverEventCurationState } {
  const items: ObserverDirectorItem[] = [];
  let lastHouseFlipT = state.lastHouseFlipT;
  for (const event of events) {
    const contestKind = event.contestId ? state.contestKinds.get(event.contestId) : undefined;
    const office = event.chamber ?? (contestKind === 'PRES_CD' ? 'PRES' : contestKind);
    const eligibleOffice = office === 'PRES' || office === 'SEN' || office === 'GOV';
    const tier: ObserverTier = office === 'PRES' ? 'PRES' : office === 'SEN' ? 'SEN' : office === 'GOV' ? 'GOV' : 'HOU';
    if (event.kind === 'voteDrop') continue;
    if (event.kind === 'control' || event.kind === 'milestone' || event.kind === 'splitTicket') {
      items.push({ id: event.id, kind: 'event', event, tier: event.kind === 'milestone' ? 'PRES' : tier });
      continue;
    }
    if (event.kind === 'flip') {
      if (office === 'HOU') {
        if (event.t - lastHouseFlipT < 10) continue;
        lastHouseFlipT = event.t;
      } else if (!eligibleOffice) continue;
      items.push({ id: event.id, kind: 'event', event, tier });
      continue;
    }
    if ((event.kind === 'upset' || event.kind === 'leadChange') && eligibleOffice) {
      items.push({ id: event.id, kind: 'event', event, tier });
    }
  }
  return { items, state: { lastHouseFlipT, contestKinds: state.contestKinds } };
}

export type ObserverBoardRotation = { nextIndex: number; lastClosingShown?: number };
export const emptyObserverBoardRotation = (): ObserverBoardRotation => ({ nextIndex: 0 });
const OBSERVER_BOARD_ORDER: BoardKind[] = ['asWeStand', 'closest', 'pickups', 'stillCounting', 'comingUp', 'topOfHour'];

/** Pick the next board allowed by the current election-night state. */
export function pickObserverBoard(game: Game, state: ObserverBoardRotation): { kind: BoardKind | null; state: ObserverBoardRotation } {
  const closed = mostRecentClosing(game);
  if (closed !== undefined && closed !== state.lastClosingShown) {
    return { kind: 'justClosed', state: { ...state, lastClosingShown: closed } };
  }
  const lastClosing = Math.max(...game.contests.map(contest => contest.closeT), Number.NEGATIVE_INFINITY);
  if (!game.contests.some(contest => contest.closeT <= game.t)) return { kind: null, state };
  // The seat board is As we stand on election nights and the primary night board during a primary season.
  const seat: BoardKind = isPrimaryNight(game) ? 'primaryNight' : 'asWeStand';
  const allowed = new Set<BoardKind>(['closest', 'stillCounting', seat]);
  if (pickups(game).rows.length) allowed.add('pickups');
  if (game.t < lastClosing) allowed.add('comingUp');
  const minuteOfHour = ((game.t % 60) + 60) % 60;
  if (game.t >= 0 && minuteOfHour < 10) allowed.add('topOfHour');
  for (let offset = 0; offset < OBSERVER_BOARD_ORDER.length; offset++) {
    const index = (state.nextIndex + offset) % OBSERVER_BOARD_ORDER.length;
    const kind = OBSERVER_BOARD_ORDER[index] === 'asWeStand' ? seat : OBSERVER_BOARD_ORDER[index];
    if (allowed.has(kind)) return { kind, state: { ...state, nextIndex: (index + 1) % OBSERVER_BOARD_ORDER.length } };
  }
  return { kind: null, state };
}

/** How a burst of calls reaches air: every race gets its own graphic, or minor races share one card. */
export type CallMode = 'each' | 'batch';

const TIER_RANK: Record<ObserverTier, number> = { PRES: 0, SEN: 1, GOV: 2, HOU: 3 };

/** Within one burst the biggest races air first; a stable sort keeps the desk's own order otherwise. */
export function orderBurst<T extends { tier: ObserverTier }>(items: T[]): T[] {
  return items.map((item, index) => ({ item, index })).sort((a, b) => TIER_RANK[a.item.tier] - TIER_RANK[b.item.tier] || a.index - b.index).map(x => x.item);
}

/** In batch mode, two or more House calls in the same burst share one card; everything else airs on its own. */
export function batchBurst(items: DirectorItem[], mode: CallMode): DirectorItem[] {
  if (mode !== 'batch') return items;
  const minor = items.filter((i): i is Extract<DirectorItem, { kind: 'call' }> => i.kind === 'call' && i.tier === 'HOU');
  if (minor.length < 2) return items;
  const batch: DirectorItem = { id: `batch:${minor[0].id}`, kind: 'batch', contestIds: minor.map(i => i.contestId), tier: 'HOU' };
  const out: DirectorItem[] = [];
  let placed = false;
  for (const item of items) {
    if (item.kind === 'call' && item.tier === 'HOU') { if (!placed) { out.push(batch); placed = true; } } else out.push(item);
  }
  return out;
}

function batchObserverBurst(items: ObserverDirectorItem[], mode: CallMode): ObserverDirectorItem[] {
  if (mode !== 'batch') return items;
  const minor = items.filter((item): item is Extract<DirectorItem, { kind: 'call' }> => item.kind === 'call' && item.tier === 'HOU');
  if (minor.length < 2) return items;
  const batch: DirectorItem = { id: `batch:${minor[0].id}`, kind: 'batch', contestIds: minor.map(item => item.contestId), tier: 'HOU' };
  const out: ObserverDirectorItem[] = [];
  let placed = false;
  for (const item of items) {
    if (item.kind === 'call' && item.tier === 'HOU') { if (!placed) { out.push(batch); placed = true; } }
    else out.push(item);
  }
  return out;
}

/** Turn polled desk events into on-air items. The presentation queue supplies the 270 announcement. */
export function itemsFromEvents(events: ObserverEvent[], presentations: CallPresentationQueue, closingsFor?: (closeT: number) => PollClosing[]): DirectorItem[] {
  const out: DirectorItem[] = [];
  for (const e of events) {
    if (e.kind === 'pollsCountdown') {
      const states = closingsFor?.(e.closeT) ?? [];
      if (states.length) out.push({ id: e.id, kind: 'closing', closeT: e.closeT, states, tier: 'PRES' });
    } else if (e.kind === 'deskCall') {
      out.push({ id: e.id, kind: 'call', contestId: e.contestId, cand: e.cand, tier: e.tier, first: e.first });
      presentations.present([e.contestId]);
      for (const entry of presentations.entries) {
        if (entry.kind === 'president') out.push({ id: `${e.id}:270`, kind: 'president', contestId: entry.contestId, cand: e.cand, tier: 'PRES', announcement: entry.announcement });
      }
      presentations.entries = [];
    } else if (e.kind === 'deskRetraction') {
      out.push({ id: e.id, kind: 'retraction', contestId: e.contestId, cand: e.cand, tier: e.tier });
    }
  }
  return out;
}

/** Turns the desk's event stream into an on-air queue. It pauses the clock the moment something is queued
 *  and records that the night should resume; the desk resumes it once every graphic has cleared. */
export function useObserverDirector(game: Game, bulletinHolding: () => boolean, mode: CallMode, onEvents?: (events: ObserverEvent[]) => void) {
  const queue = useRef<ObserverDirectorItem[]>([]);
  const resume = useRef(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const events = useRef(onEvents);
  events.current = onEvents;
  const presentations = useMemo(() => new CallPresentationQueue(game), [game]);
  const graphicsTracker = useRef<EventTracker>(emptyTracker());
  const curation = useRef<ObserverEventCurationState>(emptyObserverEventCuration(game));
  const lastGraphicsScan = useRef(Number.NEGATIVE_INFINITY);
  const [, refresh] = useState(0);
  useEffect(() => game.subscribe(() => {
    const { events: polled } = game.observerEvents();
    if (polled.length) events.current?.(polled);
    const incoming: ObserverDirectorItem[] = polled.length ? itemsFromEvents(polled, presentations, closeT => closingsAt(game, closeT)) : [];
    const now = Date.now();
    if (now - lastGraphicsScan.current >= 500) {
      lastGraphicsScan.current = now;
      const scanned = scanEvents(graphicsTracker.current, game, game);
      graphicsTracker.current = scanned.tracker;
      const curated = observerEventItems(scanned.events, curation.current);
      curation.current = curated.state;
      incoming.push(...curated.items);
    }
    if (!incoming.length) return;
    const orderedIncoming = batchObserverBurst(orderBurst(incoming), modeRef.current);
    const wasEmpty = queue.current.length === 0;
    const [head, ...rest] = queue.current;
    queue.current = head ? [head, ...batchObserverBurst(orderBurst([...rest, ...orderedIncoming]), modeRef.current)] : orderedIncoming;
    if (wasEmpty) {
      resume.current = resume.current || game.playing || bulletinHolding();
      if (game.playing) game.setPlaying(false);
    }
    refresh(v => v + 1);
  }), [game, bulletinHolding, presentations]);
  const dismiss = useCallback(() => { queue.current = queue.current.slice(1); refresh(v => v + 1); }, []);
  /** True once, after the queue has emptied, if the night was running before the graphics took over. */
  const takeResume = useCallback(() => { const r = resume.current; resume.current = false; return r; }, []);
  const hasPending = useCallback(() => queue.current.length > 0, []);
  return { current: queue.current[0] ?? null, count: queue.current.length, dismiss, takeResume, hasPending };
}

/** Broadcast view rotation: the chambers the night covers, in air order. */
export function rotationViews(game: Game): ('president' | 'senate' | 'governors' | 'house')[] {
  const m = game.scenario.modes;
  return [m.pres && 'president', m.sen && 'senate', m.gov && 'governors', m.hou && 'house'].filter(Boolean) as ('president' | 'senate' | 'governors' | 'house')[];
}
