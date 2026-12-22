import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { pickSpotlight } from './observer-rundown';
import { airableShot } from './broadcast-graphics';
import type { AutoFeedItem, AutoFeedSource, AutoFeedState, FeedSlot, Shot, TransitionKind } from './broadcaster-types';

/** Random periods (races or states): seconds per pick (the cut) and the period length (the item's own `seconds`). */
export const RANDOM_RACE_SECONDS = 15;
export const RANDOM_PERIOD_SECONDS = 60;
const RANDOM_RACE_LIMITS = { min: 3, max: 120 } as const;

/** Start an empty looping playlist. */
export function emptyAutoFeed(): AutoFeedState { return { items: [], index: 0, seq: 1 }; }

/** A random period runs over races or over states. */
export type RandomKind = 'race' | 'state';

/** Random source: the random races slot, or a state roundup with no state picked (that is the default). */
export function randomKindOf(source: AutoFeedSource): RandomKind | null {
  if (source.kind === 'slot') return source.slot === 'random' ? 'race' : null;
  const shot = source.shot;
  return shot.kind === 'board' && shot.board === 'stateRoundup' && shot.state === undefined ? 'state' : null;
}
export const isRandomSource = (source: AutoFeedSource): boolean => randomKindOf(source) !== null;
/** Whether an item is a random period (races or states). */
export const isRandomItem = (item: AutoFeedItem | null | undefined): boolean => !!item && isRandomSource(item.source);

/** Append a source with the next stable id. */
export function addFeedItem(state: AutoFeedState, source: AutoFeedSource, opts: { seconds?: number; transition?: TransitionKind; raceSeconds?: number } = {}): AutoFeedState {
  const random = isRandomSource(source);
  const item: AutoFeedItem = {
    id: `feed-${state.seq}`,
    source: source.kind === 'shot' ? { kind: 'shot', shot: { ...source.shot } } : { ...source },
    seconds: opts.seconds ?? (random ? RANDOM_PERIOD_SECONDS : 15),
    transition: opts.transition ?? 'dissolve',
    ...(random ? { raceSeconds: clampRaceSeconds(opts.raceSeconds ?? RANDOM_RACE_SECONDS) } : {}),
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

function clampRaceSeconds(seconds: number): number { return Math.max(RANDOM_RACE_LIMITS.min, Math.min(RANDOM_RACE_LIMITS.max, seconds)); }

/** Change an item's dwell or transition; `raceSeconds` only applies to the random races item. */
export function updateFeedItem(state: AutoFeedState, id: string, patch: Partial<Pick<AutoFeedItem, 'seconds' | 'transition' | 'raceSeconds'>>): AutoFeedState {
  if (!state.items.some(item => item.id === id)) return state;
  const items = state.items.map(item => item.id !== id ? item : {
    ...item,
    ...(patch.seconds === undefined ? {} : { seconds: Math.max(3, Math.min(600, patch.seconds)) }),
    ...(patch.transition === undefined ? {} : { transition: patch.transition }),
    ...(patch.raceSeconds === undefined || !isRandomItem(item) ? {} : { raceSeconds: clampRaceSeconds(patch.raceSeconds) }),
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
  if (source.kind === 'shot') return airableShot(source.shot, game);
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
  // Random races picks with a per-period history and a seed, so it is not a pure lookup: see nextRandomRace.
  if (source.slot === 'random') return null;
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
    case 'random': return 'Random races';
  }
}

// ── Random races ─────────────────────────────────────────────────────────────────────────────────────────────────
// Randomness here is UI-only: it never touches the sim's RNG, so a replayed night is unchanged. The picks are
// seeded from the scenario seed, the item and the period start, so every crew browser that starts the period at
// the same sim minute shows the same races.

/** Closed races the random cut may show, by id. Same primary/general split and "something to show" rule as the
 *  other smart slots. */
export function randomRaceCandidates(game: Game): string[] {
  const primaryNight = game.contests.some(contest => contest.primary);
  return game.contests
    .filter(contest => contest.closeT <= game.t && (primaryNight ? contest.primary : !contest.primary)
      && (contest.total > 0 || game.t - contest.closeT <= 120))
    .map(contest => contest.id)
    .sort();
}

/** The state of one run of the random races item. `played` holds this period's races (nobody repeats until all
 *  have had a turn); `last` survives period boundaries so the same race never follows itself. */
export type RandomRun = { itemId: string; startT: number; picks: number; played: string[]; last: string | null };

/** Start a fresh period for an item. `last` carries over from the previous period. */
export function startRandomRun(previous: RandomRun | null, itemId: string, t: number): RandomRun {
  return { itemId, startT: Math.floor(t), picks: 0, played: [], last: previous?.last ?? null };
}

/** Choose the next race. Pure: `rand` returns a number in [0, 1). Returns null when nothing is eligible. */
export function pickRandomRace(eligible: readonly string[], run: RandomRun, rand: () => number): { contestId: string; run: RandomRun } | null {
  if (!eligible.length) return null;
  // Races that have not had a turn this round, and never the race that just aired.
  let played = run.played;
  let pool = eligible.filter(id => !played.includes(id) && id !== run.last);
  if (!pool.length) { played = []; pool = eligible.filter(id => id !== run.last); } // everyone has had a turn: new round
  if (!pool.length) pool = [...eligible]; // a single race: it repeats, and the cut is a no-op
  const contestId = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))]!;
  return { contestId, run: { ...run, picks: run.picks + 1, played: [...played, contestId], last: contestId } };
}

