import type { Game } from '../sim/engine';
import { closingAt } from './broadcaster-clock';
import { nightAt } from './broadcaster-primary';

/** Pressing Play while the clock is held plays through the hold. */
export function releaseHoldForPlay(game: Game, closings: Set<number>, nights: Set<string>): void {
  const at = closingAt(game, closings);
  if (at !== null) closings.add(at);
  // A primary season holds at each night's opening instead; without this, Play pauses again at once.
  const night = nightAt(game, nights);
  if (night) nights.add(night.date);
}
