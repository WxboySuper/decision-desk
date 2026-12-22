import type { Game } from '../sim/engine';
import type { Candidate, Contest, Kind, TooCloseCall } from '../sim/types';
import { presidentialNominee } from './presidential-projection';

export type RaceDeskStatusKey = 'polls-open' | 'too-early' | 'too-close' | 'ready' | 'complete' | 'projected';
export interface RaceDeskStatus { key: RaceDeskStatusKey; label: string; detail: string }

/** A broadcast designation comes from a recorded desk decision, not a changing
 * vote-margin threshold. Model guidance is offered separately in race analysis. */
export function raceDeskStatus(contest: Contest, t: number, called = false, projectedTooClose = false): RaceDeskStatus {
  if (called) return { key: 'projected', label: 'PROJECTED WINNER', detail: 'Your network has made a projection.' };
  if (t < contest.closeT) return { key: 'polls-open', label: 'POLLS OPEN', detail: 'Voting is still underway.' };
  if (contest.units.length > 0 && contest.unitsDone === contest.units.length) return { key: 'complete', label: 'COUNT COMPLETE', detail: 'All scheduled returns are on the board.' };
  if (projectedTooClose) {
    return { key: 'too-close', label: 'TOO CLOSE TO CALL', detail: 'A decision desk has designated this race too close to call. No winner has been projected by that desk.' };
  }
  // Readiness is desk guidance, not a third on-air designation for an uncalled race.
  if (contest.total > 0 && contest.model && contest.model.p >= .995) return { key: 'ready', label: 'TOO EARLY TO CALL', detail: 'The model is confident. Review the remaining vote before making your call.' };
  return { key: 'too-early', label: 'TOO EARLY TO CALL', detail: 'The available returns do not yet support a confident projection.' };
}

/** Each network owns its decision. A winner call supersedes that network's
 * earlier status; changing margins alone never silently withdraw it. */
export function closeProjectionNetworks(game: Game, contest: Contest): string[] {
  if (game.t < contest.closeT || contest.unitsDone === contest.units.length) return [];
  const networks: string[] = [];
  if (game.tooCloseCalls.has(contest.id) && !game.calls.has(contest.id)) networks.push(game.scenario.network);
  game.scenario.rivals.forEach((rival, index) => {
    if (game.rivalTooCloseCalls[index]?.has(contest.id) && !contest.rivalCalls[index]) networks.push(rival.name);
  });
  return networks;
}

export function gameRaceDeskStatus(game: Game, contest: Contest, called = false): RaceDeskStatus {
  const networks = closeProjectionNetworks(game, contest);
  const status = raceDeskStatus(contest, game.t, called, networks.length > 0);
  return status.key === 'too-close' ? { ...status, detail: `${networks.join(' + ')}: too close to call. You can project a winner when you are ready.` } : status;
}

export interface PollClosing {
  state: string;
  stateName: string;
  closeT: number;
  offices: string[];
  races: number;
}
export interface CloseRaceSnapshot {
  id: string;
  state: string;
  stateName: string;
  title: string;
  kind: Kind;
  pctIn: number;
  total: number;
  electoralVotes?: number;
  candidates: { candidate: Candidate; votes: number; share: number }[];
  networks?: string[];
  projectedAt?: number;
}
export interface ElectionBulletin {
  id: string;
  fromT: number;
  toT: number;
  closings: PollClosing[];
  tooClose: CloseRaceSnapshot[];
}
export interface ElectionBulletinStart { t: number; tooClose: Set<string> }

const officeLabel = (kind: Kind) => kind === 'PRES' || kind === 'PRES_CD' ? 'President' : kind === 'SEN' ? 'Senate' : kind === 'GOV' ? 'Governor' : 'House';
/** What a closing state is voting for. A primary season names the party's primary instead of a general-election office. */
function closingOffice(game: Game, contest: Contest): string {
  if (!game.scenario.primary) return officeLabel(contest.kind);
  const party = contest.primary?.cycle?.party ?? contest.primary?.downBallotParty ?? game.scenario.primary.config.party;
  return party === 'D' ? 'Democratic primary' : party === 'R' ? 'Republican primary' : 'Primary';
}

