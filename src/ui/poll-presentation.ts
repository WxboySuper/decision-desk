import type { Candidate, Poll } from '../sim/types';

export interface PollPoint {
  poll: Poll;
  margin: number;
  low: number;
  high: number;
}

export interface PollSummary {
  leader: Candidate;
  runnerUp: Candidate;
  margin: number;
  count: number;
  newestDaysOut: number;
  low: number;
  high: number;
  points: PollPoint[];
  /** Weighted average share by candidate. */
  shares: number[];
}

function marginAndError(poll: Poll, leader: number, runnerUp: number): { margin: number; error: number } {
  const leaderShare = poll.shares[leader] ?? 0;
  const runnerShare = poll.shares[runnerUp] ?? 0;
  const margin = (leaderShare - runnerShare) * 100;
  const error = 1.96 * Math.sqrt((leaderShare * (1 - leaderShare) + runnerShare * (1 - runnerShare)) / Math.max(1, poll.n)) * 100;
  return { margin, error };
}

export function summarizePolls(polls: Poll[], candidates: Candidate[]): PollSummary | null {
  if (!polls.length || candidates.length < 2) return null;
  const weights = polls.map(poll => Math.sqrt(Math.max(1, poll.n)) / (1 + Math.max(0, poll.daysOut) * .06));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const means = candidates.map((_, index) => polls.reduce((sum, poll, pollIndex) => sum + (poll.shares[index] ?? 0) * weights[pollIndex], 0) / totalWeight);
  const order = candidates.map((_, index) => index).sort((a, b) => means[b] - means[a]);
  const leaderIndex = order[0];
  const runnerIndex = order[1];
  const points = polls.map(poll => {
    const { margin, error } = marginAndError(poll, leaderIndex, runnerIndex);
    return { poll, margin, low: margin - error, high: margin + error };
  });
  const margin = points.reduce((sum, point, index) => sum + point.margin * weights[index], 0) / totalWeight;
  const error = Math.sqrt(points.reduce((sum, point, index) => {
    const halfWidth = (point.high - point.low) / 2;
    return sum + (weights[index] * halfWidth) ** 2;
  }, 0)) / totalWeight;
  return {
    leader: candidates[leaderIndex],
    runnerUp: candidates[runnerIndex],
    margin,
    count: polls.length,
    newestDaysOut: Math.min(...polls.map(poll => Math.max(0, poll.daysOut))),
    low: margin - error,
    high: margin + error,
    points,
    shares: means,
  };
}

export function pollRecency(daysOut: number): string {
  return daysOut === 0 ? 'latest poll is from election day' : `latest poll is ${daysOut} day${daysOut === 1 ? '' : 's'} before election day`;
}
