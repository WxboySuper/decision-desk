import type { PlayerInfo, TurnResolution } from '../../shared/protocol';
import type { Game } from '../../sim/engine';
import { TOO_CLOSE_CALL, type Candidate, type Contest } from '../../sim/types';
import { presidentialCandidateKey, presidentialNominee, type PresidentialAnnouncement } from '../presidential-projection';
import { captureStateCallResults, type StateCallResults } from '../state-call-results';
import { buildTurnRecap, captureTurnRecapStart, type TurnRecap } from '../turn-recap';
import { replayCycleLog, replayLog, currentCycleGame } from './replay';
import type { CycleGame } from '../../sim/cycle-game';
import { buildElectionBulletin, captureElectionBulletinStart, publiclyCalledContestIds, captureCloseRaceSnapshot, type CloseRaceSnapshot, type ElectionBulletin } from '../election-bulletins';

export interface CallingNetwork { id: string; name: string }
export interface SharedRaceCall {
  key: string;
  contestId: string;
  candidateIndex: number;
  candidate: Candidate;
  networks: CallingNetwork[];
  incorrect: boolean;
  results?: StateCallResults;
}
export interface SharedPresidentialCall {
  key: string;
  announcement: PresidentialAnnouncement;
  networks: CallingNetwork[];
}
export interface SharedTurnReport {
  turn: number;
  fromT: number;
  toT: number;
  batches: number;
  calls: SharedRaceCall[];
  presidential: SharedPresidentialCall[];
  networkCallCount: number;
  recap?: TurnRecap;
  bulletin?: ElectionBulletin;
}

function recordedCall(game: Game, contest: Contest, playerId: string, you: string | null, players: PlayerInfo[]) {
  if (playerId === you) return game.calls.get(contest.id);
  const rivalIndex = players.filter(player => player.id !== you).findIndex(player => player.id === playerId);
  return rivalIndex < 0 ? undefined : contest.rivalCalls[rivalIndex];
}
function recordedTooClose(game: Game, contest: Contest, playerId: string, you: string | null, players: PlayerInfo[]) {
  if (playerId === you) return game.tooCloseCalls.get(contest.id);
  const rivalIndex = players.filter(player => player.id !== you).findIndex(player => player.id === playerId);
  return rivalIndex < 0 ? undefined : game.rivalTooCloseCalls[rivalIndex]?.get(contest.id);
}
const presidential = (contest: Contest) => contest.kind === 'PRES' || contest.kind === 'PRES_CD';
const wrong = (contest: Contest, candidateIndex: number) => contest.unitsDone === contest.units.length && contest.winner !== candidateIndex;
const order = { PRES: 0, PRES_CD: 1, SEN: 2, GOV: 3, HOU: 4 };

/** Freeze only public presidential returns before the resolution advances the count. */
export function captureSubmittedResults(game: Game, entry: TurnResolution): Map<string, StateCallResults> {
  const results = new Map<string, StateCallResults>();
  for (const submissions of Object.values(entry.submissions)) for (const submission of submissions) {
    if (submission.cand === TOO_CLOSE_CALL || results.has(submission.contestId)) continue;
    const contest = game.byId.get(submission.contestId);
    if (contest && presidential(contest) && !contest.primary) results.set(contest.id, captureStateCallResults(contest));
  }
  return results;
}

/** Read only accepted, publicly resolved human calls. Never infer calls from staged picks,
 * leading votes, AI rivals, or another network's electoral tally. All viewers get the same list. */
