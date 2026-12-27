import { primaryStandingsCached } from './primary-standings';
import { outstanding, type Game } from '../sim/engine';
import type { Contest, Party as SimParty } from '../sim/types';
import { kindLabel, priorWinnerParty, ranked } from './format';
import { partyOf } from '../shared/primary-schedule';
import type { BoardData, BoardKind, Chamber, ChamberStanding, DelegateCountData, DelegateCountParty, ClosestData, ComingUpData, JustClosedData, CountingRow, EventTracker, FeedChannel, NightEvent, NightEventKind, Party, PathData, PickupRow, PickupsData, PrimaryNightData, PrimaryNightParty, PrimaryNightState, RaceRow, StateRoundupData, TopOfHourData, TurnoutData, VoteTypeData, WatchlistData } from './broadcast-graphics-types';
import { BOARD_LABEL, RACE_BOARDS } from './broadcast-graphics-types';
import { TYPE_LABEL, typeShares, voteTypeSummary } from './VoteFlow';
import { countySwing, stateSwing, statewide } from './swing-data';
import { pollsVsResults } from './polls-board';
import type { Shot } from './broadcaster-types';
import { deskMarkReason, type DeskMarks } from './desk-marks';
import { MARKS } from './race-notes';
import { broadcasterRaceTag } from './broadcaster-race-tag';
import { gameRaceDeskStatus, closingsAt } from './election-bulletins';
import { ratingLabel } from './format';
import { currentPrimaryNight, tonightIds, primaryNights } from '../shared/primary-schedule';

export const DESK_WATCH_MARKS = ['close', 'long', 'flip', 'doubt', 'surprise'] as const;
const HOUSE_FLAG_MAX_MARGIN_POINTS = 2;
const HOUSE_FLAG_MIN_COUNTED = 0.3;
const WATCH_CHAMBER_ORDER: Record<Chamber, number> = { PRES: 0, SEN: 1, GOV: 2, HOU: 3 };

function topWatchMark(marks: DeskMarks[string] | undefined) {
  return DESK_WATCH_MARKS.find(mark => marks?.[mark] !== undefined);
}

function watchOrder(a: Contest, b: Contest) {
  const chamber = chamberOf(a);
  return WATCH_CHAMBER_ORDER[chamber] - WATCH_CHAMBER_ORDER[chamberOf(b)]
    || (chamber === 'PRES' ? b.ev - a.ev : 0)
    || marginPoints(a) - marginPoints(b)
    || a.id.localeCompare(b.id);
}

/** A primary season's desk works one night at a time: the night counting now, else the next to vote. */
interface PrimaryWatchContext { t: number; night?: string; flagged: ReadonlySet<string> }
const isPrimarySeason = (game: Game) => game.contests.some(c => c.primary);
const isPresidentialPrimaryRace = (c: Contest) => c.kind === 'PRES' && !c.primary?.downBallot;
function primaryWatchContext(game: Game, flagged: ReadonlySet<string>): PrimaryWatchContext {
  return { t: game.t, night: currentPrimaryNight(primaryNights(game))?.date, flagged };
}
/** Flagged first; then races closed or voting tonight; then presidential before down-ballot; then pre-night closeness. */
function primaryWatchOrder(a: Contest, b: Contest, ctx: PrimaryWatchContext) {
  const closingTonight = (c: Contest) => c.closeT <= ctx.t || c.primary?.date === ctx.night;
  return Number(!ctx.flagged.has(a.id)) - Number(!ctx.flagged.has(b.id))
    || Number(!closingTonight(a)) - Number(!closingTonight(b))
    || Number(!isPresidentialPrimaryRace(a)) - Number(!isPresidentialPrimaryRace(b))
    || closeness(a) - closeness(b)
    || a.id.localeCompare(b.id);
}

export function preShowWatch(game: Game): { contestId: string; rating: string }[] {
  const primary = isPrimarySeason(game);
  const night = primary ? currentPrimaryNight(primaryNights(game))?.date : undefined;
  const ctx = primary ? primaryWatchContext(game, new Set()) : undefined;
  return game.contests
    .filter(c => (!primary || c.primary?.date === night) && c.kind !== 'PRES_CD')
    .map(c => ({ contest: c, rating: ratingLabel(c) }))
    .filter(({ contest, rating }) => rating === 'Toss-up' || (contest.kind !== 'HOU' && rating.startsWith('Lean')))
    .sort((a, b) => ctx ? primaryWatchOrder(a.contest, b.contest, ctx) : watchOrder(a.contest, b.contest))
    .map(({ contest, rating }) => ({ contestId: contest.id, rating }));
}

/** The desk never leaves its watchlist emptier than this while races remain uncalled. */
const DESK_WATCH_MINIMUM = 5;
/** Points between the top two: the count once enough is in, otherwise the pre-night expectation. */
function closeness(c: Contest) {
  if (c.total > 0 && c.pctIn >= .3) return marginPoints(c);
  const [first = 0, second = 0] = [...c.preExpect].sort((a, b) => b - a);
  return (first - second) * 100;
}

export function deskWatchIds(marks: DeskMarks, onAir: Game, opts: { preShow?: readonly string[]; game?: Game; hidden?: ReadonlySet<string> } = {}): string[] {
  const preShow = new Set(opts.preShow);
  const game = opts.game ?? onAir;
  const open = game.contests.filter(c => !callFor(onAir, c) && !opts.hidden?.has(c.id));
  const primary = isPrimarySeason(game);
  const ctx = primary ? primaryWatchContext(game, new Set(open.filter(c => topWatchMark(marks[c.id])).map(c => c.id))) : undefined;
  const order = ctx ? (a: Contest, b: Contest) => primaryWatchOrder(a, b, ctx) : watchOrder;
  const picks = open.filter(c => topWatchMark(marks[c.id]) || (preShow.has(c.id) && (c.pctIn < .3 || marginPoints(c) < 10)));
  if (opts.preShow && picks.length < DESK_WATCH_MINIMUM) {
    const rest = open.filter(c => c.kind !== 'PRES_CD' && !picks.includes(c)).sort(ctx ? order : (a, b) => closeness(a) - closeness(b) || watchOrder(a, b));
    picks.push(...rest.slice(0, DESK_WATCH_MINIMUM - picks.length));
  }
  return picks.sort(order).map(c => c.id);
}

