import counties from './counties.json';
import { POLLSTERS, REGIONS, STATES, STATE_BY_ABBR } from './data';
import { clamp, hashSeed, makeRng, phi } from './rng';
import type { Contest, ModelOut, PrimaryOptions, Scenario, Unit } from './types';

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const normalize = (values: number[]) => {
  const positive = values.map(value => Math.max(0, Number.isFinite(value) ? value : 0));
  const total = sum(positive);
  return total > 0 ? positive.map(value => value / total) : values.map(() => 1 / Math.max(1, values.length));
};
const softmax = (values: number[]) => {
  const maximum = Math.max(...values);
  return normalize(values.map(value => Math.exp(Math.max(-40, value - maximum))));
};

function apportion(total: number, weights: number[]): number[] {
  if (total <= 0 || !weights.length) return weights.map(() => 0);
  const shares = normalize(weights), raw = shares.map(share => share * total), result = raw.map(Math.floor);
  const order = raw.map((value, index) => ({ index, remainder: value - result[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0, left = total - sum(result); i < left; i++) result[order[i % order.length].index]++;
  return result;
}

type County = [string, string, number, number, number, string?, ([number | null, number | null, number | null, number | null] | null)?];
const COUNTY_DATA = counties as unknown as Record<string, County[]>;
const stream = (root: string, label: string) => makeRng(hashSeed(`${root}:${label}`));
const finite = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? value : 0;

interface PriorCandidate {
  base: number;
  urban: number;
  ideology: number;
  regions: Record<string, number>;
  early: number;
  electionDay: number;
  late: number;
}

interface TruthCandidate {
  base: number;
  momentum: number;
  regions: Record<string, number>;
  early: number;
  electionDay: number;
  late: number;
  homeState: string;
  dropsOutAt: number;
}

function expectedTypeShares(state: typeof STATES[number], urban: number, r: ReturnType<typeof makeRng>): [number, number, number] {
  const early = clamp(state.count.earlyShare * .78 + r.normal(0, .035) + (urban - .5) * .045, .08, .72);
  const late = clamp(state.count.lateShare * .7 + r.normal(0, .025) + (urban - .5) * .02, .035, .28);
  const scale = early + late > .9 ? .9 / (early + late) : 1;
  const expectedEarly = early * scale;
  const expectedLate = late * scale;
  return [expectedEarly, 1 - expectedEarly - expectedLate, expectedLate];
}

function allocateDelegates(votes: number[], contest: Contest): number[] {
  const rule = contest.primary!;
  const result = votes.map(() => 0);
  const total = sum(votes);
  if (!total || !votes.length) return result;
  if (rule.allocation === 'winner-take-all') {
    result[votes.indexOf(Math.max(...votes))] = rule.delegates;
    return result;
  }
  let eligible = votes.map(value => value / total + 1e-12 >= rule.threshold ? value : 0);
  if (!sum(eligible)) eligible = votes;
  return apportion(rule.delegates, eligible);
}

/** Build a primary's public priors from stream A, then draw campaign truth and reporting from stream B. */
export function generatePrimaryV4(base: Scenario, config: PrimaryOptions, labTruthSalt?: string): Scenario {
  const priorRoot = `${base.seed}:prior:4`;
  const truthRoot = `${base.seed}:truth:4${labTruthSalt === undefined ? '' : `:${labTruthSalt}`}`;
  const priorCandidates: PriorCandidate[] = base.contests[0].cands.map((_, index) => {
    const r = stream(priorRoot, `primary:candidate:${index}`);
    return {
      base: r.normal(0, .34), urban: r.normal(0, .42), ideology: r.range(-.85, .85),
      regions: Object.fromEntries(REGIONS.map(region => [region, r.normal(0, .24)])),
      early: r.normal(0, .12), electionDay: r.normal(0, .1), late: r.normal(0, .14),
    };
  });

  const campaign = stream(truthRoot, 'primary:campaign');
  const dates = [...new Set(base.contests.map(contest => contest.primary!.date))].sort();
  const strongestAtStart = priorCandidates.map((candidate, index) => ({ index, strength: candidate.base }))
    .sort((a, b) => b.strength - a.strength || a.index - b.index)[0]?.index ?? 0;
  const truthCandidates: TruthCandidate[] = priorCandidates.map((prior, index) => {
    const dropsOutAt = index !== strongestAtStart && campaign.chance(.22) ? campaign.int(5, Math.max(5, dates.length - 2)) : Infinity;
    return {
      base: campaign.normal(0, .24), momentum: campaign.normal(0, .32),
      regions: Object.fromEntries(REGIONS.map(region => [region, campaign.normal(0, .28)])),
      early: prior.early + campaign.normal(0, .1), electionDay: prior.electionDay + campaign.normal(0, .1),
      late: prior.late + campaign.normal(0, .12),
      homeState: campaign.pick(STATES.filter(state => state.abbr !== 'DC')).abbr,
      dropsOutAt,
    };
  });

  const nationalPollError = priorCandidates.map((_, index) => stream(priorRoot, `primary:poll-national:${index}`).normal(0, .035));
  const contests: Contest[] = base.contests.map(legacy => {
    const state = STATE_BY_ABBR[legacy.state];
    const rules = legacy.primary!;
    const wave = dates.indexOf(rules.date);
    const progress = wave / Math.max(1, dates.length - 1);
    const rows = COUNTY_DATA[state.abbr] ?? [[state.name, 'County', state.turnout * 1000, 0, 0] as County];
    const priorStateVotes = Array(base.contests[0].cands.length).fill(0);
    const statePartyShare = clamp(.5 + (config.party === 'D' ? 1 : -1) * state.lean / 200, .1, .9);
    const turnoutR = stream(priorRoot, `primary:turnout:${state.abbr}`);
    const expectedTurnout = Math.round(state.turnout * 1000 * statePartyShare * turnoutR.range(.34, .5));
    const countyWeights = rows.map((row, countyIndex) => {
      const history = row[6], lastMargin = history?.[2] ?? state.lean;
      const partyShare = clamp(.5 + (config.party === 'D' ? 1 : -1) * lastMargin / 200, .05, .95);
      const urban = clamp(Math.log(Math.max(2500, row[2]) / 2500) / Math.log(2000000 / 2500), 0, 1);
      const pastVotes = history?.[3] ?? row[2] * .45;
      return Math.max(1, pastVotes * partyShare * (.78 + .35 * urban) *
        Math.exp(stream(priorRoot, `primary:electorate:${state.abbr}:${countyIndex}`).normal(0, .09)));
    });
    const expectedCountyVotes = apportion(expectedTurnout, countyWeights);
    const units: Unit[] = rows.map((row, countyIndex) => {
      const priorR = stream(priorRoot, `primary:unit:${state.abbr}:${countyIndex}`);
      const history = row[6], lastMargin = history?.[2] ?? state.lean;
      const partyShare = clamp(.5 + (config.party === 'D' ? 1 : -1) * lastMargin / 200, .05, .95);
      const urban = clamp(Math.log(Math.max(2500, row[2]) / 2500) / Math.log(2000000 / 2500), 0, 1);
      const localIdeology = clamp((.5 - partyShare) * .9 + (.5 - urban) * .6, -.85, .85);
      const known = priorCandidates.map(candidate => candidate.base + candidate.regions[state.region] +
        candidate.urban * (urban - .5) - .9 * (localIdeology - candidate.ideology) ** 2);
      const expShare = expectedTypeShares(state, urban, priorR);
      const priorByType = [
        softmax(known.map((value, index) => value + priorCandidates[index].early)),
        softmax(known.map((value, index) => value + priorCandidates[index].electionDay)),
        softmax(known.map((value, index) => value + priorCandidates[index].late)),
      ];
      const prior = normalize(priorByType.map((_, candidateIndex) =>
        sum(priorByType.map((shares, type) => shares[candidateIndex] * expShare[type]))));
      const expected = Math.max(1, Math.round(expectedCountyVotes[countyIndex] * priorR.range(.94, 1.07)));
      prior.forEach((share, index) => { priorStateVotes[index] += share * expected; });

      const planR = stream(priorRoot, `primary:report-plan:${state.abbr}:${countyIndex}`);
      const plannedBatchCount = planR.int(3, 6);
      const extras = apportion(plannedBatchCount - 3, expShare);
      const plannedTypes = [0, 1, 2].flatMap(type => Array(extras[type] + 1).fill(type as 0 | 1 | 2));
      const scheduleR = stream(truthRoot, `primary:report-schedule:${state.abbr}:${countyIndex}`);
      const first = Math.max(8 * 60, state.count.first * scheduleR.range(.7, 1.25) * (.75 + urban * .5));
      const bulk = Math.max(first + 20, 36 * 60, state.count.bulk * scheduleR.range(.65, 1.15) * (.7 + urban * .45));
      const tail = Math.max(bulk + 75, state.count.tail * scheduleR.range(.65, 1.15));
      const mailFirst = scheduleR.chance(state.count.mailFirstProb);
      const delayedLate = scheduleR.chance(.07) ? scheduleR.range(240, 1500) : 0;
      const planned = plannedTypes.map(type => {
        let delay = type === 0
          ? mailFirst ? scheduleR.range(Math.max(4, first * .45), first * 1.25) : scheduleR.range(bulk * .55, bulk * 1.08)
          : type === 1 ? scheduleR.range(Math.max(4, first), Math.max(first + 1, bulk))
            : scheduleR.range(bulk + 30, tail) + delayedLate;
        delay = clamp(delay, 4, 72 * 60 - 30);
        return { type, delay, fraction: expShare[type] / (extras[type] + 1) };
      }).sort((a, b) => a.delay - b.delay || a.type - b.type);
      const truthR = stream(truthRoot, `primary:ballots:${state.abbr}:${countyIndex}`);
      const truthTurnout = Math.max(1, Math.round(expected * truthR.range(.88, 1.12)));
      const amounts = apportion(truthTurnout, planned.map(part => part.fraction));
      const stateTruthR = stream(truthRoot, `primary:state:${state.abbr}`);
      const stateShock = priorCandidates.map(() => stateTruthR.normal(0, .12));
      const upsetIndex = stateTruthR.chance(.055) && priorCandidates.length > 1 ? stateTruthR.int(0, priorCandidates.length - 1) : -1;
      const upsetSize = upsetIndex >= 0 ? stateTruthR.range(.35, .85) : 0;
      const localShock = priorCandidates.map(() => truthR.normal(0, .13));
      const profiles = base.contests[0].cands.map((candidate, index) => truthCandidates[index]);
      const baseTruth = known.map((value, index) => {
        const candidate = profiles[index];
        const home = candidate.homeState === state.abbr ? .58 :
          STATE_BY_ABBR[candidate.homeState]?.region === state.region ? .14 : 0;
        const withdrew = wave >= candidate.dropsOutAt;
        return value + candidate.base + candidate.momentum * progress + candidate.regions[state.region] + home +
          stateShock[index] + (index === upsetIndex ? upsetSize : 0) + localShock[index] + (withdrew ? -40 : 0);
      });
      const lateSurprise = truthR.chance(.14) ? truthR.int(0, profiles.length - 1) : -1;
      const lateSurpriseSize = lateSurprise >= 0 ? truthR.range(.2, .65) * (truthR.chance(.5) ? 1 : -1) : 0;
      const batches = planned.map((part, index) => {
        const typeShift = (candidateIndex: number) => {
          const profile = profiles[candidateIndex];
          const typeEffect = part.type === 0 ? profile.early : part.type === 1 ? profile.electionDay : profile.late;
          return typeEffect + (part.type === 2 && candidateIndex === lateSurprise ? lateSurpriseSize : 0);
        };
        const votes = apportion(amounts[index], softmax(baseTruth.map((value, candidateIndex) =>
          value + typeShift(candidateIndex) + truthR.normal(0, .11))));
        return { t: legacy.closeT + Math.round(part.delay), type: part.type as 0 | 1 | 2, votes };
      });
      return {
        name: row[0], ...(row[5] ? { fips: row[5] } : {}), expected, plannedBatchCount,
        expShare, prior, urban, batches,
        primary: { version: 4 as const, electorate: { urban, partyShare }, priorByType },
        rep: Array(priorCandidates.length).fill(0), repT: Array.from({ length: 3 }, () => Array(priorCandidates.length).fill(0)),
        done: 0, total: 0,
      };
    });

    const priorState = normalize(priorStateVotes);
    const statePollR = stream(priorRoot, `primary:polls:${state.abbr}`);
    const polls = Array.from({ length: statePollR.int(2, 6) }, (_, index) => ({
      pollster: POLLSTERS[index], daysOut: statePollR.int(1, 21), n: statePollR.int(450, 1800), pop: 'LV' as const,
      shares: softmax(priorState.map((share, candidate) => Math.log(Math.max(.0001, share)) + nationalPollError[candidate] + statePollR.normal(0, .055))),
      undecided: statePollR.range(.04, .19),
    }));
    const pollWeights = polls.map(poll => Math.sqrt(poll.n) / (1 + poll.daysOut * .06));
    const pollAvg = normalize(priorState.map((_, candidate) =>
      sum(polls.map((poll, index) => poll.shares[candidate] * pollWeights[index])) / sum(pollWeights)));
    const preExpect = normalize(priorState.map((share, index) => share * .35 + pollAvg[index] * .65));
    const ranked = [...preExpect].sort((a, b) => b - a);
    const lead = (ranked[0] - ranked[1]) * 100;
    const finalVotes = Array(priorCandidates.length).fill(0);
    for (const unit of units) for (const batch of unit.batches) batch.votes.forEach((votes, index) => { finalVotes[index] += votes; });
    return {
      ...legacy, primary: { ...rules, version: 4 }, units, finalVotes,
      winner: finalVotes.indexOf(Math.max(...finalVotes)), priorState, polls, pollAvg, preExpect,
      // The desk prior's statewide swing uncertainty is calibrated to primary-era variation.
      preSd: .055, exit: null,
      rating: lead < 3 ? 'Toss-up' : lead < 7 ? 'Lean' : lead < 15 ? 'Likely' : 'Safe',
      ratingParty: config.party,
    } satisfies Contest;
  });

  const maxClose = Math.max(...contests.map(contest => contest.closeT));
  return {
    ...base, generationVersion: 4, primary: { ...base.primary!, config }, contests,
    env: { ...base.env, headline: 'Regional coalitions, shifting candidate momentum, and uneven county reporting shape this simulated nomination race.' },
    // Keep the displayed season horizon fixed. Truth-stream report timing must not change prior-visible setup data.
    endT: maxClose + 72 * 60,
  };
}

/** Multi-candidate projection from prior inputs and the counted county/type prefix only. */
export function primaryModelV4(contest: Contest): ModelOut {
  const candidateCount = contest.cands.length;
  const candidates = Math.max(1, candidateCount);
  const expectedTotal = contest.units.reduce((total, unit) => total + Math.max(0, finite(unit.expected)), 0);
  const allComplete = contest.units.length > 0 && contest.units.every(unit =>
    typeof unit.plannedBatchCount === 'number'
      ? unit.done >= unit.plannedBatchCount
      : contest.unitsDone >= contest.units.length);
  const counted = contest.votes.reduce((total, value) => total + Math.max(0, finite(value)), 0);
  const shareCounted = allComplete ? 1 : clamp(counted / Math.max(1, expectedTotal), 0, 1);
  const residualByType = Array.from({ length: 3 }, () => Array(candidateCount).fill(0));
  const residualVotesByType = [0, 0, 0];
  const residualSquaresByType = [0, 0, 0];
  const remainingByUnitType = contest.units.map(() => [0, 0, 0]);
  const globalShift = Array.from({ length: 3 }, () => Array(candidateCount).fill(0));
  let remaining = 0;
  let earlyVotes = 0;
  let electionDayVotes = 0;
  let expectedEarly = 0;
  let expectedElectionDay = 0;

  for (let unitIndex = 0; unitIndex < contest.units.length; unitIndex++) {
    const unit = contest.units[unitIndex];
    const complete = allComplete || (typeof unit.plannedBatchCount === 'number' && unit.done >= unit.plannedBatchCount);
    const expected = Math.max(0, finite(unit.expected));
    const expShare = normalize(unit.expShare.map(value => Math.max(0, finite(value))));
    for (let type = 0; type < 3; type++) {
      const prior = normalize((unit.primary?.priorByType[type] ?? unit.prior).map(finite));
      const reportedByCandidate = unit.repT[type] ?? Array(candidateCount).fill(0);
      const reported = reportedByCandidate.reduce((total, value) => total + Math.max(0, finite(value)), 0);
      if (type === 0) { earlyVotes += reported; expectedEarly += expected * expShare[type]; }
      if (type === 1) { electionDayVotes += reported; expectedElectionDay += expected * expShare[type]; }
      const rem = complete ? 0 : Math.max(0, expected * expShare[type] - reported);
      remainingByUnitType[unitIndex][type] = rem;
      remaining += rem;
      if (reported > 0) {
        for (let candidate = 0; candidate < candidateCount; candidate++) {
          residualByType[type][candidate] += finite(reportedByCandidate[candidate]) - prior[candidate] * reported;
        }
        residualVotesByType[type] += reported;
        residualSquaresByType[type] += reported * reported;
      }
    }
  }

  for (let type = 0; type < 3; type++) {
    const totalReported = residualVotesByType[type];
    if (!totalReported) continue;
    const effectiveUnits = totalReported ** 2 / Math.max(1, residualSquaresByType[type]);
    const weight = totalReported / (totalReported + 3500) * effectiveUnits / (effectiveUnits + 1.5);
    for (let candidate = 0; candidate < candidateCount; candidate++) {
      globalShift[type][candidate] = residualByType[type][candidate] / totalReported * weight;
    }
  }

  const projectedVotes = contest.votes.map(value => Math.max(0, finite(value)));
  for (let unitIndex = 0; unitIndex < contest.units.length; unitIndex++) {
    const unit = contest.units[unitIndex];
    for (let type = 0; type < 3; type++) {
      const rem = remainingByUnitType[unitIndex][type];
      if (!rem) continue;
      const prior = normalize((unit.primary?.priorByType[type] ?? unit.prior).map(finite));
      const reportedByCandidate = unit.repT[type] ?? Array(candidateCount).fill(0);
      const reported = reportedByCandidate.reduce((total, value) => total + Math.max(0, finite(value)), 0);
      const localWeight = reported / (reported + 2000) * .5;
      const shares = normalize(prior.map((share, candidate) => {
        const localResidual = reported ? finite(reportedByCandidate[candidate]) / reported - share : 0;
        return share + globalShift[type][candidate] + localResidual * localWeight;
      }));
      shares.forEach((share, candidate) => { projectedVotes[candidate] += rem * share; });
    }
  }

  const order = projectedVotes.map((_, index) => index).sort((a, b) =>
    projectedVotes[b] - projectedVotes[a] || a - b);
  const leader = order[0] ?? 0;
  const runner = order[1] ?? leader;
  const projectedTotal = Math.max(1, sum(projectedVotes));
  const remainingShare = clamp(remaining / projectedTotal, 0, 1);
  const basePriorSd = clamp(finite(contest.preSd) || .11, .055, .25) * Math.SQRT2;
  const earlyShareCounted = counted > 0 ? earlyVotes / counted : 0;
  const expectedEarlyShare = expectedTotal > 0 ? clamp(expectedEarly / expectedTotal, 0, 1) : 0;
  const readingBWeight = expectedEarlyShare < 1
    ? clamp((earlyShareCounted - expectedEarlyShare) / (1 - expectedEarlyShare), 0, 1)
    : 0;
  const electionDayCoverage = clamp(electionDayVotes / Math.max(1, expectedElectionDay), 0, 1);
  const electionDayNeed = expectedElectionDay > 0 ? .25 : 0;
  // Early-only returns widen the outstanding-vote prior; they do not impose a hard confidence ceiling.
  const earlyVoteRisk = readingBWeight * (electionDayNeed > 0
    ? clamp(1 - electionDayCoverage / electionDayNeed, 0, 1)
    : 0);
  const projectedLeadShare = Math.abs(projectedVotes[leader] - projectedVotes[runner]) / projectedTotal;
  const closeLeadRisk = clamp((.1 - projectedLeadShare) / .1, 0, 1);
  const priorSd = basePriorSd * Math.sqrt(1 + 1.5 * earlyVoteRisk + 10 * closeLeadRisk);
  const pairSd = (candidate: number) => {
    if (allComplete) return 1;
    const multinomialVariance = contest.units.reduce((total, unit, unitIndex) => {
      let unitVariance = 0;
      for (let type = 0; type < 3; type++) {
        const rem = remainingByUnitType[unitIndex][type];
        if (!rem) continue;
        const prior = normalize((unit.primary?.priorByType[type] ?? unit.prior).map(finite));
        const shareA = clamp(prior[leader] + globalShift[type][leader], 0, 1);
        const shareB = clamp(prior[candidate] + globalShift[type][candidate], 0, 1);
        unitVariance += rem * Math.max(0, shareA + shareB - (shareA - shareB) ** 2);
      }
      return total + unitVariance;
    }, 0);
    const sharedSd = remaining * priorSd;
    return Math.max(1, 1.2 * Math.sqrt(multinomialVariance + sharedSd ** 2));
  };
  const confidenceSd = pairSd(runner);
  const tied = projectedVotes.filter(value => value === projectedVotes[leader]).length;
  const pLeader = allComplete ? 1 / tied : clamp(1 - sum(order.slice(1).map(candidate =>
    1 - phi((projectedVotes[leader] - projectedVotes[candidate]) / pairSd(candidate)))), 1 / candidates, 1);
  const rawCallScore = clamp(2 * pLeader - 1, 0, 1);
  const evidence = Math.min(1, shareCounted / .1);
  let callConfidence = allComplete ? rawCallScore : Math.max(.3, .3 + (rawCallScore - .3) * evidence);
  // Truth turnout may exceed the desk's expected total. Keep a safety margin
  // so a race below 10% of its eventual count cannot cross the call threshold.
  const lowCountRampEnd = .12;
  const lowCountCap = shareCounted < lowCountRampEnd
    ? .3 + (.89 - .3) * shareCounted / lowCountRampEnd
    : 1;
  const countedLeader = contest.votes.map((_, index) => index).sort((a, b) =>
    finite(contest.votes[b]) - finite(contest.votes[a]) || a - b)[0] ?? leader;
  const disagreementCap = countedLeader === leader ? 1 : electionDayCoverage < .25 ? .6 : electionDayCoverage < .6 ? .85 : 1;
  if (!allComplete) callConfidence = Math.min(callConfidence, lowCountCap, disagreementCap);

  const delegates = allocateDelegates(projectedVotes, contest);
  const shareSd = allComplete ? 0 : Math.max(.003, remainingShare * priorSd / 1.3);
  const delegateViability = contest.primary?.allocation === 'winner-take-all'
    ? projectedVotes.map(() => 1)
    : projectedVotes.map(value => allComplete
      ? Number(value / projectedTotal + 1e-12 >= (contest.primary?.threshold ?? 0))
      : phi((value / projectedTotal - (contest.primary?.threshold ?? 0)) / shareSd));

  return {
    a: leader, b: runner, projMargin: projectedVotes[leader] - projectedVotes[runner],
    projTotal: projectedTotal, sd: confidenceSd, winner: leader, p: callConfidence,
    remaining, needs: remaining > 0 ? clamp(.5 + (contest.votes[leader] - contest.votes[runner]) / (2 * remaining), 0, 1) : null,
    projectedVotes, callConfidence, pLeader,
    reasons: {
      shareCounted, surprise: 0, readingBWeight, forecastMargin: 0, remainingVotes: remaining,
      volatility: 1, electionDayShareCounted: electionDayCoverage, electionDayNeed,
      disagreementCap, earlyVoteRisk, closeLeadRisk,
      primary: { delegateViability, projectedDelegates: delegates },
    },
  };
}