export function buildSharedTurnReport(game: Game, entry: TurnResolution, fromT: number, you: string | null, players: PlayerInfo[], results?: ReadonlyMap<string, StateCallResults>, recap?: TurnRecap, bulletin?: ElectionBulletin | null): SharedTurnReport {
  const grouped = new Map<string, SharedRaceCall>();
  const closeDeclarations = new Map<string, CloseRaceSnapshot>();
  const accepted = new Map<string, Set<string>>();
  const sortedPlayers = [...players].sort((a, b) => a.id.localeCompare(b.id));
  let networkCallCount = 0;
  for (const player of sortedPlayers) {
    const seen = new Set<string>();
    const seenClose = new Set<string>();
    accepted.set(player.id, seen);
    for (const submission of entry.submissions[player.id] ?? []) {
      const contest = game.byId.get(submission.contestId);
      if (!contest || seen.has(contest.id) || !Number.isInteger(submission.cand)) continue;
      if (submission.cand === TOO_CLOSE_CALL) {
        const record = recordedTooClose(game, contest, player.id, you, players);
        // Repeated or superseded declarations do not replay. The stored public
        // snapshot is the data available when this network made its decision.
        if (!record || record.t !== fromT || recordedCall(game, contest, player.id, you, players) || seenClose.has(contest.id)) continue;
        seenClose.add(contest.id);
        let item = closeDeclarations.get(contest.id);
        if (!item) { item = { ...captureCloseRaceSnapshot(game, contest, record), networks: [] }; closeDeclarations.set(contest.id, item); }
        item.networks!.push(player.name);
        networkCallCount++;
        continue;
      }
      const chosen = contest.cands[submission.cand];
      const record = recordedCall(game, contest, player.id, you, players);
      // An older call repeated in a later submission is not a new projection.
      if (!chosen || !record || record.t !== fromT || record.cand !== submission.cand) continue;
      seen.add(contest.id);
      networkCallCount++;
      const key = `${contest.id}:${submission.cand}`;
      let item = grouped.get(key);
      if (!item) {
        item = { key, contestId: contest.id, candidateIndex: submission.cand, candidate: { ...presidentialNominee(game, contest, chosen) }, networks: [], incorrect: wrong(contest, submission.cand), ...(results?.has(contest.id) ? { results: results.get(contest.id)! } : {}) };
        grouped.set(key, item);
      }
      item.networks.push({ id: player.id, name: player.name });
    }
  }
  const calls = [...grouped.values()].sort((a, b) => {
    const first = game.byId.get(a.contestId)!, second = game.byId.get(b.contestId)!;
    return order[first.kind] - order[second.kind] || a.contestId.localeCompare(b.contestId) || a.candidateIndex - b.candidateIndex;
  });

  // A network reaching 270 is its own projection, never the sum of competing desks.
  const winners = new Map<string, SharedPresidentialCall>();
  for (const player of sortedPlayers) {
    const totals = new Map<string, number>();
    const fresh = accepted.get(player.id)!;
    for (const contest of game.contests) {
      if (!presidential(contest) || fresh.has(contest.id)) continue;
      const record = recordedCall(game, contest, player.id, you, players);
      const candidate = record && contest.cands[record.cand];
      if (!candidate || wrong(contest, record.cand)) continue;
      const key = presidentialCandidateKey(presidentialNominee(game, contest, candidate));
      totals.set(key, (totals.get(key) ?? 0) + contest.ev);
    }
    for (const call of calls) {
      const contest = game.byId.get(call.contestId)!;
      if (!fresh.has(contest.id) || call.incorrect || !presidential(contest) || !call.networks.some(network => network.id === player.id)) continue;
      const candidateKey = presidentialCandidateKey(call.candidate);
      const before = totals.get(candidateKey) ?? 0, after = before + contest.ev;
      totals.set(candidateKey, after);
      if (before >= 270 || after < 270) continue;
      const key = `${candidateKey}:${after}:${contest.id}`;
      let winner = winners.get(key);
      if (!winner) {
        winner = { key, announcement: { candidate: call.candidate, candidateKey, electoralVotes: after, decisiveContestId: contest.id }, networks: [] };
        winners.set(key, winner);
      }
      winner.networks.push({ id: player.id, name: player.name });
    }
  }
  const tooClose = [...closeDeclarations.values()].sort((a, b) => order[a.kind] - order[b.kind] || a.id.localeCompare(b.id));
  const sharedBulletin = tooClose.length ? { id: `turn:${entry.turn}`, fromT, toT: game.t, closings: bulletin?.closings ?? [], tooClose } : bulletin;
  return { turn: entry.turn, fromT, toT: game.t, batches: game.lastTurn?.turn === entry.turn ? game.lastTurn.batches : 0, calls, presidential: [...winners.values()], networkCallCount, ...(recap ? { recap } : {}), ...(sharedBulletin ? { bulletin: sharedBulletin } : {}) };
}

