import type { Game } from '../sim/engine';
import type { ObserverEvent } from '../sim/observer-types';
import { closingsAt } from './election-bulletins';
import { tickerForEvent } from './observer-ticker';
import type { AirMethod, BroadcastRecap, FeedItem, FeedState, HoldRules, ShotLogEntry } from './broadcaster-types';

/** Start with an empty desk and ticker. */
export function emptyFeed(): FeedState { return { items: [], closedHeadlines: [] }; }

/** Add newly polled desk events without changing the previous feed. */
export function applyEvents(state: FeedState, events: ObserverEvent[], game: Game, station: string): FeedState {
  const items = [...state.items];
  let closedHeadlines = [...state.closedHeadlines];
  for (const e of events) {
    if (e.kind === 'deskCall') {
      items.push({ id: e.id, t: e.t, kind: 'call', contestId: e.contestId, cand: e.cand, tier: e.tier, first: e.first, confidence: e.confidence, status: 'new' });
    } else if (e.kind === 'deskRetraction') {
      let index = -1;
      for (let i = items.length - 1; i >= 0; i--) { const item = items[i]; if (item.kind === 'call' && item.contestId === e.contestId) { index = i; break; } }
      const call = index >= 0 ? items[index] : undefined;
      const pulled = call?.status === 'aired';
      if (call && !pulled) items[index] = { ...call, status: 'withdrawn' };
      items.push({ id: e.id, t: e.t, kind: 'retraction', contestId: e.contestId, cand: e.cand, tier: e.tier, pulled, status: pulled ? 'new' : 'skipped' });
    } else if (e.kind === 'pollsCountdown') {
      const states = closingsAt(game, e.closeT);
      if (states.length) items.push({ id: e.id, t: e.t, kind: 'closing', closeT: e.closeT, states, status: 'new' });
    } else if (e.kind === 'pollsClosing') {
      const text = tickerForEvent(game, e, station)?.text;
      if (text) closedHeadlines = [...closedHeadlines, { id: e.id, t: e.t, text }].slice(-8);
      for (let i = 0; i < items.length; i++) { const item = items[i]; if (item.kind === 'closing' && item.status === 'new' && item.closeT <= e.t) items[i] = { ...item, status: 'missed' }; }
    } else if (e.kind === 'rivalCall') {
      items.push({ id: e.id, t: e.t, kind: 'rival', contestId: e.contestId, cand: e.cand, network: e.network, tier: e.tier, status: 'new' });
    } else {
      const contest = game.contests.find(c => c.id === e.contestId);
      if (contest) items.push({ id: e.id, t: e.t, kind: 'tooClose', contestId: e.contestId, tier: e.kind === 'deskTooClose' ? (contest.kind === 'PRES' || contest.kind === 'SEN' || contest.kind === 'GOV' ? contest.kind : 'HOU') : e.tier, status: 'new' });
    }
  }
  return { items, closedHeadlines };
}

/** Mark only items still waiting for a decision. */
export function markAired(state: FeedState, ids: string[], method: AirMethod, nowT: number): FeedState {
  const selected = new Set(ids);
  return { ...state, items: state.items.map(item => selected.has(item.id) && item.status === 'new' ? { ...item, status: 'aired', airedT: nowT, method } : item) };
}

export function markSkipped(state: FeedState, ids: string[]): FeedState {
  const selected = new Set(ids);
  return { ...state, items: state.items.map(item => selected.has(item.id) && item.status === 'new' ? { ...item, status: 'skipped' } : item) };
}

/** Mark still-pending closings whose hold the room released (played through) as handled, not missed. */
export function releaseClosings(state: FeedState, closeTs: Iterable<number>): FeedState {
  const released = new Set(closeTs);
  if (!released.size) return state;
  let changed = false;
  const items = state.items.map(item => {
    if (item.kind !== 'closing' || (item.status !== 'new' && item.status !== 'missed') || !released.has(item.closeT)) return item;
    changed = true;
    return { ...item, status: 'skipped' as const };
  });
  return changed ? { ...state, items } : state;
}

export function expireClosings(state: FeedState, nowT: number): FeedState {
  return { ...state, items: state.items.map(item => item.kind === 'closing' && item.status === 'new' && item.closeT < nowT ? { ...item, status: 'missed' } : item) };
}

export function pending(state: FeedState): FeedItem[] { return state.items.filter(item => item.status === 'new').sort((a, b) => a.t - b.t); }
export function pendingCalls(state: FeedState): Extract<FeedItem, { kind: 'call' }>[] { return pending(state).filter((item): item is Extract<FeedItem, { kind: 'call' }> => item.kind === 'call'); }

export function shouldHold(state: FeedState, rules: HoldRules): boolean {
  return state.items.some(item => item.status === 'new' && (item.kind === 'closing' && rules.closings || item.kind === 'call' && (rules.all || rules.major && item.tier !== 'HOU')));
}

/** Summarize the aired program and desk decisions. */
export function recap(state: FeedState, game: Game, shots: ShotLogEntry[], bannersWritten: number): BroadcastRecap {
  const methods: AirMethod[] = ['graphic', 'banner', 'crawl', 'batch', 'auto'];
  const airedCalls = state.items.filter((item): item is Extract<FeedItem, { kind: 'call' }> => item.kind === 'call' && item.status === 'aired');
  const callsByMethod = Object.fromEntries(methods.map(method => [method, 0])) as Record<AirMethod, number>;
  for (const call of airedCalls) if (call.method) callsByMethod[call.method]++;
  const delays = airedCalls.map(call => (call.airedT ?? call.t) - call.t).sort((a, b) => a - b);
  const medianDelayMin = delays.length ? delays.length % 2 ? delays[Math.floor(delays.length / 2)] : (delays[delays.length / 2 - 1] + delays[delays.length / 2]) / 2 : null;
  const firstOnAir = airedCalls.filter(call => {
    const contest = game.byId.get(call.contestId);
    return call.first && call.airedT !== undefined && !!contest && contest.rivalCalls.every(rival => rival == null || call.airedT! < rival.t);
  }).length;
  const counts = new Map<string, number>();
  for (const entry of shots) if (entry.shot.kind === 'race') counts.set(entry.shot.contestId, (counts.get(entry.shot.contestId) ?? 0) + 1);
  const topRaces = [...counts].map(([contestId, count]) => ({ contestId, shots: count })).sort((a, b) => b.shots - a.shots || a.contestId.localeCompare(b.contestId)).slice(0, 5);
  return {
    callsAired: airedCalls.length, callsByMethod, firstOnAir, medianDelayMin,
    correctionsAired: state.items.filter(item => item.kind === 'retraction' && item.status === 'aired').length,
    savedByWaiting: state.items.filter(item => item.kind === 'call' && item.status === 'withdrawn').length,
    countdownsRun: state.items.filter(item => item.kind === 'closing' && item.status === 'aired').length,
    topRaces, bannersWritten,
  };
}
