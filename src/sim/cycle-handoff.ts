import { STATE_BY_ABBR } from './data';
import { hashSeed, makeRng, clamp } from './rng';
import type { Candidate, Contest, Scenario } from './types';

export interface NomineeProfile {
  name: string;
  party: 'D' | 'R';
  color?: string;
  portraitId?: string;
  homeState: string;
  coalition: string;
  regionStrength: Record<string, number>;
  urbanLean: number;
  momentum: number;
  delegateShare: number;
  bruising: number;
}

export interface VpProfile { name: string; homeState: string; effect: number }
export type DownBallotNominees = Record<string, Partial<Record<'D' | 'R', string>>>;
export interface CycleHandoff {
  seed: string;
  nominees: { D: NomineeProfile; R: NomineeProfile };
  vps: { D: VpProfile; R: VpProfile };
  downBallot?: DownBallotNominees;
}

export function generalSeedFor(cycleSeed: string): string { return `${cycleSeed}::general`; }

function clampProfile(profile: NomineeProfile): NomineeProfile {
  return {
    ...profile,
    regionStrength: Object.fromEntries(Object.entries(profile.regionStrength ?? {}).map(([region, value]) => [region, clamp(value, -1, 1)])),
    urbanLean: clamp(profile.urbanLean, -1, 1),
    momentum: clamp(profile.momentum, -.6, .6),
    delegateShare: clamp(profile.delegateShare, 0, 1),
    bruising: clamp(profile.bruising, 0, 1),
  };
}

function adjustPair(shares: number[], marginPoints: number): number[] {
  if (shares.length < 2 || marginPoints === 0) return [...shares];
  const result = [...shares];
  const transfer = marginPoints / 200;
  const d = result[0] ?? 0, r = result[1] ?? 0;
  // Keep the other-candidate share fixed and scale the requested transfer to available votes.
  const applied = clamp(transfer, -d, r);
  result[0] = d + applied;
  result[1] = r - applied;
  return result;
}

function contestSwing(contest: Contest, handoff: CycleHandoff): number {
  const state = STATE_BY_ABBR[contest.state];
  const d = handoff.nominees.D, r = handoff.nominees.R;
  const region = state?.region ?? '';
  const regionEffect = ((d.regionStrength[region] ?? 0) - (r.regionStrength[region] ?? 0)) * .24;
  const homeEffect = (contest.state === d.homeState ? .32 : 0) - (contest.state === r.homeState ? .32 : 0);
  const vpEffect = (contest.state === handoff.vps.D.homeState ? clamp(handoff.vps.D.effect, -1, 1) * .18 : 0) - (contest.state === handoff.vps.R.homeState ? clamp(handoff.vps.R.effect, -1, 1) * .18 : 0);
  const urbanEffect = (d.urbanLean - r.urbanLean) * ((contest.units.reduce((n, u) => n + u.expected * u.urban, 0) / Math.max(1, contest.units.reduce((n, u) => n + u.expected, 0))) - .5) * .22;
  const momentumEffect = (d.momentum - r.momentum) * .22;
  const unityEffect = (r.bruising - d.bruising) * .45;
  const delegatesEffect = ((d.delegateShare - .5) - (r.delegateShare - .5)) * .12;
  // Labelled jitter breaks identical state shifts while remaining independent of generator draws.
  const hasProfileSignal = regionEffect !== 0 || homeEffect !== 0 || vpEffect !== 0 || urbanEffect !== 0 || momentumEffect !== 0 || unityEffect !== 0 || delegatesEffect !== 0;
  const jitter = hasProfileSignal ? makeRng(hashSeed(`cycle:handoff:${handoff.seed}:${contest.id}`)).range(-.025, .025) : 0;
  return clamp(regionEffect + homeEffect + vpEffect + urbanEffect + momentumEffect + unityEffect + delegatesEffect + jitter, -1.4, 1.4);
}

function redistributeVotes(votes: number[], marginPoints: number): number[] {
  if (votes.length < 2 || marginPoints === 0) return [...votes];
  const result = [...votes];
  const pool = (votes[0] ?? 0) + (votes[1] ?? 0);
  if (pool <= 0) return result;
  const dShare = clamp((votes[0] ?? 0) / pool + marginPoints / 200, 0, 1);
  const dVotes = Math.round(pool * dShare);
  result[0] = dVotes;
  result[1] = pool - dVotes;
  return result;
}

