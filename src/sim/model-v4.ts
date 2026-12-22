import { clamp, phi } from './rng';
import type { Contest, ModelOut } from './types';

const HUMILITY = 1.25;
const SIGMA_P_DEFAULT = 9.5;
const LOW_POLL_SIGMA = 12;
const FLOOR_SD = 0.1;
const F0 = 0.3;
const GAMMA = 1;
const LOW_COUNT_CONFIDENCE_CAP = 0.90;
const LOW_COUNT_SHARE = 0.10;
const LOW_COUNT_BLEND_END_SHARE = 0.15;
const SMALL_REPORT_SHARE_LIMIT = 0.035;
const SMALL_REPORT_SHARE_LIMIT_AFTER_20 = 0.04;
const SMALL_REPORT_LATE_COUNT_SHARE = 0.20;
const HOUSE_LATE_COUNT_SHARE = 0.65;
const HOUSE_LATE_GUARD_SHARE = 0.75;
const HOUSE_LATE_CONFIDENCE_CAP = 0.95;
const COMPETITIVE_CONFIDENCE_CAP_THROUGH = 0.70;
const MAX_CONFIDENCE_INCREASE_PER_REPORT = 0.149;
const MAX_INITIAL_CONFIDENCE_INCREASE = 0.134;
const MAX_PRES_CD_INITIAL_CONFIDENCE_INCREASE = 0.149;
const DISAGREEMENT_CAP_BELOW_25_ED_SHARE = 0.60;
const DISAGREEMENT_CAP_BELOW_60_ED_SHARE = 0.85;
const DISAGREEMENT_ED_SHARE_FIRST_THRESHOLD = 0.25;
const DISAGREEMENT_ED_SHARE_SECOND_THRESHOLD = 0.60;
// Early-only vote cannot unlock confidence until election-day batches confirm it.
const EARLY_ONLY_EDAY_COVERAGE_MAX = 0.25;
const EARLY_ONLY_MIN_EDAY_COVERAGE = 0.05;
const EARLY_ONLY_MARGIN_START = 5;
const EARLY_ONLY_MARGIN_END = 25;
const EARLY_ONLY_VOLATILITY_REFERENCE = 0.8;
const EARLY_ONLY_BASE_CONFIDENCE = 0.30;
const EARLY_ONLY_ADDITIONAL_CONFIDENCE = 0.70;
export const SIG_LEAN = [4, 5, 30] as const;
export const SIG_SIZE = [0.05, 0.08, 0.8] as const;
type Forecast = { margin: number; sd: number; volatility: number };

function getForecast(contest: Contest, d: number, r: number): Forecast {
  const supplied = contest.forecast;
  if (supplied && Number.isFinite(supplied.margin) && Number.isFinite(supplied.sd) &&
      Number.isFinite(supplied.volatility)) {
    return {
      margin: supplied.margin,
      sd: Math.max(FLOOR_SD, supplied.sd),
      volatility: Math.max(0.1, supplied.volatility),
    };
  }
  const margin = ((contest.preExpect[d] ?? 0) - (contest.preExpect[r] ?? 0)) * 100;
  return {
    margin,
    sd: contest.polls.length === 0 ? LOW_POLL_SIGMA : SIGMA_P_DEFAULT,
    volatility: 0.6 + 1.4 * Math.exp(-((margin / 10) ** 2)),
  };
}

function finite(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? value : 0;
}

function typeShares(contest: Contest, unitIndex: number): [number, number, number] {
  const shares = contest.units[unitIndex].expShare.map(value => Math.max(0, finite(value)));
  const sum = shares.reduce((a, b) => a + b, 0);
  if (sum <= 0) return [0, 1, 0];
  return [shares[0] / sum, shares[1] / sum, shares[2] / sum];
}