export function preShowSummaryEvent(game: Game, ids: readonly string[]): NightEvent {
  return {
    id: 'deskflag:preshow', t: game.t, kind: 'deskFlag',
    headline: `${ids.length} RACES TO WATCH TONIGHT`,
    detail: ids.slice(0, 5).flatMap(id => {
      const contest = game.byId.get(id);
      return contest ? [broadcasterRaceTag(contest)] : [];
    }).join(', '),
  };
}

export function deskFlagEvents(prev: DeskMarks, next: DeskMarks, game: Game, onAir: Game): NightEvent[] {
  const events: NightEvent[] = [];
  for (const c of game.contests) {
    const mark = topWatchMark(next[c.id]);
    if (!mark || topWatchMark(prev[c.id]) || callFor(onAir, c)) continue;
    if (c.kind === 'HOU' && !game.starred.has(c.id)
      && (c.pctIn < HOUSE_FLAG_MIN_COUNTED || marginPoints(c) >= HOUSE_FLAG_MAX_MARGIN_POINTS)) continue;
    events.push({
      id: `deskflag:${c.id}:${Math.round(game.t * 60)}`,
      t: game.t,
      kind: 'deskFlag',
      headline: `DESK FLAGS · ${broadcasterRaceTag(c)} · ${MARKS.find(item => item.kind === mark)?.label ?? mark}`,
      detail: deskMarkReason(game, c, mark),
      flag: mark,
      contestId: c.id,
      state: c.state,
      chamber: chamberOf(c),
    });
  }
  return events;
}

// Margins are points (rather than fractions); reports need at least 20% counted to
// register a lead change, 30% to flag an incumbent, and less than 10 points for drops.
const LEAD_MIN_PCT = 0.2;
const LEAD_MAX_MARGIN = 5;
const LEAD_MAX_EVENTS = 3;
const UPSET_MIN_PCT = 0.3;
const UPSET_MIN_TRAIL = 2;
const DROP_MAX_MARGIN = 10;
const DROP_MIN_SHARE = 0.12;
const DROP_MIN_MARGIN_MOVE = 3;
const DROP_MIN_PCT = 0.1;
const DROP_MAX_EVENTS = 4;
const CHAMBERS: Chamber[] = ['PRES', 'SEN', 'HOU', 'GOV'];
const PARTY_WORD: Record<Party, string> = { D: 'DEMOCRATIC', R: 'REPUBLICAN', I: 'INDEPENDENT' };
const PARTY_PLURAL: Record<Party, string> = { D: 'DEMOCRATS', R: 'REPUBLICANS', I: 'INDEPENDENTS' };
const CHAMBER_LABEL: Record<Chamber, string> = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' };

type GameView = Game;
const party = (p: SimParty): Party => p === 'D' || p === 'R' || p === 'I' ? p : 'I';
const isPrimary = (c: Contest) => Boolean(c.primary);
const eligible = (c: Contest) => !isPrimary(c);
const callFor = (g: GameView, c: Contest) => { const call = g.calls.get(c.id); return call && call.verdict !== 'retracted' ? call : undefined; };
const chamberOf = (c: Contest): Chamber => c.kind === 'PRES_CD' ? 'PRES' : c.kind;
function pickupBaseline(c: Contest): Party | null {
  if (chamberOf(c) !== 'PRES' && c.open) return null;
  const previous = chamberOf(c) === 'PRES' ? priorWinnerParty(c) : c.incumbentParty;
  return previous ? party(previous) : null;
}
const title = (c: Contest) => c.title || c.label;
const winnerName = (c: Contest, index: number) => c.cands[index]?.name ?? 'Unknown';
const sortedCandidates = (c: Contest) => ranked(c).filter(i => c.cands[i]);
const marginPoints = (c: Contest) => {
  const order = sortedCandidates(c);
  return order.length > 1 && c.total > 0 ? (c.votes[order[0]] - c.votes[order[1]]) / c.total * 100 : 100;
};
const raceRow = (c: Contest, called: boolean): RaceRow => {
  const order = sortedCandidates(c), a = order[0], b = order[1];
  const candidate = (i: number) => ({ name: c.cands[i].name, last: c.cands[i].last, party: party(c.cands[i].party), pct: c.total ? c.votes[i] / c.total * 100 : 0, votes: c.votes[i] });
  return { contestId: c.id, title: title(c), kind: c.kind, state: c.state, leader: a == null ? { name: '', last: '', party: 'I', pct: 0, votes: 0 } : candidate(a), runnerUp: b == null ? null : candidate(b), marginPct: marginPoints(c), pctIn: c.pctIn, called };
};
const zeroTracker = (): EventTracker => ({ leaders: {}, leadChanges: {}, pctIn: {}, margins: {}, seen: [] });
export function emptyTracker(): EventTracker { return zeroTracker(); }