function ratingFor(margin: number): Contest['rating'] {
  const abs = Math.abs(margin);
  return abs < 2 ? 'Toss-up' : abs < 5 ? 'Lean' : abs < 10 ? 'Likely' : 'Safe';
}

function shiftedContest(contest: Contest, handoff: CycleHandoff): Contest {
  const margin = contestSwing(contest, handoff);
  const publicMargin = margin * .65;
  const units = contest.units.map(unit => ({
    ...unit,
    prior: adjustPair(unit.prior, publicMargin),
    batches: unit.batches.map(batch => ({ ...batch, votes: redistributeVotes(batch.votes, margin) })),
  }));
  const finalVotes = Array(contest.cands.length).fill(0) as number[];
  for (const unit of units) for (const batch of unit.batches) batch.votes.forEach((votes, index) => { finalVotes[index] += votes; });
  const priorState = adjustPair(contest.priorState, publicMargin);
  const polls = contest.polls.map(poll => ({ ...poll, shares: adjustPair(poll.shares, publicMargin) }));
  const pollAvg = contest.pollAvg ? adjustPair(contest.pollAvg, publicMargin) : null;
  const preExpect = adjustPair(contest.preExpect, publicMargin);
  const publicStateMargin = (priorState[0] - priorState[1]) * 100;
  const forecast = contest.forecast ? { ...contest.forecast, margin: contest.forecast.margin + publicMargin } : undefined;
  return {
    ...contest,
    units,
    finalVotes,
    winner: finalVotes.indexOf(Math.max(...finalVotes)),
    priorState,
    polls,
    pollAvg,
    preExpect,
    rating: ratingFor(publicStateMargin),
    ratingParty: preExpect[0] >= preExpect[1] ? 'D' : 'R',
    ...(forecast ? { forecast } : {}),
  };
}

export function applyCycleHandoff(general: Scenario, handoff: CycleHandoff): Scenario {
  const result = structuredClone(general);
  const steps = applyCycleHandoffInPlaceSteps(result, handoff);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Apply the handoff to a fresh scenario in place, yielding between contests so a caller can slice the work.
 *  Returns the same scenario object `result`. */
export function* applyCycleHandoffInPlaceSteps(result: Scenario, handoff: CycleHandoff): Generator<void, Scenario, void> {
  const nominees = { D: clampProfile(handoff.nominees.D), R: clampProfile(handoff.nominees.R) };
  const contests: Contest[] = [];
  for (const contest of result.contests) {
    const downBallotNames = handoff.downBallot?.[contest.id];
    if (downBallotNames && contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') {
      contests.push({ ...contest, cands: contest.cands.map(candidate => {
        const name = candidate.party === 'D' || candidate.party === 'R' ? downBallotNames[candidate.party] : undefined;
        return name ? { ...candidate, name, last: name.trim().split(/\s+/).at(-1) ?? name } : candidate;
      }) });
      yield;
      continue;
    }
    if (contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') { contests.push(contest); yield; continue; }
    const cands: Candidate[] = contest.cands.map(candidate => {
      if (candidate.party !== 'D' && candidate.party !== 'R') return candidate;
      const nominee = nominees[candidate.party];
      const vp = handoff.vps[candidate.party];
      return {
        ...candidate,
        name: nominee.name,
        last: nominee.name.trim().split(/\s+/).at(-1) ?? nominee.name,
        ...(nominee.color ? { color: nominee.color } : {}),
        ...(nominee.portraitId ? { portraitId: nominee.portraitId } : {}),
        primaryProfile: { homeState: nominee.homeState, coalition: nominee.coalition, regionStrength: { ...nominee.regionStrength }, urbanLean: nominee.urbanLean },
        vpName: vp.name,
      } as Candidate;
    });
    contests.push(shiftedContest({ ...contest, cands }, { ...handoff, nominees }));
    yield;
  }
  result.contests = contests;
  result.presidentialCandidates = { D: nominees.D.name, R: nominees.R.name };
  result.cycle = { seed: handoff.seed, nominees: { D: nominees.D, R: nominees.R }, vps: structuredClone(handoff.vps) };
  return result;
}
