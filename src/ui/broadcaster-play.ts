import type { Game } from '../sim/engine';
import { closingAt } from './broadcaster-clock';

/** Pressing Play while the clock is held plays through the hold. */
export function releaseHoldForPlay(game: Game, closings: Set<number>, _nights: Set<string>): void {
  const at = closingAt(game, closings);
  if (at !== null) closings.add(at);
}