function makeStanding(game: GameView, chamber: Chamber): ChamberStanding {
  const { called: [d, r, other], needed, total } = game.tally(chamber);
  const vp = game.scenario.senBase.vpParty;
  const dTarget = chamber === 'SEN' && vp !== 'D' ? needed + 1 : needed;
  const rTarget = chamber === 'SEN' && vp !== 'R' ? needed + 1 : needed;
  const clinched = needed <= 0 ? null : d >= dTarget ? 'D' : r >= rTarget ? 'R' : null;
  const uncalled = game.contests.filter(c => eligible(c) && chamberOf(c) === chamber && !callFor(game, c)).length;
  return { chamber, label: CHAMBER_LABEL[chamber], d, r, other, needed, total, uncalled, clinched };
}
export function pathData(game: GameView, chamber: 'PRES' | 'HOU'): PathData {
  const standing = makeStanding(game, chamber);
  const undecided = game.contests.filter(c => eligible(c) && chamberOf(c) === chamber && !callFor(game, c));
  const leaderFor = (totals: Map<Party, number>, votes: number): Party | null => {
    const rankedVotes = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    return votes > 0 && rankedVotes.length && rankedVotes[0][1] > (rankedVotes[1]?.[1] ?? -1) ? rankedVotes[0][0] : null;
  };
  const races: PathData['races'] = chamber === 'PRES'
    ? [...undecided.reduce((states, c) => {
      const state = states.get(c.state) ?? { contestId: c.id, state: c.state, stateName: c.stateName, seats: 0, votes: 0, totals: new Map<Party, number>(), pollsClosed: true };
      state.seats += c.ev;
      state.votes += c.votes.reduce((sum, count) => sum + count, 0);
      c.cands.forEach((candidate, index) => {
        const p = party(candidate.party);
        state.totals.set(p, (state.totals.get(p) ?? 0) + c.votes[index]);
      });
      state.pollsClosed &&= game.t >= c.closeT;
      states.set(c.state, state);
      return states;
    }, new Map<string, { contestId: string; state: string; stateName: string; seats: number; votes: number; totals: Map<Party, number>; pollsClosed: boolean }>()).values()]
      .map(({ totals, ...state }) => ({ ...state, leader: leaderFor(totals, state.votes) }))
    : undecided.map(c => {
      const votes = c.votes.reduce((sum, count) => sum + count, 0);
      const totals = new Map<Party, number>();
      c.cands.forEach((candidate, index) => {
        const p = party(candidate.party);
        totals.set(p, (totals.get(p) ?? 0) + c.votes[index]);
      });
      return { contestId: c.id, state: c.state, stateName: c.stateName, seats: 1, leader: leaderFor(totals, votes), votes, pollsClosed: game.t >= c.closeT };
    });
  const sorted = chamber === 'PRES' ? [...races].sort((a, b) => b.seats - a.seats || a.stateName.localeCompare(b.stateName)) : races;
  return {
    standing,
    races: sorted.slice(0, chamber === 'PRES' ? 8 : sorted.length),
    hidden: chamber === 'PRES' ? Math.max(0, sorted.length - 8) : 0,
    houseLeads: chamber === 'HOU' ? {
      D: races.filter(race => race.leader === 'D').length,
      R: races.filter(race => race.leader === 'R').length,
      noVotes: races.filter(race => race.votes === 0).length,
      tied: races.filter(race => race.votes > 0 && race.leader == null).length,
    } : { D: 0, R: 0, noVotes: 0, tied: 0 },
  };
}
function winnerParty(c: Contest, call: NonNullable<ReturnType<typeof callFor>>) { return party(c.cands[call.cand]?.party ?? 'I'); }
function addEvent(tracker: EventTracker, events: NightEvent[], event: NightEvent) {
  if (event.t < 0 || tracker.seen.includes(event.id)) return;
  tracker.seen.push(event.id); events.push(event);
}

