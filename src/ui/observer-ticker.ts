import type { Game } from '../sim/engine';
import type { Contest, Kind } from '../sim/types';
import type { ObserverEvent, ObserverTier } from '../sim/observer-types';
import type { TickerItem } from './observer-broadcast-types';
import { fmtCloseHour } from './format';
import { cyclePartyStandings, primaryStandings } from '../sim/primary';
import { tonightIds } from '../shared/primary-schedule';

const kindForEvent: Record<ObserverEvent['kind'], TickerItem['kind']> = {
  deskCall: 'call',
  deskRetraction: 'retraction',
  pollsCountdown: 'closing',
  pollsClosing: 'closing',
  rivalCall: 'rival',
  raceTooClose: 'close-race',
  deskTooClose: 'close-race',
};

function contestMap(game: Game): Map<string, Contest> {
  return new Map(game.contests.map(contest => [contest.id, contest]));
}

export function tickerForEvent(game: Game, event: ObserverEvent, station: string): TickerItem | null {
  const contests = contestMap(game);
  let text: string;
  let contestId: string | undefined;
  if (event.kind === 'pollsCountdown') return null;
  if (event.kind === 'pollsClosing') {
    const closingContests = event.units.map(id => contests.get(id)).filter((contest): contest is Contest => !!contest);
    if (!closingContests.length) return null;
    const states = [...new Set(closingContests.map(contest => contest.stateName))];
    const stateList = `${states.slice(0, 4).join(', ')}${states.length > 4 ? ` +${states.length - 4} more` : ''}`;
    text = `POLLS CLOSED: ${stateList} at ${fmtCloseHour(Math.min(...closingContests.map(contest => contest.closeT)))}`;
  } else {
    const contest = contests.get(event.contestId);
    if (!contest) return null;
    contestId = contest.id;
    if (event.kind === 'deskCall') {
      const winner = contest.cands[event.cand];
      if (!winner) return null;
      text = `${station} PROJECTS: ${winner.name} wins ${contest.title}${event.first ? ' - first to call' : ''}`;
    } else if (event.kind === 'deskRetraction') {
      text = `${station} RETRACTS its projection in ${contest.title}`;
    } else if (event.kind === 'rivalCall') {
      const winner = contest.cands[event.cand];
      if (!winner) return null;
      text = `${event.network} also projects ${winner.name} in ${contest.title}`;
    } else {
      text = `TOO CLOSE TO CALL: ${contest.title}`;
    }
  }
  return {
    id: event.id,
    t: event.t,
    kind: kindForEvent[event.kind],
    text,
    ...('tier' in event ? { tier: event.tier as ObserverTier } : {}),
    ...(contestId ? { contestId } : {}),
  };
}

const chamberKinds: { tally: 'PRES' | 'SEN' | 'HOU' | 'GOV'; display: string; simKind: Kind }[] = [
  { tally: 'PRES', display: 'PRES', simKind: 'PRES' },
  { tally: 'SEN', display: 'SENATE', simKind: 'SEN' },
  { tally: 'HOU', display: 'HOUSE', simKind: 'HOU' },
  { tally: 'GOV', display: 'GOVERNORS', simKind: 'GOV' },
];

function balanceItem(game: Game, chamber: typeof chamberKinds[number]): TickerItem | null {
  if (!game.contests.some(contest => contest.kind === chamber.simKind || (chamber.simKind === 'PRES' && contest.kind === 'PRES_CD'))) return null;
  const tally = game.tally(chamber.tally);
  const dem = tally.called[0] + tally.leading[0];
  const gop = tally.called[1] + tally.leading[1];
  const other = tally.called[2] + tally.leading[2];
  const counted = dem + gop + other;
  const uncalled = Math.max(0, tally.total - counted);
  const needed = tally.needed;
  const balance = `${chamber.display}: DEM ${dem} - GOP ${gop}${other ? ` - OTHER ${other}` : ''} - ${uncalled} uncalled${needed ? ` (${needed} needed)` : ''}`;
  const identity = [dem, gop, other, uncalled, needed].join('-');
  const text = chamber.tally === 'PRES' ? `${balance} | 270 to win` : balance;
  return { id: `balance:${chamber.tally}:${identity}`, t: game.t, kind: 'balance', text };
}

