import { RACE_BOARDS } from './broadcast-graphics-types';
import type { Game } from '../sim/engine';
import type { Contest, Kind } from '../sim/types';
import { pickSpotlight } from './observer-rundown';
import { airableShot } from './broadcast-graphics';
import { tonightIds } from '../shared/primary-schedule';
import { leadMargin } from './format';
import type { AutoFeedItem, AutoFeedSource, AutoFeedState, CalledChance, FeedSlot, RandomOffice, RandomRaceOptions, Shot, TransitionKind } from './broadcaster-types';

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
    ...(randomKindOf(source) === 'race' ? { randomRaces: randomRaceOptionsOf({}) } : {}),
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
export function updateFeedItem(state: AutoFeedState, id: string, patch: Partial<Pick<AutoFeedItem, 'seconds' | 'transition' | 'raceSeconds'>> & { randomRaces?: Partial<RandomRaceOptions> }): AutoFeedState {
  if (!state.items.some(item => item.id === id)) return state;
  const items = state.items.map(item => item.id !== id ? item : {
    ...item,
    ...(patch.seconds === undefined ? {} : { seconds: Math.max(3, Math.min(600, patch.seconds)) }),
    ...(patch.transition === undefined ? {} : { transition: patch.transition }),
    ...(patch.raceSeconds === undefined || !isRandomItem(item) ? {} : { raceSeconds: clampRaceSeconds(patch.raceSeconds) }),
    ...(patch.randomRaces === undefined || randomKindOf(item.source) !== 'race' ? {} : { randomRaces: { ...randomRaceOptionsOf(item), ...patch.randomRaces } }),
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
  if (source.kind === 'shot') return autoShot(game, source.shot);
  const race = (contestId: string): Shot => tonight ? { kind: 'race', contestId, tonight: true } : { kind: 'race', contestId };
  const tonight = tonightIds(game);
  const onTonight = (contestId: string) => !tonight || tonight.has(contestId);
  const avoidId = avoid?.kind === 'race' ? avoid.contestId : null;
  if (source.slot === 'closest') {
    if (game.contests.some(contest => contest.primary)) {
      const primary = game.contests.filter(contest => contest.primary && onTonight(contest.id) && contest.closeT <= game.t && !game.calls.has(contest.id)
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
      return pick ? race(pick.id) : null;
    }
    const exclude = new Set(avoidId ? [avoidId] : []);
    const pick = pickSpotlight(game, exclude, 2)[0];
    return pick ? race(pick.contestId) : null;
  }
  // Random races picks with a per-period history and a seed, so it is not a pure lookup: see nextRandomRace.
  if (source.slot === 'random') return null;
  if (source.slot === 'latestCall') {
    const call = [...game.calls.values()]
      .filter(item => item.verdict !== 'retracted' && onTonight(item.contestId))
      .sort((a, b) => b.t - a.t || a.contestId.localeCompare(b.contestId))[0];
    return call ? race(call.contestId) : null;
  }
  const closed = game.contests
    .filter(contest => contest.closeT <= game.t && onTonight(contest.id) && (game.contests.some(item => item.primary) ? contest.primary : !contest.primary))
    .sort((a, b) => b.closeT - a.closeT || importance(game, b.id) - importance(game, a.id) || a.id.localeCompare(b.id));
  const contest = closed.find(item => item.id !== avoidId) ?? closed[0];
  return contest ? race(contest.id) : null;
}

/** What the auto feed may air for a saved or picked shot, or null to skip it. On a primary night race graphics are
 *  about tonight's races only and nothing previews a later night. Overviews (the delegate count) keep past nights.
 *  A producer's own takes do not pass through here. */
export function autoShot(game: Game, requested: Shot): Shot | null {
  const shot = airableShot(requested, game);
  const tonight = shot && tonightIds(game);
  if (!shot || !tonight) return shot;
  const states = () => new Set(game.contests.filter(contest => tonight.has(contest.id)).map(contest => contest.state));
  if (shot.kind === 'race') return tonight.has(shot.contestId) ? { ...shot, tonight: true } : null;
  if (shot.kind === 'house-state') return states().has(shot.state) ? shot : null;
  if (shot.kind !== 'board') return shot;
  if (shot.board === 'comingUp') return null;
  if (RACE_BOARDS.has(shot.board)) return shot.contestId && tonight.has(shot.contestId) ? shot : null;
  if (shot.board === 'stateRoundup' && shot.state !== undefined && !states().has(shot.state)) return null;
  return { ...shot, tonight: true };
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
  const tonight = tonightIds(game);
  return game.contests
    .filter(contest => contest.closeT <= game.t && (!tonight || tonight.has(contest.id)) && (primaryNight ? contest.primary : !contest.primary)
      && (contest.total > 0 || game.t - contest.closeT <= 120))
    .map(contest => contest.id)
    .sort();
}

/** The state of one run of the random races item. `played` holds this period's races (nobody repeats until all
 *  have had a turn); `last` survives period boundaries so the same race never follows itself. */
export type RandomRun = { itemId: string; startT: number; picks: number; played: string[]; last: string | null;
  /** The last pick was a called-race check-in (see randomRacePick). */ lastCalled?: boolean };

/** Start a fresh period for an item. `last` carries over from the previous period. */
export function startRandomRun(previous: RandomRun | null, itemId: string, t: number): RandomRun {
  return { itemId, startT: Math.floor(t), picks: 0, played: [], last: previous?.last ?? null, lastCalled: previous?.lastCalled ?? false };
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

/** States a random roundup may show. Primary night: any state with a race tonight. Election night: any state
 *  with a closed poll. */
export function randomStateCandidates(game: Game): string[] {
  const primaryNight = game.contests.some(contest => contest.primary);
  const tonight = tonightIds(game);
  return [...new Set(game.contests
    .filter(contest => primaryNight ? contest.primary && tonight!.has(contest.id) : !contest.primary && contest.closeT <= game.t)
    .map(contest => contest.state))].sort();
}

// ── Random races filters ──────────────────────────────────────────────────────────────────────────────────────────
// Each filter is a preference. A pick takes the first tier that has a usable race: 1 every filter; 2 drops the close
// race and vote-in limits; 3 also drops the office filter; 4 any closed race. Only when tier 4 is empty is there
// nothing to show, and the feed skips that item.

export const RANDOM_OFFICES: readonly { id: RandomOffice; label: string }[] = [
  { id: 'PRES', label: 'President' }, { id: 'SEN', label: 'Senate' }, { id: 'GOV', label: 'Governor' }, { id: 'HOU', label: 'House' },
];
export const RANDOM_RACE_DEFAULTS: RandomRaceOptions = { calledChance: 'occasional', offices: ['PRES', 'SEN', 'GOV', 'HOU'], closeWithin: 0, minVoteIn: 0 };
/** Share of picks that are called-race check-ins, in the long run. */
export const CALLED_SHARE: Record<CalledChance, number> = { occasional: 0.2, frequent: 1 / 3, off: 0 };

/** The filters of a random races item. Items saved before the filters existed get the defaults. */
export function randomRaceOptionsOf(item: Pick<AutoFeedItem, 'randomRaces'>): RandomRaceOptions {
  const saved = item.randomRaces;
  return { ...RANDOM_RACE_DEFAULTS, ...saved, offices: saved?.offices ? [...saved.offices] : [...RANDOM_RACE_DEFAULTS.offices] };
}

/** The office a race belongs to. Electoral votes by district count as President. */
export function officeOf(kind: Kind): RandomOffice { return kind === 'PRES_CD' ? 'PRES' : kind; }

/** Close: the margin is within `points` of the vote counted. A race with no votes yet is not close. */
export function isCloseRace(contest: Contest, points: number): boolean { return contest.total > 0 && leadMargin(contest) * 100 <= points; }

/** Whether the desk has called a race: a desk projection (aired or not) or a player call that was not retracted. A
 *  retracted call is uncalled again. Reads the desk's full game, not the on-air view (which only holds aired calls). */
export function isCalledRace(game: Game, contestId: string): boolean {
  const call = game.calls.get(contestId);
  return game.deskCallFor(contestId) !== null || (!!call && call.verdict !== 'retracted');
}

export type RandomTier = 1 | 2 | 3 | 4;
const RANDOM_TIERS: readonly RandomTier[] = [1, 2, 3, 4];

function tierMatches(tier: RandomTier, options: RandomRaceOptions): (contest: Contest) => boolean {
  const offices = new Set<string>(options.offices);
  return contest => (tier >= 3 || offices.has(officeOf(contest.kind)))
    && (tier >= 2 || ((options.closeWithin === 0 || isCloseRace(contest, options.closeWithin)) && (options.minVoteIn === 0 || contest.pctIn >= options.minVoteIn / 100)));
}

type RandomPools = { uncalled: string[]; called: string[] };
/** The races a tier may show, split by whether the desk has called them. Null when the tier has nothing usable: an
 *  uncalled race, or a called one when check-ins are on or on the last tier. `allowLast` lets the race just aired in. */
function tierPools(game: Game, ids: readonly string[], tier: RandomTier, options: RandomRaceOptions, last: string | null, allowLast: boolean): RandomPools | null {
  const matches = tierMatches(tier, options);
  const races = ids.filter(id => (allowLast || id !== last) && matches(game.byId.get(id)!));
  const uncalled = races.filter(id => !isCalledRace(game, id));
  const called = races.filter(id => isCalledRace(game, id));
  const usable = uncalled.length > 0 || (called.length > 0 && (CALLED_SHARE[options.calledChance] > 0 || tier === 4));
  return usable ? { uncalled, called } : null;
}

export type RandomRacePick = { contestId: string; run: RandomRun; called: boolean; tier: RandomTier };

/** Choose the next race for a running period. Each pick rolls for a called-race check-in: after an uncalled pick the
 *  odds are share / (1 - share), so called picks make up `share` of all picks and never run back to back while an
 *  uncalled race is ready. Each pool keeps the no-repeat rule. `rand` is consumed in a fixed order (same seed, same pick). */
export function randomRacePick(game: Game, options: RandomRaceOptions, run: RandomRun, rand: () => number): RandomRacePick | null {
  const ids = randomRaceCandidates(game);
  const share = CALLED_SHARE[options.calledChance];
  const odds = share / (1 - share);
  // First look for a tier with a race other than the one just aired; only if there is none may it repeat.
  for (const allowLast of [false, true]) {
    for (const tier of RANDOM_TIERS) {
      const pools = tierPools(game, ids, tier, options, run.last, allowLast);
      if (!pools) continue;
      const roll = rand();
      const useCalled = pools.called.length > 0 && (pools.uncalled.length === 0 || (!run.lastCalled && roll < odds));
      const next = pickRandomRace(useCalled ? pools.called : pools.uncalled, run, rand);
      if (next) return { contestId: next.contestId, run: { ...next.run, lastCalled: useCalled }, called: useCalled, tier };
    }
  }
  return null;
}

/** A line for the producer when a pick widened past the filters, or null. */
export function widenedNote(pick: RandomRacePick, options: RandomRaceOptions): string | null {
  if (pick.tier === 2 && (options.closeWithin > 0 || options.minVoteIn > 0)) return 'No race meets the close-race or vote-in limit, so any race in these offices is showing.';
  if (pick.tier === 3 && options.offices.length < RANDOM_OFFICES.length) return 'No race in these offices is ready, so races from any office are showing.';
  if (pick.tier === 4) return pick.called ? 'No uncalled race is ready, so a called race is showing.' : 'Nothing matches the filters, so a race from any office is showing.';
  return null;
}

export type RandomPick = { id: string; run: RandomRun; tier: RandomTier; note: string | null };
/** Next pick for the running period (a race or a state): the id plus the advanced run, or null when none is eligible. */
export function nextRandomPick(game: Game, kind: RandomKind, run: RandomRun, options: RandomRaceOptions = RANDOM_RACE_DEFAULTS): RandomPick | null {
  const rand = seededRandom(randomSeed(game.scenario.seed, run));
  if (kind === 'state') {
    const states = randomStateCandidates(game);
    const reporting = new Set(game.contests.filter(c => c.primary && tonightIds(game)!.has(c.id) && (c.total > 0 || isCalledRace(game, c.id))).map(c => c.state));
    const next = pickRandomRace(game.contests.some(c => c.primary) ? states.filter(state => reporting.has(state)) : states, run, rand);
    return next && { id: next.contestId, run: next.run, tier: 1, note: null };
  }
  const pick = randomRacePick(game, options, run, rand);
  return pick && { id: pick.contestId, run: pick.run, tier: pick.tier, note: widenedNote(pick, options) };
}

/** Next race for the running period (see nextRandomPick). */
export function nextRandomRace(game: Game, run: RandomRun, options?: RandomRaceOptions): { contestId: string; run: RandomRun } | null {
  const next = nextRandomPick(game, 'race', run, options);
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