export function scanEvents(previous: EventTracker, game: GameView, onAir: GameView): { tracker: EventTracker; events: NightEvent[] } {
  const tracker: EventTracker = { leaders: { ...previous.leaders }, leadChanges: { ...previous.leadChanges }, pctIn: { ...previous.pctIn }, margins: { ...previous.margins }, seen: [...previous.seen] };
  const events: NightEvent[] = [];
  const dropCounts = new Map<string, number>();
  for (const id of tracker.seen) if (id.startsWith('drop:')) { const contestId = id.slice(5).replace(/:\d+$/, ''); dropCounts.set(contestId, (dropCounts.get(contestId) ?? 0) + 1); }
  for (const c of game.contests) {
    if (isPrimary(c)) {
      if (callFor(onAir, c)) continue;
      const order = sortedCandidates(c), leader = order[0];
      const margin = marginPoints(c);
      if (leader != null && c.total > 0) {
        if (tracker.leaders[c.id] == null) tracker.leaders[c.id] = leader;
        else if (c.pctIn >= LEAD_MIN_PCT && margin < LEAD_MAX_MARGIN && tracker.leaders[c.id] !== leader && (tracker.leadChanges[c.id] ?? 0) < LEAD_MAX_EVENTS) {
          const priorLeader = tracker.leaders[c.id]!;
          const n = (tracker.leadChanges[c.id] ?? 0) + 1;
          addEvent(tracker, events, { id: `lead:${c.id}:${n}`, t: game.t, kind: 'leadChange', headline: 'LEAD CHANGE', detail: `${winnerName(c, leader)} moves in front in ${title(c)}.`, contestId: c.id, party: party(c.cands[leader].party), fromParty: party(c.cands[priorLeader].party), state: c.state });
          tracker.leadChanges[c.id] = n;
        }
        tracker.leaders[c.id] = leader;
      }
      const incumbent = c.cands.findIndex(x => x.incumbent);
      if (leader != null && incumbent >= 0 && leader !== incumbent && c.pctIn >= UPSET_MIN_PCT
        && (c.votes[leader]! - c.votes[incumbent]!) / Math.max(1, c.total) * 100 >= UPSET_MIN_TRAIL) {
        addEvent(tracker, events, { id: `upset:${c.id}`, t: game.t, kind: 'upset', headline: 'UPSET WATCH', detail: `${winnerName(c, incumbent)} is trailing in ${title(c)}.`, contestId: c.id, party: party(c.cands[leader].party), fromParty: party(c.cands[incumbent].party), state: c.state });
      }
      continue;
    }
    if (!eligible(c)) continue;
    const call = callFor(onAir, c);
    const chamber = chamberOf(c);
    if (call) {
      const to = winnerParty(c, call), from = pickupBaseline(c);
      if (from && from !== to) {
        const race = chamber === 'HOU' || c.kind === 'PRES_CD' ? c.label : c.stateName;
        const result = chamber === 'PRES' ? `carries ${race}, which went ${PARTY_WORD[from].toLowerCase()} last cycle` : `takes ${race}'s ${kindLabel(c.kind)} seat from the ${PARTY_PLURAL[from].toLowerCase()}`;
        addEvent(tracker, events, { id: `flip:${c.id}`, t: game.t, kind: 'flip', headline: `${PARTY_WORD[to]} PICKUP`, detail: `${winnerName(c, call.cand)} (${to}) ${result}.`, party: to, fromParty: from, chamber, state: c.state, contestId: c.id });
      }
    }
    if (callFor(onAir, c)) continue;
    const order = sortedCandidates(c), leader = order[0], runner = order[1];
    const margin = marginPoints(c);
    if (leader != null && c.total > 0) {
      if (tracker.leaders[c.id] == null) tracker.leaders[c.id] = leader;
      else if (c.pctIn >= LEAD_MIN_PCT && margin < LEAD_MAX_MARGIN && tracker.leaders[c.id] !== leader && (tracker.leadChanges[c.id] ?? 0) < LEAD_MAX_EVENTS) {
        const n = (tracker.leadChanges[c.id] ?? 0) + 1;
        addEvent(tracker, events, { id: `lead:${c.id}:${n}`, t: game.t, kind: 'leadChange', headline: 'LEAD CHANGE', detail: `${winnerName(c, leader)} moves in front in ${title(c)}.`, contestId: c.id, party: party(c.cands[leader].party), fromParty: tracker.leaders[c.id] == null ? undefined : party(c.cands[tracker.leaders[c.id]].party), state: c.state });
        tracker.leaders[c.id] = leader; tracker.leadChanges[c.id] = n;
      } else tracker.leaders[c.id] = leader;
    }
    const incumbent = c.cands.findIndex(x => x.incumbent) >= 0 ? c.cands.findIndex(x => x.incumbent) : c.cands.findIndex(x => c.incumbentParty && x.party === c.incumbentParty);
    if (leader != null && incumbent >= 0 && leader !== incumbent && c.pctIn >= UPSET_MIN_PCT && (c.votes[leader] - c.votes[incumbent]) / Math.max(1, c.total) * 100 >= UPSET_MIN_TRAIL) {
      addEvent(tracker, events, { id: `upset:${c.id}`, t: game.t, kind: 'upset', headline: 'UPSET WATCH', detail: `${winnerName(c, incumbent)} is trailing in ${title(c)}.`, contestId: c.id, party: party(c.cands[leader].party), fromParty: party(c.cands[incumbent].party), state: c.state });
    }
    if (c.kind !== 'PRES_CD' && c.total > 0 && margin < DROP_MAX_MARGIN) {
      const before = tracker.pctIn[c.id] ?? c.pctIn;
      const oldMargin = tracker.margins[c.id] ?? margin;
      if ((c.pctIn - before >= DROP_MIN_SHARE || (Math.abs(margin - oldMargin) >= DROP_MIN_MARGIN_MOVE && c.pctIn >= DROP_MIN_PCT)) && (dropCounts.get(c.id) ?? 0) < DROP_MAX_EVENTS) {
        const n = (dropCounts.get(c.id) ?? 0) + 1;
        addEvent(tracker, events, { id: `drop:${c.id}:${n}`, t: game.t, kind: 'voteDrop', headline: 'VOTE DROP', detail: `New votes tighten ${title(c)}.`, contestId: c.id, state: c.state, pctBefore: before, pctAfter: c.pctIn, marginAfter: margin });
        dropCounts.set(c.id, n);
      }
    }
    tracker.pctIn[c.id] = c.pctIn; tracker.margins[c.id] = margin;
  }
  for (const chamber of ['PRES', 'SEN', 'HOU'] as const) {
    const standing = makeStanding(onAir, chamber);
    if (standing.clinched) {
      const presidentialCall = chamber === 'PRES' ? game.contests.map(c => ({ c, call: callFor(onAir, c) })).find(x => x.c.kind === 'PRES' && x.call && winnerParty(x.c, x.call) === standing.clinched) : undefined;
      const office = chamber === 'PRES' ? 'PRESIDENCY' : CHAMBER_LABEL[chamber];
      const headline = chamber === 'PRES' && presidentialCall?.call ? `${winnerName(presidentialCall.c, presidentialCall.call.cand)} WINS THE PRESIDENCY` : `${PARTY_PLURAL[standing.clinched]} WIN THE ${office}`;
      addEvent(tracker, events, { id: `control:${chamber}`, t: game.t, kind: 'control', headline, detail: `${PARTY_WORD[standing.clinched]} reach the ${CHAMBER_LABEL[chamber]} threshold.`, party: standing.clinched, chamber });
    }
    if (standing.uncalled === 0 && game.contests.some(c => eligible(c) && chamberOf(c) === chamber)) addEvent(tracker, events, { id: `milestone:${chamber}:called`, t: game.t, kind: 'milestone', headline: `${CHAMBER_LABEL[chamber]} FULLY CALLED`, detail: `Every ${CHAMBER_LABEL[chamber].toLowerCase()} race has been called.` , chamber });
  }
  const allClosed = game.contests.filter(eligible).every(c => c.closeT <= game.t);
  if (allClosed) addEvent(tracker, events, { id: 'milestone:pollsClosed', t: game.t, kind: 'milestone', headline: 'ALL POLLS CLOSED', detail: 'Polls have closed in every contest.' });
  const units = game.contests.filter(eligible).flatMap(c => c.units);
  const expected = units.reduce((n,u) => n + Math.max(u.expected,u.total), 0), counted = units.reduce((n,u) => n + u.total, 0);
  if (expected > 0 && counted / expected >= .5) addEvent(tracker, events, { id: 'milestone:halfVote', t: game.t, kind: 'milestone', headline: 'HALF THE VOTE COUNTED', detail: 'At least half of the expected vote has been counted nationally.' });
  // Compare calls in the same state after each scan; any first matching pair is enough.
  const pres = game.contests.filter(c => c.kind === 'PRES' && eligible(c) && callFor(onAir,c));
  for (const p of pres) for (const other of game.contests.filter(c => c.state === p.state && (c.kind === 'SEN' || c.kind === 'GOV') && callFor(onAir,c))) {
    const pc = callFor(onAir,p)!, oc = callFor(onAir,other)!;
    if (winnerParty(p,pc) !== winnerParty(other,oc)) addEvent(tracker, events, { id: `split:${p.state}:${other.id}`, t: game.t, kind: 'splitTicket', headline: 'SPLIT TICKET', detail: `${p.stateName} splits its aired presidential and ${kindLabel(other.kind).toLowerCase()} calls.`, state: p.state, contestIds: [p.id, other.id] });
  }
  events.sort((a,b) => a.t-b.t || a.id.localeCompare(b.id));
  return { tracker, events };
}

