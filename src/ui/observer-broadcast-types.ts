import type { ObserverTier } from '../sim/observer-types';

/** Shared contract for the observer broadcast director (pure logic only; no React, no styling). */

/** A race the broadcast should cut to between calls. Chosen only from data on the board at the moment. */
export type SpotlightReason = 'close' | 'uncalled' | 'bellwether' | 'reporting' | 'closing';
export type Spotlight = { contestId: string; reason: SpotlightReason; score: number };

/** One line of ticker or crawl text. `id` is stable for the same input so lists can be keyed. */
export type TickerKind = 'call' | 'retraction' | 'closing' | 'rival' | 'close-race' | 'status' | 'balance';
export type TickerItem = { id: string; t: number; kind: TickerKind; text: string; tier?: ObserverTier; contestId?: string };