function closeRaceItem(contest: Contest, t: number): TickerItem | null {
  if (contest.total <= 0 || contest.pctIn <= 0 || contest.pctIn >= 1 || contest.unitsDone >= contest.units.length) return null;
  const ranked = contest.cands.map((candidate, index) => ({ candidate, votes: contest.votes[index] ?? 0 }))
    .sort((a, b) => b.votes - a.votes || a.candidate.name.localeCompare(b.candidate.name));
  const leader = ranked[0];
  const second = ranked[1];
  if (!leader || !second) return null;
  const leaderPct = Math.floor(leader.votes / contest.total * 100);
  const secondPct = Math.floor(second.votes / contest.total * 100);
  const pctIn = Math.round(contest.pctIn * 100);
  const text = `${contest.title}: ${leader.candidate.last} ${leaderPct}% - ${second.candidate.last} ${secondPct}% - ${pctIn}% in`;
  const margin = Math.abs(leaderPct - secondPct);
  return {
    id: `close-race:${contest.id}:${leaderPct}:${secondPct}:${pctIn}`,
    t,
    kind: 'close-race',
    text,
    contestId: contest.id,
    tier: contest.kind === 'PRES_CD' ? 'PRES' : contest.kind,
  };
}

function voteMargin(contest: Contest): number {
  const votes = [...contest.votes].sort((a, b) => b - a);
  return contest.total > 0 ? ((votes[0] ?? 0) - (votes[1] ?? 0)) / contest.total : 1;
}

function delegateItems(game: Game): TickerItem[] {
  const standings = game.scenario.cycleSeason ? Object.entries(cyclePartyStandings(game)) : [['', primaryStandings(game)] as const];
  return standings.flatMap(([party, standing]) => {
    if (!standing) return [];
    const top = [...standing.rows].sort((a, b) => b.allocated - a.allocated || b.projected - a.projected).slice(0, 3);
    // No delegate line until a count has allocated some: an all-zero tally is not news.
    if (!top.length || standing.allocated === 0) return [];
    const name = party === 'D' ? 'DEM' : party === 'R' ? 'GOP' : 'DELEGATES';
    const text = `${name} DELEGATES: ${top.map(row => `${row.candidate.last.toUpperCase()} ${row.allocated.toLocaleString()}`).join(' - ')} - ${standing.needed.toLocaleString()} TO WIN`;
    return [{ id: `delegates:${party}:${top.map(row => row.allocated).join('-')}`, t: game.t, kind: 'balance' as const, text }];
  });
}

export function crawlItems(game: Game, _station: string, limit = 12): TickerItem[] {
  if (limit <= 0) return [];
  const items: TickerItem[] = [];
  if (game.scenario.primary) items.push(...delegateItems(game));
  for (const chamber of game.scenario.primary ? [] : chamberKinds) {
    const item = balanceItem(game, chamber);
    if (item) items.push(item);
  }

  // In a primary season the crawl's race lines are about tonight's primaries only; delegate lines keep the season.
  const tonight = game.scenario.primary || game.contests.some(c => c.primary) ? tonightIds(game) : null;
  const contests = game.contests.filter(contest => !tonight || tonight.has(contest.id));
  const closeRaces = contests
    .filter(contest => !game.calls.has(contest.id) && !contest.rivalCalls.some(Boolean))
    .map(contest => closeRaceItem(contest, game.t))
    .filter((item): item is TickerItem => item !== null)
    .sort((a, b) => {
      const aContest = game.contests.find(contest => contest.id === a.contestId)!;
      const bContest = game.contests.find(contest => contest.id === b.contestId)!;
      return voteMargin(aContest) - voteMargin(bContest) || aContest.id.localeCompare(bContest.id);
    })
    .slice(0, 5);
  items.push(...closeRaces);

  const nextClose = contests.filter(contest => contest.closeT > game.t).sort((a, b) => a.closeT - b.closeT)[0];
  if (nextClose) {
    const closing = contests.filter(contest => contest.closeT === nextClose.closeT);
    const states = [...new Set(closing.map(contest => contest.stateName))];
    const names = `${states.slice(0, 4).join(', ')}${states.length > 4 ? ` +${states.length - 4} more` : ''}`;
    items.push({
      id: `status:next-close:${nextClose.closeT}:${states.join('|')}`,
      t: game.t,
      kind: 'status',
      text: `NEXT POLLS CLOSE: ${fmtCloseHour(nextClose.closeT)} ET - ${names}`,
    });
  }
  return items.slice(0, limit);
}