/** A primary season's `tally` counts delegates, not seats, so the seat board is replaced by the primary night board. */
export function isPrimaryNight(game: Game): boolean {
  return Boolean(game.scenario.primary || game.scenario.cycleSeason || game.contests.some(c => c.primary));
}
/** Pickers offer As we stand on election nights and the primary night board during a primary season. */
export function boardOffered(kind: BoardKind, game: Game): boolean {
  // Saved pins, playlists and sessions can still name a graphic that has since been removed.
  if (!(kind in BOARD_LABEL)) return false;
  if (kind === 'pickups') return !isPrimaryNight(game);
  if (kind === 'countyVote' || kind === 'voteType' || kind === 'polls') return !isPrimaryNight(game) && game.contests.length > 0;
  if (kind === 'swingCounties') return !isPrimaryNight(game) && game.contests.some(statewide);
  if (kind === 'swingStates') return !isPrimaryNight(game) && Boolean(game.scenario.modes.pres);
  if (kind === 'delegateCount') return isPrimaryNight(game);
  if (kind === 'presPath') return !isPrimaryNight(game) && Boolean(game.scenario.modes.pres);
  if (kind === 'housePath') return !isPrimaryNight(game) && Boolean(game.scenario.modes.hou);
  return isPrimaryNight(game) ? kind !== 'asWeStand' : kind !== 'primaryNight';
}
/** The shot that actually airs for a request, or null. In a primary As we stand airs as the primary night board,
 *  so saved playlists, pins and cues keep working. The primary board never airs on an election night. */
export function airableShot(shot: Shot, game: Game): Shot | null {
  if (shot.kind !== 'board') return shot;
  if (!(shot.board in BOARD_LABEL)) return null;
  if (shot.board === 'pickups' && isPrimaryNight(game)) return null;
  if (shot.board === 'presPath' || shot.board === 'housePath') return boardOffered(shot.board, game) ? shot : null;
  if (shot.board === 'swingStates') return boardOffered(shot.board, game) ? shot : null;
  if (RACE_BOARDS.has(shot.board)) return boardOffered(shot.board, game) && game.contests.some(c => c.id === shot.contestId) ? shot : null;
  if (isPrimaryNight(game)) return shot.board === 'asWeStand' ? { ...shot, board: 'primaryNight' } : shot;
  return shot.board === 'primaryNight' ? null : shot;
}

export function primaryNightData(onAir: GameView): PrimaryNightData {
  const cycle = onAir.scenario.cycleSeason;
  const parties: ('D' | 'R')[] = cycle ? cycle.parties : [onAir.scenario.primary!.config.party];
  const parts: PrimaryNightParty[] = parties.map(party => {
    const standing = primaryStandingsCached(onAir, cycle ? party : undefined);
    // Delegates first, then states won, then votes counted. Projections never rank a candidate.
    const rows = [...standing.rows].sort((a, b) => b.allocated - a.allocated || b.wins - a.wins || b.votes - a.votes || a.index - b.index);
    // Two parties share the frame, so each shows fewer candidates; the rest count as "more".
    const shown = rows.slice(0, cycle ? 3 : 5).map(row => ({ index: row.index, name: row.candidate.name, last: row.candidate.last, delegates: row.allocated, wins: row.wins }));
    return { party, needed: standing.needed, total: standing.total, allocated: standing.allocated, rows: shown, hidden: rows.length - shown.length, complete: standing.complete };
  });
  const tonight = currentPrimaryNight(primaryNights(onAir));
  const races = [...(tonight?.contests ?? [])].sort((a, b) => a.closeT - b.closeT || a.state.localeCompare(b.state));
  // One chip per state and party: the presidential race speaks for the state when it has one.
  const headline = new Map<string, Contest>();
  for (const race of races) {
    const key = `${race.state}:${partyOf(race) ?? ''}`;
    if (!headline.has(key) || race.kind === 'PRES') headline.set(key, race);
  }
  const states: PrimaryNightState[] = [...headline.values()].map(contest => {
    const call = callFor(onAir, contest);
    const leaderIndex = contest.total > 0 ? contest.votes.indexOf(Math.max(...contest.votes)) : -1;
    const leader = call ? winnerName(contest, call.cand) : leaderIndex >= 0 ? contest.cands[leaderIndex]?.last ?? '' : '';
    const status: PrimaryNightState['status'] = call ? 'called' : onAir.t < contest.closeT ? 'toClose' : leaderIndex >= 0 ? 'leading' : 'counting';
    return { contestId: contest.id, state: contest.state, stateName: contest.stateName, party: partyOf(contest) ?? null, status, leader };
  });
  // Six state chips keep both party panels whole on the frame; the rest count as "+N MORE".
  return { t: onAir.t, date: tonight?.date ?? '', parties: parts, states: states.slice(0, 6), statesHidden: Math.max(0, states.length - 6) };
}

/** The on-air delegate count: each party's candidates by delegates, then states won, then votes counted. Three
 *  candidates per party in a cycle, seven for a single party; the rest count as "+N more". */
export function delegateCountData(onAir: GameView, only?: 'D' | 'R'): DelegateCountData {
  const cycle = onAir.scenario.cycleSeason;
  const parties: ('D' | 'R')[] = (cycle ? cycle.parties : [onAir.scenario.primary!.config.party]).filter(party => !only || party === only);
  const parts: DelegateCountParty[] = parties.map(party => {
    const standing = primaryStandingsCached(onAir, cycle ? party : undefined);
    const rows = [...standing.rows].sort((a, b) => b.allocated - a.allocated || b.wins - a.wins || b.votes - a.votes || a.index - b.index);
    const shown = rows.slice(0, cycle ? 3 : 7).map(row => ({ index: row.index, name: row.candidate.name, last: row.candidate.last, delegates: row.allocated, estimated: row.projected, wins: row.wins }));
    return { party, needed: standing.needed, allocated: standing.allocated, estimated: rows.reduce((total, row) => total + row.projected, 0), rows: shown, hidden: rows.length - shown.length };
  });
  return { t: onAir.t, parties: parts };
}