/** The seed for the next pick of a run. */
export function randomSeed(gameSeed: string, run: RandomRun): string {
  return `${gameSeed}|random-races|${run.itemId}|${run.startT}|${run.picks}`;
}

/** A small deterministic generator (FNV-1a hash feeding mulberry32). Not the sim's RNG. */
export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** States a random roundup may show. Primary night: any state with a race that night. Election night: any state
 *  with a closed poll. */
export function randomStateCandidates(game: Game): string[] {
  const primaryNight = game.contests.some(contest => contest.primary);
  return [...new Set(game.contests
    .filter(contest => primaryNight ? contest.primary : !contest.primary && contest.closeT <= game.t)
    .map(contest => contest.state))].sort();
}

/** Next pick for the running period (a race or a state): the id plus the advanced run, or null when none is eligible. */
export function nextRandomPick(game: Game, kind: RandomKind, run: RandomRun): { id: string; run: RandomRun } | null {
  const candidates = kind === 'race' ? randomRaceCandidates(game) : randomStateCandidates(game);
  const next = pickRandomRace(candidates, run, seededRandom(randomSeed(game.scenario.seed, run)));
  return next && { id: next.contestId, run: next.run };
}

/** Next race for the running period (see nextRandomPick). */
export function nextRandomRace(game: Game, run: RandomRun): { contestId: string; run: RandomRun } | null {
  const next = nextRandomPick(game, 'race', run);
  return next && { contestId: next.id, run: next.run };
}

/** The shot a random pick cuts to. */
export function randomPickShot(kind: RandomKind, id: string): Shot {
  return kind === 'race' ? { kind: 'race', contestId: id } : { kind: 'board', board: 'stateRoundup', state: id };
}

/** A state roundup with no state picked, resolved to one state now (for a manual cut or cue). Unchanged when no
 *  state is eligible yet, so the picture keeps the default closest-race state. */
export function resolveRoundupShot(game: Game, shot: Shot): Shot {
  if (shot.kind !== 'board' || shot.board !== 'stateRoundup' || shot.state !== undefined) return shot;
  const pick = nextRandomPick(game, 'state', startRandomRun(null, `manual-${Math.random().toString(36).slice(2)}`, game.t));
  return pick ? randomPickShot('state', pick.id) : shot;
}