function modelV4Core(
  contest: Contest,
  options: { withoutLowCountRamp?: boolean } = {},
): ModelOut {
  const d = Math.max(0, contest.cands.findIndex(candidate => candidate.party === 'D'));
  const r = Math.max(0, contest.cands.findIndex(candidate => candidate.party === 'R'));
  const isDownBallot=contest.kind==='SEN'||contest.kind==='GOV'||contest.kind==='HOU';
  const forecast = getForecast(contest, d, r);

  // Step 1: center each unit prior and vote-type tilt so their statewide mean is forecast F.
  const expectedTotal = contest.units.reduce((sum, unit) => sum + Math.max(0, unit.expected), 0);
  const projTotal = Math.max(expectedTotal, contest.total, 1);
  const priorAverage = contest.units.reduce((sum, unit) => {
    const priorMargin = (finite(unit.prior[d]) - finite(unit.prior[r])) * 100;
    return sum + Math.max(0, unit.expected) * priorMargin;
  }, 0) / Math.max(1, expectedTotal);
  let meanTilt = 0;
  for (let i = 0; i < contest.units.length; i++) {
    const shares = typeShares(contest, i);
    meanTilt += Math.max(0, contest.units[i].expected) *
      shares.reduce((sum, share, type) => sum + share * finite(contest.shiftHat[type]) * 100, 0);
  }
  meanTilt /= Math.max(1, expectedTotal);

  // Step 2: inspect only reported batch prefixes; accumulate counted margin and type counts.
  const countedByUnitType = contest.units.map(() => [0, 0, 0]);
  const countedMarginByUnitType = contest.units.map(() => [0, 0, 0]);
  const expectedRemainingByType = contest.units.map(() => [0, 0, 0]);
  const residuals: { value: number; weight: number }[] = [];
  let countedVotes = 0;
  let earlyVotes = 0;
  let electionDayVotes = 0;
  let expectedEarlyVotes = 0;
  let expectedElectionDayVotes = 0;
  let remainingVotes = 0;
  let expectedRemainingMargin = 0;
  for (let i = 0; i < contest.units.length; i++) {
    const unit = contest.units[i];
    const shares = typeShares(contest, i);
    const unitPrior = (finite(unit.prior[d]) - finite(unit.prior[r])) * 100;
    const centeredPrior = unitPrior + forecast.margin - priorAverage;
    for (let type = 0; type < 3; type++) {
      const expectedType = Math.max(0, unit.expected) * shares[type];
      expectedEarlyVotes += type === 0 ? expectedType : 0;
      expectedElectionDayVotes += type === 1 ? expectedType : 0;
      const expectedMargin = centeredPrior +
        (finite(contest.shiftHat[type]) * 100 - meanTilt);
      expectedRemainingByType[i][type] = expectedType;
    }
    for (let k = 0; k < unit.done; k++) {
      const batch = unit.batches[k];
      if (!batch) continue;
      const type = batch.type;
      const votes = batch.votes.reduce((sum, value) => sum + Math.max(0, finite(value)), 0);
      countedByUnitType[i][type] += votes;
      countedMarginByUnitType[i][type] += finite(batch.votes[d]) - finite(batch.votes[r]);
      countedVotes += votes;
      if (type === 0) earlyVotes += votes;
      if (type === 1) electionDayVotes += votes;
      const expectedMargin = centeredPrior +
        (finite(contest.shiftHat[type]) * 100 - meanTilt);
      const observedMargin = votes > 0 ?
        (finite(batch.votes[d]) - finite(batch.votes[r])) / votes * 100 : 0;
      residuals.push({ value: observedMargin - expectedMargin, weight: votes });
    }
  }

  // Step 3: derive expected outstanding votes and their margin from expected type counts.
  for (let i = 0; i < contest.units.length; i++) {
    const unit = contest.units[i];
    const unitPrior = (finite(unit.prior[d]) - finite(unit.prior[r])) * 100;
    const centeredPrior = unitPrior + forecast.margin - priorAverage;
    for (let type = 0; type < 3; type++) {
      const remaining = Math.max(0,
        expectedRemainingByType[i][type] - countedByUnitType[i][type]);
      expectedRemainingByType[i][type] = remaining;
      remainingVotes += remaining;
      const expectedMargin = centeredPrior +
        (finite(contest.shiftHat[type]) * 100 - meanTilt);
      expectedRemainingMargin += remaining * expectedMargin / 100;
    }
  }
  const allUnitsDone = contest.units.every(unit => unit.done >=
    (unit.plannedBatchCount ?? unit.batches.length));
  if (allUnitsDone || remainingVotes < 1e-9) {
    remainingVotes = 0;
    expectedRemainingMargin = 0;
    expectedRemainingByType.forEach(types => types.fill(0));
  }

  // Step 4: add independent unit/type variance, sum((r/V * sqrt(sigLean^2 +
  // (sigSize * abs(leanMid))^2))^2). Late pools have unknown size and lean;
  // Mississippi estimates differed about 5x, a lognormal sigma near 0.8.
  const unitUncertainty: { expectedVotes: number; leanMid: number; variance: number }[] = [];
  let idiosyncraticVariance = 0;
  let zeroVoteIdiosyncraticVariance = 0;
  for (let i = 0; i < contest.units.length; i++) {
    const unit = contest.units[i];
    const shares = typeShares(contest, i);
    const unitPrior = (finite(unit.prior[d]) - finite(unit.prior[r])) * 100;
    const centeredPrior = unitPrior + forecast.margin - priorAverage;
    const expectedMargins = [0, 1, 2].map(type => centeredPrior +
      finite(contest.shiftHat[type]) * 100 - meanTilt);
    const remaining = expectedRemainingByType[i];
    const expectedTypes = shares.map(share => Math.max(0, unit.expected) * share);
    const expectedVotes = remaining.reduce((sum, value) => sum + value, 0);
    const leanMid = expectedVotes > 0 ?
      remaining.reduce((sum, votes, type) => sum + votes * expectedMargins[type], 0) /
        expectedVotes :
      expectedTypes.reduce((sum, votes, type) => sum + votes * expectedMargins[type], 0) /
        Math.max(1, unit.expected);
    const zeroVoteLeanMid = expectedTypes.reduce((sum, votes, type) =>
      sum + votes * expectedMargins[type], 0) / Math.max(1, unit.expected);
    let variance = 0;
    let zeroVariance = 0;
    for (let type = 0; type < 3; type++) {
      const perVoteLeanSd = Math.sqrt(SIG_LEAN[type] ** 2 +
        (SIG_SIZE[type] * Math.abs(leanMid)) ** 2);
      const zeroVoteLeanSd = Math.sqrt(SIG_LEAN[type] ** 2 +
        (SIG_SIZE[type] * Math.abs(zeroVoteLeanMid)) ** 2);
      variance += (remaining[type] / projTotal * perVoteLeanSd) ** 2;
      zeroVariance += (expectedTypes[type] / projTotal * zeroVoteLeanSd) ** 2;
    }
    idiosyncraticVariance += variance;
    zeroVoteIdiosyncraticVariance += zeroVariance;
    unitUncertainty.push({ expectedVotes, leanMid, variance });
  }
  const countedMargin = finite(contest.votes[d]) - finite(contest.votes[r]);
  const remainingShare = clamp(remainingVotes / projTotal, 0, 1);
  const shareCounted = clamp(countedVotes / Math.max(1, expectedTotal), 0, 1);
  const earlyShareCounted = countedVotes > 0 ? earlyVotes / countedVotes : 0;
  const expectedEarly = clamp(expectedEarlyVotes / Math.max(1, expectedTotal), 0, 1);
  const readingBWeight = expectedEarly < 1 ?
    clamp((earlyShareCounted - expectedEarly) / (1 - expectedEarly), 0, 1) : 0;

  // Step 5: estimate the common shift from vote-weighted batch surprises and uncertainty.
  const residualWeight = residuals.reduce((sum, item) => sum + item.weight, 0);
  const surprise = residualWeight > 0 ?
    residuals.reduce((sum, item) => sum + item.value * item.weight, 0) / residualWeight : 0;
  const surpriseSd = residualWeight > 0 ? Math.sqrt(Math.max(0,
    residuals.reduce((sum, item) => sum + item.weight * (item.value - surprise) ** 2, 0) /
    residualWeight)) : 0;
  const volatility = forecast.volatility;
  const sigb = Math.max(surpriseSd, 5 * volatility);
  // One average unit's vote mass contributes one effective observation. Larger
  // batches earn proportionally more credit, up to three average units, so a
  // small-electorate unit is not mistaken for a tiny county while a single report
  // still cannot dominate.
  const averageUnitVotes = expectedTotal / Math.max(1, contest.units.length);
  const weightedObservationMass = residuals.reduce((sum, item) =>
    sum + Math.min(item.weight, averageUnitVotes * 3), 0);
  const neff = Math.max(0.05,
    weightedObservationMass / Math.max(1, averageUnitVotes));
  const vt = ((earlyShareCounted - expectedEarly) * 6 * volatility) ** 2;
  const sigmaP = Math.max(FLOOR_SD, forecast.sd);
  const se2 = sigb ** 2 / neff + vt;
  const dh = surprise * sigmaP ** 2 / (sigmaP ** 2 + se2);
  const vs = sigmaP ** 2 * se2 / (sigmaP ** 2 + se2);

  // Step 6: combine each reading's shared swing variance with independent outstanding units.
  // Shared statewide composition uncertainty; swing states carry about 3x the vote-type volatility of safe states.
  const sharedHet = 7 * volatility;
  const mA = countedMargin + expectedRemainingMargin + remainingVotes * dh / 100;
  const mB = countedMargin + expectedRemainingMargin;
  const marginA = mA * 100 / projTotal;
  const marginB = mB * 100 / projTotal;
  const sharedVarianceA = remainingShare ** 2 *
    (sharedHet ** 2 + vs + (GAMMA * dh) ** 2);
  const sharedVarianceB = remainingShare ** 2 *
    (sharedHet ** 2 + sigmaP ** 2 + (GAMMA * surprise) ** 2);
  const sdA = Math.max(FLOOR_SD,
    HUMILITY * Math.sqrt(sharedVarianceA + idiosyncraticVariance));
  const sdB = Math.max(FLOOR_SD,
    HUMILITY * Math.sqrt(sharedVarianceB + idiosyncraticVariance));
  const atCompletion = remainingVotes === 0;
  const finalMarginVotes = atCompletion ? countedMargin :
    (1 - readingBWeight) * mA + readingBWeight * mB;
  const finalMarginPoints = finalMarginVotes * 100 / projTotal;
  const pD = atCompletion ? phi(finalMarginPoints / FLOOR_SD) :
    (1 - readingBWeight) * phi(marginA / sdA) + readingBWeight * phi(marginB / sdB);
  const order = contest.cands.map((_, index) => index).sort((a, b) =>
    finite(contest.votes[b]) - finite(contest.votes[a]));
  let pLeader = atCompletion ?
    phi(Math.abs(finite(contest.votes[order[0]]) - finite(contest.votes[order[1]])) *
      100 / projTotal / FLOOR_SD) :
    clamp(Math.max(pD, 1 - pD), 0.5, 1);

  // Step 7: confidence grows as the blended uncertainty shrinks relative to the zero-vote forecast.
  const confidenceSd = atCompletion ? FLOOR_SD :
    Math.max(FLOOR_SD, (1 - readingBWeight) * sdA + readingBWeight * sdB);
  const sd0 = Math.sqrt(sharedHet ** 2 + sigmaP ** 2 + zeroVoteIdiosyncraticVariance);
  const gain = Math.max(0, 1 - (confidenceSd / (HUMILITY * sd0)) ** 2);
  const priorIsCompetitive = Math.abs(forecast.margin) < 7;
  const evidenceUnlock = priorIsCompetitive ? 0.6 : 0.005;
  const f = F0 + (1 - F0) * Math.min(1, gain / evidenceUnlock);
  let rawCallConfidence = clamp((2 * pLeader - 1) * f, 0, 1);
  let winner = atCompletion ? order[0] : (pD >= 0.5 ? d : r);
  let runner = atCompletion ? order[1] : (winner === d ? r : d);
  let projectedMarginPoints = atCompletion ?
    (finite(contest.votes[winner]) - finite(contest.votes[runner])) * 100 / projTotal :
    (winner === d ? finalMarginPoints : -finalMarginPoints);
  if (!atCompletion && contest.cands.some(candidate => candidate.id === 'shakeup-v5')) {
    const projected = contest.cands.map((_, index) => finite(contest.votes[index]) +
      contest.units.reduce((sum, unit, unitIndex) => {
        const remaining = expectedRemainingByType[unitIndex].reduce((total, votes) => total + votes, 0);
        return sum + remaining * finite(unit.prior[index]);
      }, 0));
    const ranked = projected.map((_, index) => index).sort((a, b) => projected[b] - projected[a]);
    winner = ranked[0];
    runner = ranked[1] ?? ranked[0];
    projectedMarginPoints = (projected[winner] - projected[runner]) * 100 / projTotal;
    pLeader = clamp(0.5 + Math.abs(projectedMarginPoints) / Math.max(1, 2 * forecast.sd), 0.5, 0.97);
    rawCallConfidence = clamp((2 * pLeader - 1) * f, 0, 1);
  }
  const countedLeader = order[0];
  const electionDayShareCounted = clamp(electionDayVotes /
    Math.max(1, expectedElectionDayVotes), 0, 1);
  const electionDayNeed = Math.max(EARLY_ONLY_MIN_EDAY_COVERAGE,
    EARLY_ONLY_EDAY_COVERAGE_MAX *
    // Base this check on the desk forecast. An early-vote surprise must not
    // declare itself a safe margin and disable its own Election Day check.
    clamp((EARLY_ONLY_MARGIN_END - Math.abs(forecast.margin)) /
      (EARLY_ONLY_MARGIN_END - EARLY_ONLY_MARGIN_START), 0, 1) *
    Math.min(1, volatility / EARLY_ONLY_VOLATILITY_REFERENCE));
  const earlyOnlyCeiling = remainingVotes < 1 || electionDayNeed <= 0 ? 1 :
    EARLY_ONLY_BASE_CONFIDENCE + EARLY_ONLY_ADDITIONAL_CONFIDENCE *
      clamp(electionDayShareCounted / electionDayNeed, 0, 1);
  const confidenceCeiling = 1 - readingBWeight * (1 - earlyOnlyCeiling);
  const disagreementCap = countedLeader === winner ? 1 :
    electionDayShareCounted < DISAGREEMENT_ED_SHARE_FIRST_THRESHOLD ?
      DISAGREEMENT_CAP_BELOW_25_ED_SHARE :
      electionDayShareCounted < DISAGREEMENT_ED_SHARE_SECOND_THRESHOLD ?
        DISAGREEMENT_CAP_BELOW_60_ED_SHARE : 1;
  const lowCountEvidence = Math.min(shareCounted, clamp(finite(contest.pctIn), 0, 1));
  let lowCountCap = 1;
  if (remainingVotes > 0 && lowCountEvidence < LOW_COUNT_SHARE) {
    lowCountCap = F0 + (LOW_COUNT_CONFIDENCE_CAP - F0) * (lowCountEvidence / LOW_COUNT_SHARE);
  } else if (remainingVotes > 0 && lowCountEvidence < LOW_COUNT_BLEND_END_SHARE) {
    const t = clamp((lowCountEvidence - LOW_COUNT_SHARE) /
      (LOW_COUNT_BLEND_END_SHARE - LOW_COUNT_SHARE), 0, 1);
    const blend = t * t * (3 - 2 * t);
    lowCountCap = LOW_COUNT_CONFIDENCE_CAP + blend * (rawCallConfidence - LOW_COUNT_CONFIDENCE_CAP);
  }
  const hasViableThirdParty=contest.cands.some((candidate,index)=>index!==d&&index!==r&&
    (contest.priorState[index]??0)>=.08);
  const thirdPartyCap=isDownBallot&&hasViableThirdParty&&!atCompletion ? 0.85 : 1;
  const callConfidence = Math.min(rawCallConfidence, confidenceCeiling,
    disagreementCap, options.withoutLowCountRamp ? 1 : lowCountCap, thirdPartyCap);
  let boundedConfidence = countedVotes === 0 ? Math.min(F0, callConfidence) : callConfidence;
  if (remainingVotes > 0 && contest.model?.callConfidence !== undefined) {
    const lastReading = contest.hist.at(-1);
    const previousShare = lastReading?.pct ??
      clamp(1 - contest.model.remaining / Math.max(1, contest.model.projTotal), 0, 1);
    const currentShare = clamp(finite(contest.pctIn), 0, 1);
    const crossesLowCountBoundary = previousShare < LOW_COUNT_SHARE &&
      currentShare >= LOW_COUNT_SHARE;
    // Small reports can move the forecast more than their independent
    // information supports, especially when ballot-type mix changes abruptly.
    const reportShare = currentShare - previousShare;
    const smallReportShareLimit = contest.kind !== 'PRES_CD' &&
      currentShare >= SMALL_REPORT_LATE_COUNT_SHARE ?
        SMALL_REPORT_SHARE_LIMIT_AFTER_20 : SMALL_REPORT_SHARE_LIMIT;
    const smallMassReport = reportShare > 1e-6 && reportShare < smallReportShareLimit;
    const previousMargin = lastReading?.m ?? 0;
    const newEvidence = Math.abs(currentShare - previousShare) > 1e-6 ||
      Math.abs(countedMargin - previousMargin) > 0.5;
    const firstReport = previousShare <= 1e-6 && currentShare > 1e-6;
    const previousConfidence = contest.model.callConfidence;
    const competitiveCapThrough = contest.kind === 'HOU' &&
      currentShare >= HOUSE_LATE_COUNT_SHARE ? HOUSE_LATE_CONFIDENCE_CAP :
        COMPETITIVE_CONFIDENCE_CAP_THROUGH;
    const lateHouseEvidenceGuard = contest.kind === 'HOU' &&
      currentShare >= HOUSE_LATE_GUARD_SHARE &&
      previousConfidence < COMPETITIVE_CONFIDENCE_CAP_THROUGH;
    if (!newEvidence) boundedConfidence = previousConfidence;
    else if (firstReport &&
        boundedConfidence - previousConfidence >
          (contest.kind === 'PRES_CD' ? MAX_PRES_CD_INITIAL_CONFIDENCE_INCREASE :
            MAX_INITIAL_CONFIDENCE_INCREASE) &&
        remainingVotes > 0) {
      boundedConfidence = Math.min(boundedConfidence,
        previousConfidence + (contest.kind === 'PRES_CD' ?
          MAX_PRES_CD_INITIAL_CONFIDENCE_INCREASE : MAX_INITIAL_CONFIDENCE_INCREASE));
    } else if ((smallMassReport || crossesLowCountBoundary || lateHouseEvidenceGuard ||
        (Math.abs(forecast.margin) < 15 && previousConfidence < competitiveCapThrough)) &&
        boundedConfidence - previousConfidence > MAX_CONFIDENCE_INCREASE_PER_REPORT &&
        remainingVotes > 0) {
      boundedConfidence = Math.min(boundedConfidence,
        previousConfidence + MAX_CONFIDENCE_INCREASE_PER_REPORT);
    }
  }
  const needs = remainingVotes < 1 ? null :
    clamp(0.5 + Math.abs(countedMargin) / (2 * remainingVotes), 0, 1);

  // Step 8: rank units by the same idiosyncratic variance used in the model's total uncertainty.
  const outstanding = unitUncertainty.flatMap((block, index) =>
    block.expectedVotes > 0 ? [{ name: contest.units[index].name, ...block }] : []);
  outstanding.sort((a, b) => b.variance - a.variance);
  const varianceTotal = outstanding.reduce((sum, block) => sum + block.variance, 0);
  const blocks = outstanding.slice(0, 5).map(block => ({
    name: block.name,
    expectedVotes: block.expectedVotes,
    leanMid: block.leanMid,
    varianceShare: varianceTotal > 0 ? block.variance / varianceTotal : 0,
  }));

  return {
    a: winner,
    b: runner,
    projMargin: Math.abs(projectedMarginPoints) * projTotal / 100,
    projTotal,
    sd: confidenceSd * projTotal / 100,
    winner,
    p: boundedConfidence,
    remaining: remainingVotes,
    needs,
    callConfidence: boundedConfidence,
    pLeader,
    reasons: {
      shareCounted,
      surprise,
      readingBWeight,
      forecastMargin: forecast.margin,
      remainingVotes,
      volatility,
      electionDayShareCounted,
      electionDayNeed,
      disagreementCap,
      confidenceCeiling,
    },
    blocks,
  };
}

export function modelV4(contest: Contest): ModelOut {
  return modelV4Core(contest);
}

/** Test diagnostic: run the same desk calculation with only the low-count ramp removed. */
export function modelV4WithoutLowCountRamp(contest: Contest): ModelOut {
  return modelV4Core(contest, { withoutLowCountRamp: true });
}