export function asWeStand(onAir: GameView) {
  const chambers = CHAMBERS.map(c => makeStanding(onAir,c));
  const pickups = pickupsData(onAir).rows;
  return { t: onAir.t, chambers, callsAired: onAir.contests.filter(c => eligible(c) && callFor(onAir,c)).length, contests: onAir.contests.filter(eligible).length, pickups: { D: pickups.filter(r => r.to === 'D').length, R: pickups.filter(r => r.to === 'R').length } };
}
function pickupsData(onAir: GameView, office?: Chamber): PickupsData {
  const rows: PickupRow[] = [];
  const net: PickupsData['net'] = {};
  for (const c of onAir.contests) {
    const call = callFor(onAir,c), from = pickupBaseline(c), chamber = chamberOf(c);
    if (!eligible(c) || (office && chamber !== office) || !call || !from || from === winnerParty(c,call)) continue;
    const to = winnerParty(c,call);
    rows.push({ contestId: c.id, title: title(c), kind: c.kind, state: c.state, from, to, winner: winnerName(c,call.cand), t: call.t });
    if (chamber !== 'PRES') { net[chamber] ??= { D: 0, R: 0 }; if (to === 'D') net[chamber]!.D++; if (from === 'D') net[chamber]!.D--; if (to === 'R') net[chamber]!.R++; if (from === 'R') net[chamber]!.R--; }
  }
  rows.sort((a,b) => b.t-a.t);
  return { rows, net };
}
export function pickups(onAir: GameView): PickupsData { return pickupsData(onAir); }
export function closestRaces(game: GameView, onAir: GameView, n = 5, office?: Chamber, only?: ReadonlySet<string> | null): ClosestData {
  return { rows: game.contests.filter(c => (!only || only.has(c.id)) && (!office || chamberOf(c) === office) && !callFor(onAir, c) && c.total > 0)
    .map(c => raceRow(c, false)).sort((a, b) => a.marginPct - b.marginPct).slice(0, n) };
}
export function stillCounting(game: GameView, onAir = game, n = 6, only?: ReadonlySet<string> | null) {
  const rankedRows: { row: CountingRow; impact: number }[] = [];
  let nationalCounted = 0;
  let nationalExpected = 0;
  for (const contest of game.contests) {
    if ((contest.primary && contest.closeT > game.t) || (only && !only.has(contest.id))) continue;
    let counted = 0;
    let expected = 0;
    for (const unit of contest.units) {
      counted += unit.total;
      expected += Math.max(unit.expected, unit.total);
    }
    nationalCounted += counted;
    nationalExpected += expected;
    if (!contest.total || contest.pctIn >= 1 || expected <= counted || callFor(onAir, contest)) continue;
    const chamber = chamberOf(contest);
    const importance = contest.primary ? 1 : chamber === 'PRES' ? contest.ev : chamber === 'HOU' ? 1 : 10;
    const visible = raceRow(contest, false);
    const neededVotes = visible.runnerUp ? visible.leader.votes - visible.runnerUp.votes + 1 : null;
    const row = { ...visible, remainingVotes: expected - counted,
      requiredShare: contest.cands.length > 2 && contest.primary || neededVotes == null || expected <= counted ? null : (expected - counted + neededVotes) / (2 * (expected - counted)) };
    const impact = importance * (1 - row.marginPct / 100) * (1 - row.pctIn);
    rankedRows.push({ row, impact });
  }
  rankedRows.sort((a, b) => b.impact - a.impact || a.row.contestId.localeCompare(b.row.contestId));
  return { primary:isPrimaryNight(game), tonight: !!only, nationalPctIn: nationalExpected ? nationalCounted / nationalExpected : 0, rows: rankedRows.slice(0, n).map(({ row }) => row) };
}
function primaryClosing(contests: Contest[]) {
  const date = contests[0]?.primary?.date;
  if (!date) return {};
  const day = new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return { day, primaries: contests.length };
}

export function hasBoardContent(board: BoardData | null): boolean {
  if (!board?.data) return false;
  switch (board.kind) {
    case 'comingUp':
    case 'justClosed': return board.data.states.length > 0;
    case 'stateRoundup': return board.data.rows.some(row => row.called || row.pctIn > 0 || row.leader.votes > 0);
    case 'topOfHour': return board.data.calls.length + board.data.pickups.length > 0;
    case 'asWeStand': return board.data.chambers.length > 0;
    case 'presPath': case 'housePath': return true;
    case 'voteType':
    case 'polls': return board.data.rows.length > 0;
    case 'voterMood': return board.data.issues.length > 0;
    case 'delegateCount':
    case 'primaryNight': return board.data.parties.some(p => p.rows.length > 0);
    default: return board.data.rows.length > 0;
  }
}

const OFFICE_ORDER: Contest['kind'][] = ['PRES', 'SEN', 'GOV', 'HOU'];
function upcomingRace(c: Contest) {
  const only = c.primary && c.cands.every(cand => cand.party === c.cands[0]?.party) ? c.cands[0]?.party : undefined;
  const office = c.kind === 'HOU' ? c.label : kindLabel(c.kind);
  return { contestId: c.id, title: title(c), kind: c.kind, label: only === 'D' ? `${office} · Democrats` : only === 'R' ? `${office} · Republicans` : office,
    candidates: c.cands.map(cand => ({ name: cand.name, last: cand.last, party: party(cand.party), incumbent: !!cand.incumbent })) };
}

export function comingUp(game: GameView): ComingUpData {
  const closeT = game.contests.map(c=>c.closeT).filter(t=>t>game.t).sort((a,b)=>a-b)[0];
  if (closeT == null) return null;
  const contests = game.contests.filter(c=>c.closeT===closeT), states = new Map<string,Contest[]>();
  for (const c of contests) { const a=states.get(c.state)??[]; a.push(c); states.set(c.state,a); }
  return { ...primaryClosing(contests), closeT, states: [...states].map(([state,cs])=>({ state,stateName:cs[0].stateName,ev:cs.reduce((a,c)=>a+c.ev,0),races:cs.sort((a,b)=>OFFICE_ORDER.indexOf(a.kind)-OFFICE_ORDER.indexOf(b.kind)).map(upcomingRace) })), presidentRaces:contests.filter(c=>c.kind==='PRES').length, totalEv:contests.filter(c=>c.kind==='PRES').reduce((a,c)=>a+c.ev,0), senateSeats:contests.filter(c=>c.kind==='SEN').length, governorRaces:contests.filter(c=>c.kind==='GOV').length, houseSeats:contests.filter(c=>c.kind==='HOU').length };
}
export function mostRecentClosing(game: Game): number | undefined {
  return game.contests.reduce<number | undefined>((latest, c) =>
    c.closeT <= game.t && (latest === undefined || c.closeT > latest) ? c.closeT : latest, undefined);
}

