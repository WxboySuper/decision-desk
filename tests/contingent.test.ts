import { strict as assert } from 'node:assert';
import { resolveElectoralOutcome, type ContingentInput, type EvCandidate, type HouseSeat } from '../src/sim/contingent';

const STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];
const candidates = [
  { id: 'd', name: 'Dana Democrat', party: 'D' as const, ev: 269 },
  { id: 'r', name: 'Rory Republican', party: 'R' as const, ev: 269 },
];
function seatsForStateParties(parties: ('D' | 'R' | 'I')[][]): HouseSeat[] {
  return STATES.flatMap((state, index) => parties[index].map((party) => ({ state, party, ...(party === 'I' ? { caucus: 'D' as const } : {}) })));
}
function input(houseSeats: HouseSeat[], seed = 'contingent-test', candidateList: EvCandidate[] = candidates): ContingentInput {
  return { candidates: candidateList, houseSeats, senateD: 50, senateR: 50, seed };
}

{
  const result = resolveElectoralOutcome(input([], '270', [{ ...candidates[0], ev: 270 }, { ...candidates[1], ev: 268 }]));
  assert.equal(result.decidedBy, 'electoral');
  assert.equal(result.winnerId, 'd');
  assert.deepEqual(result.rounds, []);
}

{
  const parties = STATES.map((_, state) => Array.from({ length: state < 35 ? 9 : 8 }, () => state < 26 ? 'D' as const : 'R' as const));
  const result = resolveElectoralOutcome(input(seatsForStateParties(parties)));
  assert.equal(result.decidedBy, 'contingent');
  assert.equal(result.winnerId, 'd');
  assert.equal(result.rounds[0].tally.d, 26, '26 D delegations choose the D candidate');
  assert.equal(result.rounds[0].delegations.length, 50);
  assert.equal(result.rounds[0].delegations.reduce((total, delegation) => total + delegation.seats, 0), 435);
}

{
  const threeWay = [candidates[0], candidates[1], { id: 'i', name: 'Indy Independent', party: 'I' as const, ev: 28 }];
  const parties = STATES.map((_, state) => Array.from({ length: state < 35 ? 9 : 8 }, () => state < 26 ? 'I' as const : state < 38 ? 'D' as const : 'R' as const));
  const result = resolveElectoralOutcome(input(seatsForStateParties(parties), 'three-way', threeWay));
  assert.equal(result.finalists[0].id, 'd');
  assert.ok(result.finalists.some((candidate) => candidate.id === 'i'));
  assert.equal(result.winnerId, 'i', 'the independent wins with 26 state delegations');
}

{
  const parties = STATES.map((_, state) => {
    const count = state === 0 ? 43 : 8;
    if (state === 0) return [...Array.from({ length: 15 }, () => 'D' as const), ...Array.from({ length: 14 }, () => 'R' as const), ...Array.from({ length: 14 }, () => 'I' as const)];
    return [...Array.from({ length: count / 2 }, () => 'D' as const), ...Array.from({ length: count / 2 }, () => 'R' as const)];
  });
  const result = resolveElectoralOutcome(input(seatsForStateParties(parties), 'deadlock'));
  assert.equal(result.winnerId, null);
  assert.equal(result.rounds.length, 6);
  assert.ok(result.notes.at(-1)?.includes('Vice President-elect'));
}

{
  const parties = STATES.map((_, state) => Array.from({ length: state < 35 ? 9 : 8 }, () => state < 26 ? 'D' as const : 'R' as const));
  const seats = seatsForStateParties(parties);
  assert.deepEqual(resolveElectoralOutcome(input(seats, 'stable')), resolveElectoralOutcome(input(seats, 'stable')));
  assert.deepEqual(resolveElectoralOutcome(input(seats)).rounds[0].delegations.map((delegation) => delegation.state), STATES);
}

console.log('contingent election tests passed');
