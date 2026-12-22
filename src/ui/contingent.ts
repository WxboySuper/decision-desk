import type { Game } from '../sim/engine';
import { resolveElectoralOutcome, type ContingentResult, type EvCandidate, type HouseSeat } from '../sim/contingent';
import type { Candidate } from '../sim/types';
import { PRESIDENTIAL_MAJORITY, presidentialCalledVotes, presidentialCandidateKey, presidentialNominee } from './presidential-projection';

/**
 * 'open'       someone can still reach 270
 * 'no-path'    races remain uncalled, but no candidate can reach 270 any more
 * 'contingent' every presidential race is called and nobody has 270: the House decides
 * 'decided'    a candidate has 270
 */
export type PresidentialStatus = 'open' | 'no-path' | 'contingent' | 'decided';

export function presidentialStatus(game: Game): PresidentialStatus {
  const races = game.contests.filter(contest => contest.kind === 'PRES' || contest.kind === 'PRES_CD');
  if (!races.length || game.scenario.primary) return 'open';
  const total = races.reduce((sum, race) => sum + race.ev, 0);
  const called = presidentialCalledVotes(game);
  const calledTotal = [...called.values()].reduce((sum, entry) => sum + entry.electoralVotes, 0);
  if ([...called.values()].some(entry => entry.electoralVotes >= PRESIDENTIAL_MAJORITY)) return 'decided';
  const undecided = Math.max(0, total - calledTotal);
  const nominees = races.find(race => race.kind === 'PRES')?.cands ?? [];
  const reachable = nominees.some(candidate => (called.get(presidentialCandidateKey(candidate))?.electoralVotes ?? 0) + undecided >= PRESIDENTIAL_MAJORITY);
  if (reachable) return 'open';
  return undecided > 0 ? 'no-path' : 'contingent';
}

/** Final electoral votes by candidate from the actual results (hidden truth; only call after the night is decided). */
export function actualElectoralVotes(game: Game): EvCandidate[] {
  const totals = new Map<string, EvCandidate>();
  for (const contest of game.contests) {
    if (contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') continue;
    const chosen = contest.cands[contest.winner];
    if (!chosen) continue;
    const nominee: Candidate = presidentialNominee(game, contest, chosen);
    const key = presidentialCandidateKey(nominee);
    const entry = totals.get(key) ?? { id: key, name: nominee.name, party: nominee.party, ev: 0 };
    entry.ev += contest.ev;
    totals.set(key, entry);
  }
  return [...totals.values()].sort((a, b) => b.ev - a.ev);
}

/** House winners by seat. Without a House board, each state's delegation follows its presidential result (noted in the UI). */
export function houseSeatsFor(game: Game): { seats: HouseSeat[]; simulated: boolean } {
  const house = game.contests.filter(contest => contest.kind === 'HOU');
  if (house.length) {
    return {
      simulated: true,
      seats: house.map(contest => {
        const winner = contest.cands[contest.winner];
        return { state: contest.state, party: winner?.party ?? 'O', ...(winner?.caucus ? { caucus: winner.caucus } : {}), ...(winner ? { name: winner.name } : {}) };
      }),
    };
  }
  const seats: HouseSeat[] = [];
  for (const contest of game.contests.filter(race => race.kind === 'PRES')) {
    const winner = contest.cands[contest.winner];
    const party = winner?.party === 'D' || winner?.party === 'R' ? winner.party : winner?.caucus ?? 'R';
    const count = Math.max(1, Math.round(contest.ev / 2.4));
    for (let i = 0; i < count; i++) seats.push({ state: contest.state, party });
  }
  return { seats, simulated: false };
}

export function contingentResult(game: Game): { result: ContingentResult; houseSimulated: boolean } | null {
  const candidates = actualElectoralVotes(game);
  if (candidates.some(candidate => candidate.ev >= PRESIDENTIAL_MAJORITY)) return null;
  const { seats, simulated } = houseSeatsFor(game);
  const base = game.scenario.senBase;
  const result = resolveElectoralOutcome({
    candidates,
    houseSeats: seats.filter(seat => seat.state !== 'DC'),
    senateD: base.dHold + base.iHoldD,
    senateR: base.rHold + base.iHoldR,
    seed: game.scenario.seed,
  });
  return { result, houseSimulated: simulated };
}
