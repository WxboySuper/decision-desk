import { useSyncExternalStore } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';

/**
 * Lab prototype for turn-based games: the automatic "New Votes" badge.
 *
 * A race shows the badge for the whole current turn if any batch reported inside the window of the turn that
 * just ended. Ending the turn replaces that window, so old badges clear and new ones appear on their own.
 * Read state is only styling (bold = not looked at yet this turn); it never hides the badge.
 * In memory only; a refresh starts clean.
 */
let seed = '';
let readTurn = new Map<string, number>();
let snapshot: ReadonlyMap<string, number> = readTurn;
const listeners = new Set<() => void>();

function bind(game: Game) {
  if (game.scenario.seed !== seed) { seed = game.scenario.seed; readTurn = new Map(); snapshot = readTurn; }
}
function publish() { snapshot = new Map(readTurn); listeners.forEach(listener => listener()); }

/** The turn whose votes are on the board right now (0 before the first turn has ended). */
export function currentTurn(game: Game): number { return game.lastTurn?.turn ?? 0; }

/** True when the race had a batch inside the window of the turn that just ended. Turn games only. */
export function hasNewVotes(game: Game, c: Contest): boolean {
  const turn = game.lastTurn;
  if (game.scenario.playMode !== 'turn' || !turn || c.total <= 0) return false;
  return (c.drops ?? []).some(drop => drop.t > turn.fromT && drop.t <= turn.toT);
}

export function useReadTurns(game: Game): ReadonlyMap<string, number> {
  bind(game);
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => snapshot, () => snapshot);
}

/** The player has looked at this race during the current turn. */
export function markSeen(game: Game, c: Contest) {
  bind(game);
  const turn = currentTurn(game);
  if (turn === 0 || readTurn.get(c.id) === turn) return;
  readTurn.set(c.id, turn);
  publish();
}

/** Unread means new votes this turn and not looked at yet this turn. */
export function isUnread(game: Game, c: Contest, map: ReadonlyMap<string, number>): boolean {
  return hasNewVotes(game, c) && map.get(c.id) !== currentTurn(game);
}