/** What a closing state is voting for. A primary season names the party's primary instead of a general-election office. */
function closingOffice(game: Game, contest: Contest): string {
  if (!game.scenario.primary) return officeLabel(contest.kind);
  const party = contest.primary?.cycle?.party ?? contest.primary?.downBallotParty ?? game.scenario.primary.config.party;
  return party === 'D' ? 'Democratic primary' : party === 'R' ? 'Republican primary' : 'Primary';
}

/** Store the status before a turn/tick. Reconstructing old history may build the
 * same snapshots, but presentation callers decide which live interval to play. */
export function captureElectionBulletinStart(game: Game): ElectionBulletinStart {
  return { t: game.t, tooClose: new Set(game.tooCloseCalls.keys()) };
}

/** Freeze the returns used for the actual declaration, even when a multiplayer
 * turn has already delivered more ballots by the time its recap is assembled. */
export function captureCloseRaceSnapshot(game: Game, contest: Contest, record?: TooCloseCall): CloseRaceSnapshot {
  const votes = record?.votes ?? contest.votes;
  const total = record?.total ?? contest.total;
  const ranked = contest.cands.map((candidate, i) => ({ candidate: { ...presidentialNominee(game, contest, candidate) }, votes: votes[i] ?? 0, share: total > 0 ? (votes[i] ?? 0) / total : 0 })).sort((a, b) => b.votes - a.votes).slice(0, 2);
  ranked.sort((a, b) => (a.candidate.party === 'R' ? -1 : a.candidate.party === 'D' ? 1 : 0) - (b.candidate.party === 'R' ? -1 : b.candidate.party === 'D' ? 1 : 0));
  return { id: contest.id, state: contest.state, stateName: contest.stateName, title: contest.title, kind: contest.kind, pctIn: record?.pctIn ?? contest.pctIn, total, electoralVotes: contest.kind === 'PRES' || contest.kind === 'PRES_CD' ? contest.ev : undefined, candidates: ranked, ...(record ? { projectedAt: record.t } : {}) };
}

/** The states whose polls close at one moment, grouped for the polls-closing graphic. Describes the schedule only. */
export function closingsAt(game: Game, closeT: number): PollClosing[] {
  const grouped = new Map<string, PollClosing>();
  for (const contest of game.contests) {
    if (contest.closeT !== closeT) continue;
    let state = grouped.get(contest.state);
    if (!state) { state = { state: contest.state, stateName: contest.stateName, closeT, offices: [], races: 0 }; grouped.set(contest.state, state); }
    const office = closingOffice(game, contest);
    if (!state.offices.includes(office)) state.offices.push(office);
    if (contest.kind !== 'PRES_CD') state.races++;
  }
  return [...grouped.values()].sort((a, b) => a.stateName.localeCompare(b.stateName));
}

/** Group simultaneous offices into one state closing. A finished interval only:
 * no future closings, hidden winners, or future vote batches are consulted. */
export function buildElectionBulletin(game: Game, before: ElectionBulletinStart, _excludedContestIds: ReadonlySet<string> = new Set()): ElectionBulletin | null {
  if (game.t <= before.t) return null;
  const grouped = new Map<string, PollClosing>();
  for (const contest of game.contests) {
    if (contest.closeT <= before.t || contest.closeT > game.t) continue;
    const key = `${contest.state}:${contest.closeT}`;
    let state = grouped.get(key);
    if (!state) { state = { state: contest.state, stateName: contest.stateName, closeT: contest.closeT, offices: [], races: 0 }; grouped.set(key, state); }
    const office = closingOffice(game, contest);
    if (!state.offices.includes(office)) state.offices.push(office);
    if (contest.kind !== 'PRES_CD') state.races++;
  }
  const closings = [...grouped.values()].sort((a, b) => a.closeT - b.closeT || a.stateName.localeCompare(b.stateName));
  return closings.length ? { id: `${before.t}:${game.t}`, fromT: before.t, toT: game.t, closings, tooClose: [] } : null;
}

/** All human desks share the same unresolved-race list. A network that already
 * projected a race should not be contradicted by a collective no-projection card. */
export function publiclyCalledContestIds(game: Game): Set<string> {
  return new Set(game.contests.filter(contest => game.calls.has(contest.id) || contest.rivalCalls.some((call, index) => !!call && game.scenario.rivals[index]?.human)).map(contest => contest.id));
}
