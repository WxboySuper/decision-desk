import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BoardData } from '../src/ui/broadcast-graphics-types';
import { BoardGraphic } from '../src/ui/BroadcastBoards';
import { boardPageDelay, FIRST_BOARD_PAGE, paginate, stepBoardPage } from '../src/ui/broadcast-board-pages';

let checks = 0;
const includes = (markup: string, value: string, message: string) => { checks++; assert.ok(markup.includes(value), message); };
const renders = (board: BoardData, page?: number) => renderToStaticMarkup(<BoardGraphic board={board} station={{ name: 'Harbor Eleven', color: '#0066aa', accent: '#f2df16' }} year={2028} page={page} />);
const race = {
  contestId: 'sen-ga', title: 'U.S. SENATE', kind: 'SEN' as const, state: 'GA',
  leader: { name: 'Alex Rivera', last: 'Rivera', party: 'D' as const, pct: 51.2, votes: 123456 },
  runnerUp: { name: 'Morgan Lee', last: 'Lee', party: 'R' as const, pct: 48.8, votes: 117654 },
  marginPct: 2.4, pctIn: 0.78, called: false,
};
const standing = { chamber: 'SEN' as const, label: 'SENATE', d: 48, r: 47, other: 2, needed: 51, total: 100, uncalled: 3, clinched: null };
const pickup = { contestId: 'sen-ga', title: 'GEORGIA SENATE', kind: 'SEN' as const, state: 'GA', from: 'R' as const, to: 'D' as const, winner: 'Alex Rivera', t: 173 };

const cases: Array<{ board: BoardData; expected: string; name: string }> = [
  { name: 'as we stand', expected: 'BALANCE OF POWER AT', board: { kind: 'asWeStand', data: { t: 222, chambers: [standing], callsAired: 84, contests: 110, pickups: { D: 3, R: 1 } } } },
  { name: 'pickups', expected: 'Alex Rivera', board: { kind: 'pickups', data: { rows: [pickup], net: { SEN: { D: 2, R: -2 } } } } },
  { name: 'closest races', expected: 'Morgan Lee', board: { kind: 'closest', data: { rows: [race] } } },
  { name: 'still counting', expected: '1.2M EST. LEFT', board: { kind: 'stillCounting', data: { nationalPctIn: 0.64, rows: [{ ...race, pctIn: 0.73, remainingVotes: 1_200_000, requiredShare: 0.4 }] } } },
  { name: 'coming up', expected: 'NEXT POLLS CLOSE', board: { kind: 'comingUp', data: { closeT: 360, states: [{ state: 'CA', stateName: 'CALIFORNIA', ev: 54, races: [{ contestId: 'pres-ca', title: 'CALIFORNIA PRESIDENT', kind: 'PRES', label: 'President', candidates: [] }] }], totalEv: 54, presidentRaces: 1, senateSeats: 1, governorRaces: 0, houseSeats: 52 } } },
  { name: 'top of hour', expected: 'The last hour', board: { kind: 'topOfHour', data: { fromT: 120, toT: 180, calls: [{ contestId: 'sen-ga', title: 'GEORGIA SENATE', winner: 'Alex Rivera', party: 'D', t: 173 }], pickups: [pickup], chambers: [standing], next: null } } },
  { name: 'watchlist empty', expected: 'NO RACES ON THE WATCHLIST', board: { kind: 'watchlist', data: { rows: [] } } },
  { name: 'state roundup', expected: 'PENNSYLVANIA', board: { kind: 'stateRoundup', data: { state: 'PA', stateName: 'PENNSYLVANIA', pctIn: 0.88, rows: [race] } } },
];

for (const item of cases) {
  const markup = renders(item.board);
  includes(markup, item.expected, `${item.name} board renders its key text`);
  includes(markup, 'Harbor Eleven', `${item.name} board carries the station identity`);
  includes(markup, '2028', `${item.name} board carries the year mark`);
}

