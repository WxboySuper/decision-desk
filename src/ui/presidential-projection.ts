import type { Game } from '../sim/engine';
import type { Call, Candidate, Contest } from '../sim/types';
import { captureStateCallResults, type StateCallResults } from './state-call-results';

export const PRESIDENTIAL_MAJORITY = 270;
export interface PresidentialAnnouncement {
  candidate: Candidate;
  candidateKey: string;
  electoralVotes: number;
  decisiveContestId: string;
}
export type CallPresentation =
  | { kind: 'race'; contestId: string; call: Call; results: StateCallResults }
  | { kind: 'president'; contestId: string; announcement: PresidentialAnnouncement };

/** A party is not a candidate: never combine different independent or third-party nominees. */
export function presidentialCandidateKey(candidate: Candidate): string {
  return JSON.stringify([candidate.party, candidate.name]);
}

/** Legacy/current scenarios give split districts local D/R names. Their electors belong to
 * the same national ticket; normalize only those two parties without changing seeded games. */
export function presidentialNominee(game: Game, contest: Contest, candidate: Candidate): Candidate {
  if (contest.kind === 'PRES_CD' && (candidate.party === 'D' || candidate.party === 'R')) {
    return game.contests.find(race => race.kind === 'PRES')?.cands.find(nominee => nominee.party === candidate.party) ?? candidate;
  }
  return candidate;
}

/** Only the player's recorded, still-valid projections count toward a presidential call. */
export function presidentialCalledVotes(game: Game, excluded = new Set<string>()): Map<string, { candidate: Candidate; electoralVotes: number }> {
  const totals = new Map<string, { candidate: Candidate; electoralVotes: number }>();
  for (const contest of game.contests) {
    if ((contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') || excluded.has(contest.id)) continue;
    const call = game.calls.get(contest.id);
    if (!call || call.verdict === 'retracted' || call.verdict === 'miscall') continue;
    const chosen = contest.cands[call.cand];
    if (!chosen) continue;
    const candidate = presidentialNominee(game, contest, chosen);
    const key = presidentialCandidateKey(candidate);
    const prior = totals.get(key)?.electoralVotes ?? 0;
    totals.set(key, { candidate, electoralVotes: prior + contest.ev });
  }
  return totals;
}

/** Receives explicit successful-call events; loading/replaying a game alone never announces a win. */
export class CallPresentationQueue {
  private seen: Map<string, Call>;
  entries: CallPresentation[] = [];
  constructor(private game: Game) {
    // Existing saves and multiplayer replay have already made these calls before the desk mounts.
    this.seen = new Map(game.calls);
  }

  present(contestIds: readonly string[]): boolean {
    this.prune();
    const fresh = [...new Set(contestIds)].filter(id => {
      const call = this.game.calls.get(id);
      return call && call.verdict !== 'retracted' && this.game.byId.has(id) && this.seen.get(id) !== call;
    });
    if (!fresh.length) return false;
    // A resolved multiplayer turn commits several calls before this handler runs. Reconstruct its
    // starting tally, then add those calls in order so the decisive state's graphic comes first.
    const totals = presidentialCalledVotes(this.game, new Set(fresh));
    const additions: CallPresentation[] = [];
    for (const id of fresh) {
      const call = this.game.calls.get(id)!;
      const contest = this.game.byId.get(id)!;
      this.seen.set(id, call);
      additions.push({ kind: 'race', contestId: id, call, results: captureStateCallResults(contest) });
      if ((contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') || call.verdict === 'miscall') continue;
      const chosen = contest.cands[call.cand];
      if (!chosen) continue;
      const candidate = presidentialNominee(this.game, contest, chosen);
      const key = presidentialCandidateKey(candidate);
      const before = totals.get(key)?.electoralVotes ?? 0;
      const after = before + contest.ev;
      totals.set(key, { candidate, electoralVotes: after });
      if (before < PRESIDENTIAL_MAJORITY && after >= PRESIDENTIAL_MAJORITY) {
        additions.push({ kind: 'president', contestId: id, announcement: {
          candidate, candidateKey: key, electoralVotes: after, decisiveContestId: id,
        } });
      }
    }
    this.entries = [...this.entries, ...additions];
    return true;
  }

  /** Multiplayer can keep counting under a graphic. Remove retracted/corrected queued winners. */
  prune(): boolean {
    const totals = presidentialCalledVotes(this.game);
    const entries = this.entries.filter(entry => entry.kind === 'race'
      ? this.game.calls.get(entry.contestId) === entry.call && entry.call.verdict !== 'retracted'
      : (totals.get(entry.announcement.candidateKey)?.electoralVotes ?? 0) >= PRESIDENTIAL_MAJORITY);
    if (entries.length === this.entries.length) return false;
    this.entries = entries;
    return true;
  }

  dismiss(): void {
    this.entries = this.entries.slice(1);
    this.prune();
  }
}