/** Initial/history replay stays silent. Only live resolutions newly applied in sequence
 * produce reports, so duplicates, reconnect history and out-of-order gaps never replay them. */
export function replaySharedReports(game: Game, log: TurnResolution[], applied: number, you: string | null, players: PlayerInfo[], liveTurns: ReadonlySet<number>) {
  const reports: SharedTurnReport[] = [];
  const snapshots: SharedTurnReport[] = [];
  let results: ReadonlyMap<string, StateCallResults> | undefined;
  let before: ReturnType<typeof captureTurnRecapStart> | undefined;
  let bulletinStart: ReturnType<typeof captureElectionBulletinStart> | undefined;
  const next = replayLog(game, log, applied, you, players.filter(player => player.id !== you), undefined, (entry, fromT) => {
    const report = buildSharedTurnReport(game, entry, fromT, you, players, results, before ? buildTurnRecap(game, before) : undefined, bulletinStart ? buildElectionBulletin(game, bulletinStart, publiclyCalledContestIds(game)) : undefined);
    snapshots.push(report);
    if (liveTurns.has(entry.turn)) reports.push(report);
  }, entry => { results = captureSubmittedResults(game, entry); before = captureTurnRecapStart(game); bulletinStart = captureElectionBulletinStart(game); });
  return { applied: next, reports, snapshots };
}

/** Cycle rooms keep the same report format while switching the report source from primaries to the general night. */
export function replaySharedCycleReports(cycle: CycleGame, log: TurnResolution[], applied: number, you: string | null, players: PlayerInfo[], liveTurns: ReadonlySet<number>) {
  const reports: SharedTurnReport[] = [], snapshots: SharedTurnReport[] = [];
  let results: ReadonlyMap<string, StateCallResults> | undefined;
  let before: ReturnType<typeof captureTurnRecapStart> | undefined;
  let bulletinStart: ReturnType<typeof captureElectionBulletinStart> | undefined;
  const next = replayCycleLog(cycle, log, applied, you, players.filter(player => player.id !== you), undefined, (entry, fromT) => {
    const game = currentCycleGame(cycle);
    const report = buildSharedTurnReport(game, entry, fromT, you, players, results, before ? buildTurnRecap(game, before) : undefined, bulletinStart ? buildElectionBulletin(game, bulletinStart, publiclyCalledContestIds(game)) : undefined);
    snapshots.push(report);
    if (liveTurns.has(entry.turn)) reports.push(report);
  }, (entry) => { const game = currentCycleGame(cycle); results = captureSubmittedResults(game, entry); before = captureTurnRecapStart(game); bulletinStart = captureElectionBulletinStart(game); });
  return { applied: next, reports, snapshots };
}

/** Optional replay contains only poll closings, never previously viewed calls. */
export function sharedPollClosingReplay(report: SharedTurnReport): ElectionBulletin | null {
  return report.bulletin?.closings.length ? { ...report.bulletin, tooClose: [] } : null;
}

/** Legacy rooms only interrupt for accepted desk decisions, not routine closings. */
export function hasSharedReportDecisions(report: SharedTurnReport): boolean {
  return report.calls.length > 0 || !!report.bulletin?.tooClose.length;
}

/** House races and known incorrect calls belong in the summary, never a winner reel.
 * Routine poll closings stay in the recap; only explicit close-race decisions play. */
export function sharedReportReel(game: Game, report: SharedTurnReport) {
  const reel: ({ kind: 'race'; call: SharedRaceCall } | { kind: 'president'; call: SharedPresidentialCall } | { kind: 'bulletin'; bulletin: ElectionBulletin })[] = [];
  for (const call of report.calls) {
    if (call.incorrect || game.byId.get(call.contestId)?.kind === 'HOU') continue;
    reel.push({ kind: 'race', call });
    for (const winner of report.presidential) {
      if (winner.announcement.decisiveContestId === call.contestId && winner.announcement.candidateKey === presidentialCandidateKey(call.candidate)) reel.push({ kind: 'president', call: winner });
    }
  }
  if (report.bulletin?.tooClose.length) reel.push({ kind: 'bulletin', bulletin: { ...report.bulletin, closings: [] } });
  return reel;
}
