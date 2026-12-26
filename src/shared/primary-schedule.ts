import type { Contest } from '../sim/types';

export type PrimaryParty = 'D' | 'R';
/** In a full cycle both parties' contests share one game; this says which party a contest belongs to. */
export const partyOf = (contest?: Contest): PrimaryParty | undefined => contest?.primary?.cycle?.party ?? contest?.primary?.downBallotParty;
/** A contest belongs to a party view unless it is a legacy single-party contest. */
export const inParty = (contest: Contest, party?: PrimaryParty) => !party || partyOf(contest) === undefined || partyOf(contest) === party;

/** The clock starts each primary night this many minutes before its first polls close. */
export const PRIMARY_LEAD_MIN = 5;
/** The night's opening card airs once the clock is this close to the first polls closing. */
export const NIGHT_OPEN_LEAD_MIN = 30;

/** One date on the primary calendar: every contest that votes that day. */
export interface PrimaryNight {
  date: string;
  closeT: number;
  states: string[];
  contests: Contest[];
  /** Votes are being counted right now (polls closed, a count unfinished). */
  live: boolean;
  done: boolean;
  /** The opening card has started: the night is the next one on air, polls not yet closed. */
  opened: boolean;
}

/** The season's calendar, grouped by voting date, in order. Down-ballot primaries share their state's date. */
export function primaryNights(game: { contests: Contest[]; t: number }, party?: PrimaryParty): PrimaryNight[] {
  const byDate = new Map<string, Contest[]>();
  for (const contest of game.contests) {
    if (!contest.primary || !inParty(contest, party)) continue;
    const list = byDate.get(contest.primary.date) ?? [];
    list.push(contest);
    byDate.set(contest.primary.date, list);
  }
  return [...byDate.entries()].map(([date, contests]) => {
    const closeT = Math.min(...contests.map(contest => contest.closeT));
    const closed = contests.filter(contest => contest.closeT <= game.t);
    return {
      date, closeT, contests,
      states: [...new Set(contests.map(contest => contest.state))].sort(),
      live: closed.some(contest => contest.pctIn < 1),
      done: closed.length === contests.length && contests.every(contest => contest.pctIn >= 1),
      opened: game.t >= closeT - NIGHT_OPEN_LEAD_MIN,
    };
  }).sort((a, b) => a.closeT - b.closeT || a.date.localeCompare(b.date));
}

/** The night the broadcast is about: the latest night that has opened, else the first still to come. A finished
 *  night stays on until the next one opens. An older count that never reaches 100% does not hold the broadcast back. */
export function currentPrimaryNight(nights: PrimaryNight[]): PrimaryNight | undefined {
  return [...nights].reverse().find(night => night.opened) ?? nights[0];
}

/** Ids of the races voting on the current primary night, or null outside a primary season. */
export function tonightIds(game: { contests: Contest[]; t: number }): ReadonlySet<string> | null {
  const night = currentPrimaryNight(primaryNights(game));
  return night ? new Set(night.contests.map(contest => contest.id)) : null;
}

/** The sim minute each primary night opens at, in order: its first polls closing minus the lead. The same
 *  minutes `nextNightStop` in the solo control room holds at. `t` only affects live/done flags, which the
 *  stops do not use, so a fixed 0 is fine here. */
export function primaryNightStops(contests: readonly Contest[]): number[] {
  return primaryNights({ contests: [...contests], t: 0 }).map(night => night.closeT - NIGHT_OPEN_LEAD_MIN);
}
