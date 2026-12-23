import type { Contest } from '../sim/types';
import { ranked } from './format';
import { displayNameEm } from './name-fit';

/** The race block shows up to this many candidates: every candidate of a three-way race, the top three of a bigger field. */
export const RAIL_MAX_CANDIDATES = 3;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The candidates a race block shows, in order. A projected winner leads; the rest follow by votes. */
export function railCandidates(contest: Contest, winner: number | undefined): number[] {
  const order = ranked(contest);
  const lead = winner === undefined ? order : [winner, ...order.filter(i => i !== winner)];
  return lead.slice(0, RAIL_MAX_CANDIDATES);
}

export type RaceMeterPart = { key: string; share: number };

/** The vote meter for one race, as shares of the whole race: each shown candidate's share of the votes counted so far,
 *  then the rest of the counted vote, then what is still uncounted. The shares add to one. */
export function raceMeter(contest: Contest, shown: readonly number[]): RaceMeterPart[] {
  const counted = clamp01(contest.pctIn);
  const total = contest.votes.reduce((sum, v) => sum + (v || 0), 0);
  if (total <= 0) return [{ key: 'uncounted', share: 1 }];
  const parts = shown.map(i => ({ key: `cand:${i}`, share: ((contest.votes[i] || 0) / total) * counted }));
  const rest = Math.max(0, counted - parts.reduce((sum, part) => sum + part.share, 0));
  return [...parts, { key: 'other', share: rest }, { key: 'uncounted', share: 1 - counted }];
}

export type BalanceShares = { d: number; r: number; left: number; dShare: number; rShare: number; leftShare: number };

/** The two-sided chamber meter: D seats from the left, R seats from the right, what is still to call in the middle.
 *  `total` is the chamber size; when it is smaller than the seats already called, the called seats are the whole. */
export function balanceShares(d: number, r: number, total: number): BalanceShares {
  const whole = Math.max(total, d + r);
  if (whole <= 0) return { d, r, left: 0, dShare: 0, rShare: 0, leftShare: 0 };
  const dShare = clamp01(d / whole);
  const rShare = clamp01(r / whole);
  return { d, r, left: whole - d - r, dShare, rShare, leftShare: 1 - dShare - rShare };
}

/** Shrink-to-fit size, in rem, for one line of display text: no bigger than maxRem and no wider than availRem (with
 *  room to spare). Text is never truncated: a long state name or headline gets smaller rather than losing letters. */
export function railFitRem(text: string, maxRem: number, availRem: number, safety = 0.94): number {
  const width = displayNameEm(text);
  if (!width) return maxRem;
  return Math.round(Math.max(0.1, Math.min(maxRem, availRem * safety / width)) * 1000) / 1000;
}

/** The same fit as a CSS font-size, for text inside a container-type box (100cqw is that box's width). reserveRem is
 *  room kept clear beside the text, such as a figure and padding. */
export function railNameSize(text: string, maxRem: number, reserveRem: number, safety = 0.94): string {
  const width = displayNameEm(text);
  if (!width) return `${maxRem}rem`;
  return `min(${maxRem}rem, calc((100cqw - ${reserveRem}rem) * ${safety} / ${Math.round(width * 1000) / 1000}))`;
}

/** A figure partway through a roll from `from` to `to`, `p` in [0, 1]. Ease-out: the count slows as it lands. */
export function rollValue(from: number, to: number, p: number): number {
  const t = clamp01(p);
  return from + (to - from) * (1 - Math.pow(1 - t, 3));
}
