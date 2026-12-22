import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { pickSpotlight } from './observer-rundown';
import { shotAvailable } from './broadcast-graphics';
import type { AutoFeedItem, AutoFeedSource, AutoFeedState, FeedSlot, Shot, TransitionKind } from './broadcaster-types';

/** Start an empty looping playlist. */
export function emptyAutoFeed(): AutoFeedState { return { items: [], index: 0, seq: 1 }; }

/** Append a source with the next stable id. */
export function addFeedItem(state: AutoFeedState, source: AutoFeedSource, opts: { seconds?: number; transition?: TransitionKind } = {}): AutoFeedState {
  const item: AutoFeedItem = {
    id: `feed-${state.seq}`,
    source: source.kind === 'shot' ? { kind: 'shot', shot: { ...source.shot } } : { ...source },
    seconds: opts.seconds ?? 15,
    transition: opts.transition ?? 'dissolve',
  };
  return { ...state, items: [...state.items, item], seq: state.seq + 1 };
}

/** Remove an item while keeping the same source on air when possible. */
export function removeFeedItem(state: AutoFeedState, id: string): AutoFeedState {
  const removed = state.items.findIndex(item => item.id === id);
  if (removed < 0) return state;
  const items = state.items.filter(item => item.id !== id);
  const index = items.length === 0 ? 0 : Math.max(0, Math.min(items.length - 1, state.index - (removed < state.index ? 1 : 0)));
  return { ...state, items, index };
}

/** Swap an item with its neighbour, without wrapping. */
export function moveFeedItem(state: AutoFeedState, id: string, delta: -1 | 1): AutoFeedState {
  const from = state.items.findIndex(item => item.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= state.items.length) return state;
  const items = [...state.items];
  [items[from], items[to]] = [items[to]!, items[from]!];
  const index = state.index === from ? to : state.index === to ? from : state.index;
  return { ...state, items, index };
}

/** Change an item's dwell or transition. */
export function updateFeedItem(state: AutoFeedState, id: string, patch: Partial<Pick<AutoFeedItem, 'seconds' | 'transition'>>): AutoFeedState {
  if (!state.items.some(item => item.id === id)) return state;
  const items = state.items.map(item => item.id !== id ? item : {
    ...item,
    ...(patch.seconds === undefined ? {} : { seconds: Math.max(3, Math.min(600, patch.seconds)) }),
    ...(patch.transition === undefined ? {} : { transition: patch.transition }),
  });
  return { ...state, items };
}

/** Read the item currently playing. */
export function currentFeedItem(state: AutoFeedState): AutoFeedItem | null { return state.items[state.index] ?? null; }

/** Advance to the next item, looping at the end. */
export function stepFeed(state: AutoFeedState): AutoFeedState {
  return state.items.length ? { ...state, index: (state.index + 1) % state.items.length } : state;
}

/** Select an item by id. */
export function jumpTo(state: AutoFeedState, id: string): AutoFeedState {
  const index = state.items.findIndex(item => item.id === id);
  return index < 0 ? state : { ...state, index };
}

function importance(game: Game, contestId: string): number {
  const contest = game.byId.get(contestId);
  if (!contest) return 0;
  switch (contest.kind) {
    case 'PRES':
    case 'PRES_CD': return 10_000 + contest.ev;
    case 'SEN': return 300;
    case 'GOV': return 200;
    case 'HOU': return 100;
  }
}

/** Resolve a smart slot against the current game state. */
export function resolveSource(game: Game, source: AutoFeedSource, avoid?: Shot | null): Shot | null {
  if (source.kind === 'shot') return shotAvailable(source.shot, game) ? source.shot : null;
  const avoidId = avoid?.kind === 'race' ? avoid.contestId : null;
  if (source.slot === 'closest') {
    if (game.contests.some(contest => contest.primary)) {
      const primary = game.contests.filter(contest => contest.primary && contest.closeT <= game.t && !game.calls.has(contest.id)
        && (contest.total > 0 || game.t - contest.closeT <= 120))
        .sort((a, b) => {
          const margin = (contest: Contest) => {
            const votes = [...contest.votes].sort((x, y) => y - x);
            const counted = votes[0]! + (votes[1] ?? 0);
            return counted > 0 ? (votes[0]! - votes[1]!) / counted : 1;
          };
          return margin(a) - margin(b) || b.pctIn - a.pctIn || a.id.localeCompare(b.id);
        });
      const pick = primary.find(contest => contest.id !== avoidId) ?? primary[0];
      return pick ? { kind: 'race', contestId: pick.id } : null;
    }
    const exclude = new Set(avoidId ? [avoidId] : []);
    const pick = pickSpotlight(game, exclude, 2)[0];
    return pick ? { kind: 'race', contestId: pick.contestId } : null;
  }
  if (source.slot === 'latestCall') {
    const call = [...game.calls.values()]
      .filter(item => item.verdict !== 'retracted')
      .sort((a, b) => b.t - a.t || a.contestId.localeCompare(b.contestId))[0];
    return call ? { kind: 'race', contestId: call.contestId } : null;
  }
  const closed = game.contests
    .filter(contest => contest.closeT <= game.t && (game.contests.some(item => item.primary) ? contest.primary : !contest.primary))
    .sort((a, b) => b.closeT - a.closeT || importance(game, b.id) - importance(game, a.id) || a.id.localeCompare(b.id));
  const contest = closed.find(item => item.id !== avoidId) ?? closed[0];
  return contest ? { kind: 'race', contestId: contest.id } : null;
}

/** Human-readable name for a smart slot. */
export function slotLabel(slot: FeedSlot): string {
  switch (slot) {
    case 'closest': return 'Closest race';
    case 'latestCall': return 'Latest call';
    case 'justClosed': return 'Race that just closed';
  }
}
