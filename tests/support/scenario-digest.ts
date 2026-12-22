import { createHash } from 'node:crypto';
import type { Contest, Scenario } from '../../src/sim/types';

/**
 * A stable fingerprint of everything a generated night decides: vote batches, units, polls,
 * forecasts and results. Fields that a later change may legitimately set (incumbent party,
 * the open-seat flag, candidate incumbent markers) are left out, so the digest tracks the
 * replayed output rather than the labels.
 */
export function contestDigest(contest: Contest): unknown {
  return {
    id: contest.id,
    kind: contest.kind,
    cands: contest.cands.map(candidate => [candidate.name, candidate.party]),
    finalVotes: contest.finalVotes,
    winner: contest.winner,
    priorState: contest.priorState,
    forecast: contest.forecast,
    preExpect: contest.preExpect,
    polls: contest.polls,
    pollAvg: contest.pollAvg,
    exit: contest.exit,
    units: contest.units.map(unit => ({
      name: unit.name,
      fips: unit.fips,
      expected: unit.expected,
      prior: unit.prior,
      urban: unit.urban,
      batches: unit.batches.map(batch => ({ t: batch.t, type: batch.type, votes: batch.votes })),
    })),
  };
}

export function scenarioDigest(scenario: Scenario): string {
  const body = JSON.stringify(scenario.contests.map(contestDigest));
  return createHash('sha256').update(body).digest('hex');
}
