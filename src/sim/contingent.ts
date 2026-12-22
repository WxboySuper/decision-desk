import type { Party } from './types';
import { hashSeed, makeRng } from './rng';

export interface EvCandidate { id: string; name: string; party: Party; ev: number }
export interface HouseSeat { state: string; party: Party; caucus?: 'D' | 'R'; name?: string }
export interface ContingentInput {
  candidates: EvCandidate[];
  houseSeats: HouseSeat[];
  senateD: number;
  senateR: number;
  seed: string;
}
export interface DelegationVote {
  state: string;
  seats: number;
  d: number;
  r: number;
  other: number;
  vote: string;
  reason: string;
}
export interface ContingentResult {
  decidedBy: 'electoral' | 'contingent';
  winnerId: string | null;
  finalists: EvCandidate[];
  rounds: { round: number; tally: Record<string, number>; delegations: DelegationVote[]; winnerId: string | null }[];
  needed: 26;
  notes: string[];
}

/**
 * D < I/G < L < R is the ideological order used when a major-party candidate
 * is absent from the finalists. I and G share a midpoint; O has no fixed place.
 */
export const FINALIST_RULE_NOTE = 'The House considers the three highest electoral-vote candidates. When a D or R nominee is absent, that delegation member backs the closest finalist on the D-I/G-L-R ideological order. Independent and minor-party members prefer their own finalist, then their caucus party, then a seeded choice.';

const STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];
const PARTY_ORDER: Partial<Record<Party, number>> = { D: 0, I: 1, G: 1, L: 2, R: 3 };
const MAX_ROUNDS = 6;

function partyCandidate(finalists: EvCandidate[], party: Party): EvCandidate | undefined {
  return finalists.find((candidate) => candidate.party === party);
}

function nearestFinalist(finalists: EvCandidate[], party: 'D' | 'R'): EvCandidate {
  const target = PARTY_ORDER[party]!;
  return [...finalists].sort((a, b) => {
    const da = PARTY_ORDER[a.party] === undefined ? Number.POSITIVE_INFINITY : Math.abs(PARTY_ORDER[a.party]! - target);
    const db = PARTY_ORDER[b.party] === undefined ? Number.POSITIVE_INFINITY : Math.abs(PARTY_ORDER[b.party]! - target);
    return da - db || b.ev - a.ev || a.id.localeCompare(b.id);
  })[0];
}

function preferredCandidate(seat: HouseSeat, finalists: EvCandidate[], rng: ReturnType<typeof makeRng>): EvCandidate {
  if (seat.party === 'D' || seat.party === 'R') {
    return partyCandidate(finalists, seat.party) ?? nearestFinalist(finalists, seat.party);
  }
  const own = partyCandidate(finalists, seat.party);
  if (own) return own;
  const caucus = seat.caucus ? partyCandidate(finalists, seat.caucus) : undefined;
  if (caucus) return caucus;
  return rng.pick(finalists);
}

export function resolveElectoralOutcome(input: ContingentInput): ContingentResult {
  const electoralWinner = input.candidates.find((candidate) => candidate.ev >= 270);
  if (electoralWinner) {
    return {
      decidedBy: 'electoral', winnerId: electoralWinner.id, finalists: [], rounds: [], needed: 26,
      notes: [`${electoralWinner.name} reached ${electoralWinner.ev} electoral votes and wins the presidency.`],
    };
  }

  const finalists = [...input.candidates]
    .filter((candidate) => candidate.ev > 0)
    .sort((a, b) => b.ev - a.ev || a.id.localeCompare(b.id))
    .slice(0, 3);
  const notes = ['No candidate reached 270 electoral votes.'];
  notes.push(`The House chooses among the top ${finalists.length}: ${finalists.map((candidate) => `${candidate.name} (${candidate.ev} EV)`).join(', ')}.`);
  notes.push(FINALIST_RULE_NOTE);

  const seatsByState = new Map(STATES.map((state) => [state, [] as HouseSeat[]]));
  for (const seat of input.houseSeats) {
    const seats = seatsByState.get(seat.state.toUpperCase());
    if (seats) seats.push(seat);
  }
  const rounds: ContingentResult['rounds'] = [];
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const tally: Record<string, number> = Object.fromEntries(finalists.map((candidate) => [candidate.id, 0]));
    const delegations: DelegationVote[] = STATES.map((state) => {
      const seats = seatsByState.get(state)!;
      const counts = new Map(finalists.map((candidate) => [candidate.id, 0]));
      seats.forEach((seat, index) => {
        const rng = makeRng(hashSeed(`${input.seed}:${state}:${index}:${round}`));
        const preferred = preferredCandidate(seat, finalists, makeRng(hashSeed(`${input.seed}:${state}:${index}:preference`)));
        let chosen = preferred;
        // Each later ballot gives a small chance for a member to cross to another finalist.
        if (round > 1 && finalists.length > 1 && rng.chance(0.005 * (round - 1))) {
          chosen = rng.pick(finalists.filter((candidate) => candidate.id !== preferred.id));
        }
        counts.set(chosen.id, (counts.get(chosen.id) ?? 0) + 1);
      });
      const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const leader = ordered[0];
      const hasMajority = !!leader && leader[1] > seats.length / 2;
      const vote = hasMajority ? leader[0] : 'split';
      if (vote !== 'split') tally[vote] = (tally[vote] ?? 0) + 1;
      const d = seats.filter((seat) => seat.party === 'D').length;
      const r = seats.filter((seat) => seat.party === 'R').length;
      return {
        state, seats: seats.length, d, r, other: seats.length - d - r, vote,
        reason: hasMajority
          ? `${counts.get(vote)}/${seats.length} members form a majority.`
          : seats.length === 0 ? 'No House seats were supplied for this state.' : 'No finalist received a majority of the delegation.',
      };
    });
    const winnerId = Object.entries(tally).find(([, votes]) => votes >= 26)?.[0] ?? null;
    rounds.push({ round, tally, delegations, winnerId });
    notes.push(`After ballot ${round}, the state-delegation tally is ${finalists.map((candidate) => `${candidate.name} ${tally[candidate.id] ?? 0}`).join(', ')}; 26 states are needed.`);
    if (winnerId) {
      const winner = finalists.find((candidate) => candidate.id === winnerId)!;
      notes.push(`${winner.name} wins the contingent election in the House.`);
      break;
    }
  }
  const winnerId = rounds.at(-1)?.winnerId ?? null;
  if (!winnerId) {
    const vpWinnerParty: 'D' | 'R' = input.senateD > input.senateR ? 'D' : 'R';
    notes.push(`The Senate is assumed to choose the ${vpWinnerParty} ticket's Vice President-elect.`);
    notes.push('The House did not elect a president after six ballots. The Vice President-elect acts as President until the House resolves the election.');
  }
  return { decidedBy: 'contingent', winnerId, finalists, rounds, needed: 26, notes };
}