export function justClosed(game: Game, onAir: Game, closeT = mostRecentClosing(game), airedTimes?: ReadonlyMap<string, number>): JustClosedData {
  if (closeT === undefined) return null;
  const contests = game.contests.filter(c => c.closeT === closeT);
  if (!contests.length) return null;
  const states = closingsAt(game, closeT).flatMap(({ state, stateName }) => {
    const races = contests.filter(c => c.state === state);
    if (!races.length) return [];
    return [{
      state, stateName,
      ev: races.reduce((ev, c) => ev + c.ev, 0),
      houseSeats: races.filter(c => c.kind === 'HOU').length,
      races: races.filter(c => c.kind !== 'HOU').map(c => {
        const call = callFor(onAir, c);
        const status = gameRaceDeskStatus(onAir, c);
        return {
          contestId: c.id, kind: c.kind,
          status: call ? `PROJECTED ${winnerName(c, call.cand)}` :
            status.key === 'too-close' ? 'TOO CLOSE' : 'TOO EARLY',
        };
      }),
    }];
  });
  return {
    ...primaryClosing(contests), closeT, states,
    totalEv: contests.reduce((ev, c) => ev + c.ev, 0),
    presidentRaces: contests.filter(c => c.kind === 'PRES').length,
    houseSeats: contests.filter(c => c.kind === 'HOU').length,
    senateSeats: contests.filter(c => c.kind === 'SEN').length,
    governorRaces: contests.filter(c => c.kind === 'GOV').length,
    projectedAtClose: contests.filter(c => {
      const call = callFor(onAir, c);
      return call && (airedTimes ? airedTimes.get(c.id) ?? Infinity : call.t) <= closeT;
    }).length,
  };
}

