import type { Game } from '../sim/engine';
import type { OnAir } from './broadcaster-types';

/** A read-only picture of the current returns for the Up next monitor. Static scenario data is shared. */
export function snapshotOnAir(game: Game): Game {
  const deskCalls = new Map(game.contests.map(contest => [contest.id, game.deskCallFor(contest.id)] as const));
  const copy = Object.assign(Object.create(Object.getPrototypeOf(game)) as Game, game, {
    calls: new Map([...game.calls].map(([id, call]) => [id, { ...call }])),
    deskCallFor: (id: string) => deskCalls.get(id) ?? null,
    tooCloseCalls: new Map(game.tooCloseCalls),
    rivalTooCloseCalls: game.rivalTooCloseCalls.map(calls => new Map(calls)),
    starred: new Set(game.starred),
    playing: false,
  });
  copy.contests = game.contests.map(contest => ({
    ...contest,
    votes: [...contest.votes],
    hist: [...contest.hist],
    drops: contest.drops?.slice(),
    rivalCalls: [...contest.rivalCalls],
    rivalPending: [...contest.rivalPending],
    units: contest.units.map(unit => ({ ...unit, rep: [...unit.rep], repT: unit.repT.map(votes => [...votes]) })),
  }));
  copy.byId = new Map(copy.contests.map(contest => [contest.id, contest]));
  copy.scenario = { ...game.scenario, contests: copy.contests };
  copy.getVersion = () => copy.version;
  copy.subscribe = () => () => {};
  return copy;
}

/** Give the program feed a game view containing only calls the player aired. */
export function makeOnAir(game: Game): OnAir {
  const airedIds = new Set<string>();
  const listeners = new Set<() => void>();
  let revision = 0;
  let cachedVersion = -1;
  let cachedRevision = -1;
  let cachedCalls = new Map(game.calls);

  const version = () => game.version + revision * 2 ** 32;
  const calls = () => {
    if (cachedVersion !== game.version || cachedRevision !== revision) {
      cachedCalls = new Map([...game.calls].filter(([id]) => airedIds.has(id)));
      cachedVersion = game.version;
      cachedRevision = revision;
    }
    return cachedCalls;
  };
  const notify = () => { for (const fn of listeners) fn(); };
  // Game notifications can arrive several times a frame while a linked room clock runs or catches up. Coalesce
  // them to the monitor refresh cadence instead of re-rendering every browser frame.
  const UI_NOTIFY_MS = 200;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastNotify = 0;
  let unsubscribeGame: (() => void) | null = null;
  const flush = () => { timer = null; lastNotify = Date.now(); notify(); };
  const schedule = () => {
    const wait = UI_NOTIFY_MS - (Date.now() - lastNotify);
    if (wait <= 0) {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      flush();
    } else if (timer === null) timer = setTimeout(flush, wait);
  };

  const view = new Proxy(game, {
    get(target, property, receiver) {
      if (property === 'calls') return calls();
      if (property === 'version') return version();
      if (property === 'getVersion') return version;
      if (property === 'subscribe') return (fn: () => void) => {
        listeners.add(fn);
        if (!unsubscribeGame) unsubscribeGame = target.subscribe(schedule);
        return () => {
          listeners.delete(fn);
          if (!listeners.size && unsubscribeGame) {
            unsubscribeGame();
            unsubscribeGame = null;
            if (timer !== null) { clearTimeout(timer); timer = null; }
          }
        };
      };
      return Reflect.get(target, property, receiver);
    },
    set(target, property, value, receiver) {
      if (property === 'version') {
        target.version = Number(value) - revision * 2 ** 32;
        return true;
      }
      return Reflect.set(target, property, value, receiver);
    },
  }) as Game;

  const change = (ids: readonly string[], add: boolean) => {
    let changed = false;
    for (const id of ids) {
      if (add ? !airedIds.has(id) : airedIds.has(id)) {
        if (add) airedIds.add(id); else airedIds.delete(id);
        changed = true;
      }
    }
    if (changed) { if (timer !== null) { clearTimeout(timer); timer = null; } lastNotify = Date.now(); revision++; notify(); }
  };

  return {
    game: view,
    air: ids => change(ids, true),
    unair: ids => change(ids, false),
    isAired: id => airedIds.has(id),
    aired: () => new Set(airedIds),
  };
}
