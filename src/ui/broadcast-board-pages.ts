import type { BoardData, Party, TopOfHourData } from './broadcast-graphics-types';

export const BOARD_PAGE_SIZE = 10;
/** Coming up shows each state's candidates, so it takes fewer states a page. */
export const NEXT_PAGE_SIZE = 6;
export const BOARD_PAGE_MS = 8_000;
/** Race cards (state roundup, closest races, watchlist) are two columns of three, so names and figures read from across a room. */
export const RACE_PAGE_SIZE = 6;

export function paginate<T>(rows: readonly T[], perPage: number): T[][] {
  if (!Number.isInteger(perPage) || perPage < 1) throw new RangeError('Page size must be a positive integer');
  const pages: T[][] = [];
  for (let start = 0; start < rows.length; start += perPage) pages.push(rows.slice(start, start + perPage));
  return pages;
}

export type BoardPage = { index: number; held: boolean };
export const FIRST_BOARD_PAGE: BoardPage = { index: 0, held: false };

export function clampPage(index: number, count: number): number {
  return Math.max(0, Math.min(index, count - 1));
}

export function stepBoardPage(page: BoardPage, count: number, direction: 1 | -1): BoardPage {
  if (count < 2) return { ...page, index: 0 };
  return { ...page, index: (clampPage(page.index, count) + direction + count) % count };
}

export function boardPageDelay(page: BoardPage, count: number, running: boolean, duration = BOARD_PAGE_MS): number | null {
  return running && !page.held && count > 1 ? duration : null;
}

/** A pickup is also a call. Show it once, with both parties in its row. */
export function hourRows({ calls, pickups }: TopOfHourData) {
  const rows = new Map<string, TopOfHourData['calls'][number] & { from?: Party }>(
    calls.map(call => [call.contestId, call]),
  );
  for (const pickup of pickups) rows.set(pickup.contestId, { ...pickup, party: pickup.to });
  return [...rows.values()].reverse().sort((a, b) => b.t - a.t);
}

export function boardPageCount(board: BoardData): number {
  let rows: number;
  switch (board.kind) {
    case 'asWeStand':
    case 'presPath': case 'housePath':
    case 'primaryNight':
    case 'delegateCount':
    case 'voteType':
    case 'polls':
    case 'voterMood': return 1;
    case 'comingUp': return Math.max(1, Math.ceil((board.data?.states.length ?? 0) / NEXT_PAGE_SIZE));
    case 'justClosed': rows = board.data?.states.length ?? 0; break;
    case 'topOfHour': rows = new Set([...board.data.calls, ...board.data.pickups].map(row => row.contestId)).size; break;
    case 'closest':
    case 'watchlist':
    case 'stateRoundup': return Math.max(1, Math.ceil(board.data.rows.length / RACE_PAGE_SIZE));
    default: rows = board.data.rows.length;
  }
  return Math.max(1, Math.ceil(rows / BOARD_PAGE_SIZE));
}