export function topOfHour(game: GameView,onAir:GameView,fromT:number):TopOfHourData {
  const calls = game.contests.flatMap(c=>{const call=callFor(onAir,c);return call&&call.t>=fromT&&call.t<=game.t?[{contestId:c.id,title:title(c),winner:winnerName(c,call.cand),party:winnerParty(c,call),t:call.t}]:[]}).sort((a,b)=>a.t-b.t);
  return { primary:isPrimaryNight(game),fromT,toT:game.t,calls,pickups:pickupsData(onAir).rows.filter(r=>r.t>=fromT&&r.t<=game.t),chambers:isPrimaryNight(game) ? [] : CHAMBERS.map(c=>makeStanding(onAir,c)),next:comingUp(game) };
}
export function watchlist(game: GameView, onAir: GameView, contestIds: string[], deskIds: string[] = [], office?: Chamber): WatchlistData {
  const starred = new Set(contestIds);
  const desk = new Set(deskIds);
  const rows: RaceRow[] = [];
  for (const id of new Set([...starred, ...desk])) {
    const c = game.byId.get(id);
    if (!c || (office && chamberOf(c) !== office)) continue;
    const called = Boolean(callFor(onAir, c));
    if (!starred.has(id) && (called || !desk.has(id))) continue;

    // On air: only the public status. Who flagged the race and what the desk thinks stay in the control room.
    const row = raceRow(c, called);
    row.status = called ? 'CALLED' : gameRaceDeskStatus(onAir, c).label;
    rows.push(row);
  }
  return { rows };
}
export function stateRoundup(game:GameView,onAir:GameView,state:string):StateRoundupData {
 const cs=game.contests.filter(c=>c.state===state).sort((a,b)=>{const order:Record<Contest['kind'],number>={PRES:0,PRES_CD:1,SEN:2,GOV:3,HOU:4};return order[a.kind]-order[b.kind]||a.label.localeCompare(b.label)});
 // Every race in a state shares the same voters, so never add races together.
 // Use the biggest statewide race; a state with only House races adds its districts.
 const expectedOf = (c: (typeof cs)[number]) => c.units.reduce((n, unit) => n + unit.expected, 0);
 // The one furthest along: another may not have reported yet while this one has.
 const statewide = cs.filter(c => c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV').sort((a, b) => b.total - a.total || expectedOf(b) - expectedOf(a)).slice(0, 1);
 const basis = statewide.length ? statewide : cs.filter(c => c.kind === 'HOU');
 const expectedTurnout = basis.reduce((sum, c) => sum + expectedOf(c), 0);
 const turnout = basis.reduce((sum, c) => sum + c.total, 0);
 return {state,stateName:cs[0]?.stateName??state,pctIn:expectedTurnout > 0 ? basis.reduce((a,c)=>a+c.pctIn*expectedOf(c),0)/expectedTurnout : 0,turnout:expectedTurnout > 0 ? turnout : null,expectedTurnout:expectedTurnout > 0 ? expectedTurnout : null,rows:cs.map(c=>raceRow(c,Boolean(callFor(onAir,c))))};
}
// Estimate the D minus R margin of the unreported vote using the desk's
// county prior and type shifts. No future batch contents enter the board.
export function countyVote(c?: Contest) {
  const rows = [];
  if (!c) return { title: 'Select a race', rows: [] };
  const d = c.cands.findIndex(candidate => candidate.party === 'D');
  const r = c.cands.findIndex(candidate => candidate.party === 'R');
  for (const unit of c.units) {
    // District pieces can share a name. Keep the estimate paired with its unit.
    const estimate = outstanding({ ...c, units: [unit] })[0];
    if (!estimate || estimate.remaining < 1) continue;
    const left = typeShares(unit).map((share, i) =>
      Math.max(0, unit.expected * share - unit.repT[i].reduce((a, b) => a + b, 0)));
    const total = left.reduce((a, b) => a + b, 0);
    const mix = total ? left.map(n => n / total) : typeShares(unit);
    const tilt = mix.reduce((sum, share, i) => sum + share * (c.shiftHat[i] ?? 0), 0);
    const margin = Math.max(-1, Math.min(1, (unit.prior[d] ?? 0) - (unit.prior[r] ?? 0) + tilt));
    rows.push({ name: unit.name, reported: unit.total, remaining: Math.round(estimate.remaining), mix, margin });
  }
  return { title: title(c).replace(/\s*\u2014\s*/g, ' '), rows: rows.sort((a, b) => b.remaining - a.remaining).slice(0, 10) };
}

/** Early, Election Day and late vote for one race, from reported votes and the pre-count expectation only. */
export function voteType(c?: Contest): VoteTypeData {
  if (!c) return { title: 'Select a race', names: [], rows: [], note: null };
  const top = ranked(c).slice(0, 2);
  const open = c.units.filter(unit => (outstanding({ ...c, units: [unit] })[0]?.remaining ?? 0) >= 1);
  const byType = voteTypeSummary(c);
  const reported = byType.reduce((n, row) => n + row.total, 0);
  const rows = byType.map(({ k, votes, total, expectedShare }) => ({
    type: TYPE_LABEL[k],
    counted: total,
    share: reported > 0 ? total / reported : null,
    expected: expectedShare,
    left: Math.round(open.reduce((n, unit) => n + Math.max(0, unit.expected * typeShares(unit)[k] - unit.repT[k].reduce((a, b) => a + b, 0)), 0)),
    splits: total > 0 ? top.map(i => votes[i] / total) : [],
  }));
  let note: string | null = null;
  if (!c.primary && c.total > 0 && c.cands.length > 1) {
    const [a, b] = c.priorState.map((_, i) => i).sort((x, y) => c.priorState[y] - c.priorState[x]);
    const shift = ((c.votes[a] - c.votes[b]) / c.total - (c.priorState[a] - c.priorState[b])) * 100;
    note = Math.abs(shift) < 0.1 ? 'The counted margin is in line with expectations.'
      : `${c.cands[shift > 0 ? a : b].last} is running ${Math.abs(shift).toFixed(1)} points ahead of expectations in counted votes.`;
  }
  return { title: title(c).replace(/\s*\u2014\s*/g, ' '), names: top.map(i => ({ name: c.cands[i].last, party: c.cands[i].party as Party })), rows, note };
}

/** Turnout and reporting by state, for states whose polls have closed. Largest expected turnout first. */
export function turnoutData(onAir: GameView): TurnoutData {
  const states = new Map<string, Contest[]>();
  for (const c of onAir.contests) if (c.closeT <= onAir.t) states.set(c.state, [...states.get(c.state) ?? [], c]);
  const expectedOf = (c: Contest) => c.units.reduce((n, unit) => n + unit.expected, 0);
  const rows: TurnoutData['rows'] = [];
  for (const [state, contests] of states) {
    // Races share voters, so count each electorate once: its statewide race furthest along, else its districts.
    // Each party's primary has its own voters.
    const electorates = new Map<string, Contest[]>();
    for (const c of contests) {
      const key = c.primary && c.cands.every(cand => cand.party === c.cands[0]?.party) ? c.cands[0]?.party ?? '' : '';
      electorates.set(key, [...electorates.get(key) ?? [], c]);
    }
    const basis = [...electorates.values()].flatMap(cs => {
      const statewide = cs.filter(c => c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV').sort((a, b) => b.total - a.total || expectedOf(b) - expectedOf(a));
      return statewide.length ? statewide.slice(0, 1) : cs.filter(c => c.kind === 'HOU');
    });
    const expected = basis.reduce((n, c) => n + expectedOf(c), 0);
    if (!expected) continue;
    const done = basis.flatMap(c => c.units).filter(unit => unit.done === unit.batches.length);
    const doneExpected = done.reduce((n, unit) => n + unit.expected, 0);
    rows.push({ state, stateName: contests[0]!.stateName, expected,
      pctIn: basis.reduce((n, c) => n + c.pctIn * expectedOf(c), 0) / expected,
      reported: basis.reduce((n, c) => n + c.total, 0),
      pace: doneExpected ? done.reduce((n, unit) => n + unit.total, 0) / doneExpected - 1 : null });
  }
  return { rows: rows.sort((a, b) => b.expected - a.expected || a.state.localeCompare(b.state)) };
}

export function boardData(kind: BoardKind, game: GameView, onAir: GameView, opts: { contestId?: string; watchlist?: string[]; deskWatch?: string[]; state?: string; fromT?: number; closeT?: number; office?: Chamber; tonight?: boolean; airedTimes?: ReadonlyMap<string, number> } = {}): BoardData {
  const { office } = opts;
  // The auto feed on a primary night: race rows come from tonight's primaries, and no later night is previewed.
  const only = opts.tonight ? tonightIds(game) : null;
  const scoped = <T extends GameView>(view: T): T => only ? Object.assign(Object.create(view), { contests: view.contests.filter(c => only.has(c.id)) }) : view;
  const onlyIds = (ids: string[]) => only ? ids.filter(id => only.has(id)) : ids;
  switch (kind) {
    case 'asWeStand': return { kind, data: asWeStand(onAir) };
    case 'presPath': return { kind, data: pathData(onAir, 'PRES') };
    case 'housePath': return { kind, data: pathData(onAir, 'HOU') };
    case 'primaryNight': return { kind, data: primaryNightData(onAir) };
    case 'delegateCount': return { kind, data: delegateCountData(onAir) };
    case 'pickups': return { kind, office, data: pickupsData(onAir, office) };
    case 'closest': return { kind, office, data: closestRaces(game, onAir, Infinity, office, only) };
    case 'stillCounting': return { kind, data: stillCounting(game, onAir, Infinity, only) };
    case 'comingUp': return { kind, data: comingUp(game) };
    case 'justClosed': return { kind, data: justClosed(scoped(game), onAir, opts.closeT, opts.airedTimes) };
    case 'topOfHour': {
      const data = topOfHour(scoped(game), scoped(onAir), opts.fromT ?? Math.floor(game.t / 60) * 60);
      return { kind, data: only ? { ...data, next: null } : data };
    }
    case 'watchlist': return { kind, office, data: watchlist(game, onAir, onlyIds(opts.watchlist ?? []), onlyIds(opts.deskWatch ?? []), office) };
    case 'turnout': return { kind, data: turnoutData(scoped(onAir)) };
    case 'countyVote': return { kind, data: countyVote(onAir.contests.find(c => c.id === opts.contestId)) };
    case 'voteType': return { kind, data: voteType(onAir.contests.find(c => c.id === opts.contestId)) };
    case 'swingCounties': return { kind, data: countySwing(onAir.contests.find(c => c.id === opts.contestId)) };
    case 'swingStates': return { kind, data: stateSwing(scoped(onAir).contests) };
    case 'polls': return { kind, data: pollsVsResults(onAir.contests.find(c => c.id === opts.contestId), onAir.t) };
    case 'voterMood': {
      const { incumbentParty: party, approval, topIssues } = onAir.scenario.env;
      return { kind, data: { party, approval, issues: [...topIssues].sort((a, b) => b.pct - a.pct) } };
    }
    case 'stateRoundup': return { kind, data: stateRoundup(scoped(game), onAir, opts.state ?? closestRaces(game, onAir, 1, undefined, only).rows[0]?.state ?? '') };
  }
}

export function eventChannel(kind: NightEventKind): FeedChannel {
  if (kind === 'deskFlag') return 'desk';
  return kind === 'voteDrop' ? 'votes' : 'events';
}