const clinched = renders({ kind: 'asWeStand', data: { t: 0, chambers: [{ ...standing, clinched: 'D' }], callsAired: 0, contests: 0, pickups: { D: 0, R: 0 } } });
includes(clinched, 'CLINCHED · D', 'as-we-stand marks clinched control');
const noClosest = renders({ kind: 'closest', data: { rows: [] } });
includes(noClosest, 'NO ACTIVE RACES TO SHOW', 'closest races has an empty state');
const pollsClosed = renders({ kind: 'comingUp', data: null });
includes(pollsClosed, 'ALL POLLS HAVE CLOSED', 'coming up handles closed polls');
const emptyPickups = renders({ kind: 'pickups', data: { rows: [], net: {} } });
includes(emptyPickups, 'NO SEATS HAVE CHANGED HANDS YET', 'pickups has an empty state');
const zeroCounting = renders({ kind: 'stillCounting', data: { nationalPctIn: 0, rows: [] } });
includes(zeroCounting, 'NO VOTES COUNTED YET', 'still-counting with no votes says none are counted yet');
const cannotEstimate = renders({ kind: 'stillCounting', data: { nationalPctIn: .5, rows: [{ ...race, remainingVotes: 100, requiredShare: null }] } });
includes(cannotEstimate, 'NEEDED SHARE UNKNOWN', 'still-counting says when the required share cannot be estimated');
const impossibleCatchup = renders({ kind: 'stillCounting', data: { nationalPctIn: .5, rows: [{ ...race, remainingVotes: 100, requiredShare: 1.2 }] } });
includes(impossibleCatchup, 'CANNOT CATCH UP', 'still-counting says when the required share exceeds all estimated votes');
const governors = renders({ kind: 'asWeStand', data: {
  t: 0, chambers: [{ ...standing, chamber: 'GOV', label: 'GOVERNORS', d: 2, r: 1, other: 0, needed: 0, total: 11, uncalled: 8 }],
  callsAired: 3, contests: 11, pickups: { D: 0, R: 0 },
} });
includes(governors, '8 UNCALLED', 'governors show races left to call');
assert.doesNotMatch(governors, /NEEDED|bb-majority-marker/, 'governors have no majority threshold'); checks++;
assert.deepEqual(paginate([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
assert.deepEqual(paginate([], 2), []);
assert.throws(() => paginate([1], 0), RangeError);
assert.equal(boardPageDelay(FIRST_BOARD_PAGE, 4, true), 8_000);
assert.equal(boardPageDelay(FIRST_BOARD_PAGE, 4, true, 5_000), 5_000);
assert.equal(boardPageDelay(FIRST_BOARD_PAGE, 1, true), null);
assert.equal(boardPageDelay(FIRST_BOARD_PAGE, 4, false), null);
assert.deepEqual(stepBoardPage(FIRST_BOARD_PAGE, 4, 1), { index: 1, held: false });
const heldPage = { index: 3, held: true };
assert.equal(boardPageDelay(heldPage, 4, true), null);
assert.deepEqual(stepBoardPage(heldPage, 4, 1), { index: 0, held: true });
assert.deepEqual(stepBoardPage(FIRST_BOARD_PAGE, 4, -1), { index: 3, held: false });
assert.deepEqual(stepBoardPage(heldPage, 1, 1), { index: 0, held: true });
checks += 11;

const makeRows = <T,>(row: T, count = 12) => Array.from({ length: count }, (_, i) => ({ ...row, contestId: String(i), title: `Race #${i + 1}` }));
const longWatchlist: BoardData = { kind: 'watchlist', office: 'SEN', data: { rows: makeRows(race, 39) } };
const firstPage = renders(longWatchlist);
includes(firstPage, 'Races to watch · Senate', 'the board names its office');
includes(firstPage, '>1 / 7<', 'the first page shows the total page count');
includes(firstPage, '>Race #6<', 'six races fit on page one');
assert.doesNotMatch(firstPage, />Race #7<|MORE RACES/); checks++;
const lastPage = renders(longWatchlist, 6);
includes(lastPage, '>7 / 7<', 'the last page shows its position');
includes(lastPage, '>Race #37<', 'the last page starts at row 37');
includes(lastPage, '>Race #39<', 'the last page shows the final race');
assert.doesNotMatch(lastPage, />Race #36</); checks++;

const overflowingBoards: BoardData[] = [
  { kind: 'closest', data: { rows: makeRows(race) } },
  { kind: 'stateRoundup', data: { state: 'GA', stateName: 'Georgia', pctIn: .78, rows: makeRows(race) } },
  { kind: 'stillCounting', data: { nationalPctIn: .78, rows: makeRows({ ...race, remainingVotes: 100, requiredShare: .4 }) } },
  { kind: 'pickups', data: { net: {}, rows: makeRows(pickup) } },
  { kind: 'topOfHour', data: {
    fromT: 120, toT: 180, chambers: [standing], next: null,
    calls: makeRows({ winner: race.leader.name, party: race.leader.party, t: pickup.t }),
    pickups: [{ ...pickup, contestId: '0', title: 'Race #1', winner: 'Pickup winner' }],
  } },
  { kind: 'comingUp', data: {
    closeT: 120, totalEv: 0, presidentRaces: 0, senateSeats: 0, governorRaces: 0, houseSeats: 0,
    states: makeRows({ ev: 0, races: [] }).map(row => ({ ...row, state: row.contestId, stateName: row.title })),
  } },
  { kind: 'justClosed', data: {
    closeT: 120, totalEv: 0, presidentRaces: 0, houseSeats: 0, senateSeats: 0, governorRaces: 0, projectedAtClose: 0,
    states: makeRows({ ev: 0, houseSeats: 0, races: [] }).map(row => ({ ...row, state: row.contestId, stateName: row.title })),
  } },
];
for (const board of overflowingBoards) {
  const pageTwo = renders(board, 1);
  const raceCards = board.kind === 'closest' || board.kind === 'stateRoundup' || board.kind === 'comingUp'; // six a page
  includes(pageTwo, '>2 / 2<', `${board.kind} shows the second page`);
  includes(pageTwo, `>Race #${board.kind === 'topOfHour' ? 1 : 12}<`, `${board.kind} shows its later rows`);
  assert.doesNotMatch(pageTwo, raceCards ? />Race #6</ : />Race #10</, `${board.kind} does not repeat a row from page one`); checks++;
  if (board.kind === 'topOfHour') {
    includes(pageTwo, '>Pickup winner<', 'the last-hour pickups page with the calls');
    includes(pageTwo, 'class="bb-arrow">→', 'a pickup shows both parties');
    assert.equal(pageTwo.match(/>Race #1</g)?.length, 1, 'a pickup and its call share a row'); checks++;
  }
}
const flagged = renders({ kind: 'watchlist', data: { rows: [
  { ...race, status: 'TOO EARLY TO CALL' },
  { ...race, contestId: 'sen-called', called: true, status: 'CALLED' },
] } });
includes(flagged, 'KEY RACES TONIGHT', 'the watchlist has a viewer-facing kicker');
includes(flagged, '>TOO EARLY TO CALL</span>', 'an uncalled race shows the public status');
includes(flagged, '>CALLED</span>', 'an aired call reads as called');
assert.doesNotMatch(flagged, />YOU<|>DESK<|FLAGGED BY/, 'no control-room wording on the watchlist'); checks++;
// A primary night's next closing: office counts add up to the total, empty offices have no tile, names are on screen.
const ballot = (n: number, kind: 'PRES' | 'SEN' | 'HOU') => Array.from({ length: n }, (_, i) => ({ contestId: `${kind}${i}`, title: kind, kind, label: `${kind} ${i}`,
  candidates: [{ name: `${kind} Person ${i}`, last: `Person ${i}`, party: 'D' as const, incumbent: false }] }));
const upNext = renders({ kind: 'comingUp', data: { day: 'Jan 26', closeT: 60, totalEv: 9, presidentRaces: 2, senateSeats: 2, governorRaces: 0, houseSeats: 9,
  states: [{ state: 'SC', stateName: 'South Carolina', ev: 9, races: [...ballot(2, 'PRES'), ...ballot(2, 'SEN'), ...ballot(9, 'HOU')] }] } });
includes(upNext, '13 PRIMARIES IN 1 STATE', 'the total is labelled as the total');
includes(upNext, '<b>2</b><span>PRESIDENTIAL PRIMARIES</span>', 'presidential primaries are counted');
includes(upNext, '<b>9</b><span>HOUSE PRIMARIES</span>', 'house primaries are counted');
includes(upNext, 'PRES Person 0', 'candidates are named');
includes(upNext, 'MORE HOUSE RACES', 'the rest are counted, not dropped');
assert.doesNotMatch(upNext, /GOVERNOR|<b>0<\/b>/, 'no empty office tile'); checks++;
includes(renders({ kind: 'justClosed', data: null }), 'NO POLLS HAVE CLOSED YET', 'just-closed has a pre-show empty state');
const closed = renders({ kind: 'justClosed', data: {
  closeT: 60, totalEv: 16, presidentRaces: 1, houseSeats: 14, senateSeats: 1, governorRaces: 0, projectedAtClose: 1,
  states: [{ state: 'GA', stateName: 'Georgia', ev: 16, houseSeats: 14, races: [{ contestId: 'sen-ga', kind: 'SEN', status: 'PROJECTED Alex Rivera' }] }],
} });
for (const label of ['Polls just closed', '7:00 PM ET', '16 EV', 'PROJECTED Alex Rivera', '14 House races', 'PROJECTED AT CLOSE']) {
  includes(closed, label, `just-closed shows ${label}`);
}
const noReturns = renders({ kind: 'stateRoundup', data: { state: 'GA', stateName: 'Georgia', pctIn: 0, rows: [
  { ...race, leader: { ...race.leader, votes: 0 }, marginPct: 100, pctIn: 0 },
] } });
includes(noReturns, 'AWAITING RETURNS', 'an early roundup shows the status of races before votes are counted');
assert.doesNotMatch(noReturns, /100\.0 PT/, 'a race with zero votes has no displayed margin'); checks++;

console.log(`broadcast boards tests passed (${checks} checks)`);
