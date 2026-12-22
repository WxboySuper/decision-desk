import { POLLSTERS, type StateInfo } from './data';
import { clamp, hashSeed, makeRng } from './rng';
import type { Kind, Poll, Party } from './types';

type V4PollKind = Extract<Kind, 'PRES' | 'PRES_CD' | 'SEN' | 'GOV' | 'HOU'>;
type Pop = Poll['pop'];
type PollsterProfile = {
  quality: number;
  publicLean: number;
  sponsor: 'D' | 'R' | null;
  populationWeights: [number, number, number];
  sampleRange: [number, number];
  methodNoise: number;
  herd: number;
};

const pollsterProfiles: Record<string, PollsterProfile> = {
  'Atlas Opinion': { quality: 1.12, publicLean: 0.4, sponsor: null, populationWeights: [0.65, 0.28, 0.07], sampleRange: [650, 2400], methodNoise: 1.1, herd: 0.07 },
  'Civic Pulse': { quality: 1.03, publicLean: -0.2, sponsor: null, populationWeights: [0.38, 0.45, 0.17], sampleRange: [600, 2100], methodNoise: 1.5, herd: 0.10 },
  'Common Ground Research': { quality: 0.94, publicLean: 0.1, sponsor: null, populationWeights: [0.30, 0.42, 0.28], sampleRange: [550, 1900], methodNoise: 1.8, herd: 0.14 },
  'Beacon Analytics': { quality: 0.78, publicLean: 1.7, sponsor: 'D', populationWeights: [0.35, 0.42, 0.23], sampleRange: [420, 1050], methodNoise: 3.0, herd: 0.22 },
  'Fieldstone Polling': { quality: 0.96, publicLean: -0.5, sponsor: null, populationWeights: [0.55, 0.34, 0.11], sampleRange: [600, 2050], methodNoise: 1.6, herd: 0.10 },
  'Northstar Insights': { quality: 0.73, publicLean: -1.8, sponsor: 'R', populationWeights: [0.42, 0.39, 0.19], sampleRange: [400, 950], methodNoise: 3.4, herd: 0.24 },
  'Meridian Strategies': { quality: 1.08, publicLean: 0.2, sponsor: null, populationWeights: [0.48, 0.39, 0.13], sampleRange: [650, 2250], methodNoise: 1.2, herd: 0.08 },
  'Harborlight Research': { quality: 0.90, publicLean: 0.0, sponsor: null, populationWeights: [0.24, 0.42, 0.34], sampleRange: [520, 1750], methodNoise: 2.0, herd: 0.15 },
  'Juniper Public Opinion': { quality: 0.99, publicLean: 0.6, sponsor: null, populationWeights: [0.56, 0.36, 0.08], sampleRange: [620, 2150], methodNoise: 1.4, herd: 0.10 },
  'Keystone Survey Group': { quality: 0.82, publicLean: -0.7, sponsor: null, populationWeights: [0.22, 0.38, 0.40], sampleRange: [480, 1500], methodNoise: 2.5, herd: 0.19 },
  'Redwood Data': { quality: 0.69, publicLean: -1.6, sponsor: 'R', populationWeights: [0.48, 0.37, 0.15], sampleRange: [400, 900], methodNoise: 3.7, herd: 0.27 },
  'Summit Polling': { quality: 1.00, publicLean: -0.1, sponsor: null, populationWeights: [0.46, 0.42, 0.12], sampleRange: [600, 2200], methodNoise: 1.4, herd: 0.09 },
};

export interface V4PollWorld {
  seed: string;
  nationalError: number;
  regionalError(region: string): number;
  houseEffect(pollster: string): number;
  campaignTrend(region: string, state: string): number;
  stateError(state: string): number;
  exitError(region: string, state: string): number;
  exitModeBias: number;
  ratingBias(region: string, state: string): number;
  errorScale: number;
  nationalPollShift: number;
  rvOffset: number;
  adultOffset: number;
}

export interface V4PollInput {
  world: V4PollWorld;
  id: string;
  kind: V4PollKind;
  state: StateInfo;
  otherShares: number[];
  priorShares: number[];
  forecastMargin: number;
  forecastSd: number;
  expectedModeShift: [number, number, number];
}

export interface V4DeskInputs {
  polls: Poll[];
  pollAvg: number[] | null;
  exit: { shares: number[]; n: number } | null;
  rating: 'Safe' | 'Likely' | 'Lean' | 'Toss-up';
  ratingParty: Party;
}

const keyedRng = (seed: string, key: string) => makeRng(hashSeed(`${seed}:prior:4:polls:${key}`));

function pollsterProfile(name: string): PollsterProfile {
  return pollsterProfiles[name] ?? {
    quality: 0.85,
    publicLean: 0,
    sponsor: null,
    populationWeights: [0.34, 0.36, 0.30],
    sampleRange: [450, 1300],
    methodNoise: 2.5,
    herd: 0.18,
  };
}

export function makeV4PollWorld(seed: string, baseNationalError: number, baseRegionalErrors: Record<string, number>, baseHouseEffects: Record<string, number>): V4PollWorld {
  const night = keyedRng(seed, 'night');
  const regime = night.weighted(['steady', 'sharp', 'noisy', 'miss'] as const, [72, 10, 12, 6]);
  const errorScale = regime === 'sharp' ? 0.58 : regime === 'noisy' ? 1.38 : regime === 'miss' ? 1.06 : 1;
  const nationalPollShift = regime === 'miss' ? night.pick([-1, 1]) * night.range(5, 8) : 0;
  const nationalError = baseNationalError * (regime === 'sharp' ? 0.58 : 1) + nationalPollShift;
  const exitModeBias = night.normal(0, 1.5);
  const rvOffset = night.normal(0, 0.8);
  const adultOffset = night.normal(0, 1.3);
  const regionalErrors = new Map(Object.entries(baseRegionalErrors));
  const regionalTrends = new Map<string, number>();
  const stateErrors = new Map<string, number>();
  const stateTrends = new Map<string, number>();
  const stateExitErrors = new Map<string, number>();
  const stateRatingBiases = new Map<string, number>();
  const regions = new Set(['Northeast', 'Midwest', 'South', 'West']);
  for (const region of regions) {
    regionalTrends.set(region, keyedRng(seed, `region-trend:${region}`).normal(0, 1.1));
  }
  for (const state of new Set(['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'])) {
    stateErrors.set(state, keyedRng(seed, `state-error:${state}`).normal(0, 1.0));
    stateTrends.set(state, keyedRng(seed, `state-trend:${state}`).normal(0, 1.15));
    stateExitErrors.set(state, keyedRng(seed, `exit-area:${state}`).normal(0, 0.9));
    stateRatingBiases.set(state, keyedRng(seed, `rating-state:${state}`).normal(0, 0.45));
  }
  const nationalTrend = keyedRng(seed, 'campaign-trend:national').normal(0, 1.35);
  const nationalRatingBias = keyedRng(seed, 'rating-national').normal(0, 0.85);
  const regionalExitErrors = new Map<string, number>();
  for (const region of regions) regionalExitErrors.set(region, keyedRng(seed, `exit-region:${region}`).normal(0, 0.8));

  return {
    seed,
    nationalError,
    regionalError: region => (regionalErrors.get(region) ?? 0) * errorScale,
    houseEffect: pollster => (baseHouseEffects[pollster] ?? 0) * errorScale,
    campaignTrend: (region, state) => nationalTrend + (regionalTrends.get(region) ?? 0) + (stateTrends.get(state) ?? 0),
    stateError: state => (stateErrors.get(state) ?? 0) * errorScale,
    exitError: (region, state) => (regionalExitErrors.get(region) ?? 0) + (stateExitErrors.get(state) ?? 0),
    exitModeBias,
    ratingBias: (region, state) => nationalRatingBias + (regionalErrors.get(region) ?? 0) * 0.18 + (stateRatingBiases.get(state) ?? 0),
    errorScale,
    nationalPollShift,
    rvOffset,
    adultOffset,
  };
}

function sharesFromMargin(margin: number, others: number[]): number[] {
  const rem = Math.max(0, 1 - others.reduce((total, share) => total + share, 0));
  const dem = clamp(0.5 + margin / 200, 0.015, 0.985);
  return [dem * rem, (1 - dem) * rem, ...others];
}

function twoPartyMargin(shares: number[]): number {
  const total = Math.max(1e-9, (shares[0] ?? 0) + (shares[1] ?? 0));
  return ((shares[0] ?? 0) - (shares[1] ?? 0)) / total * 100;
}

function sharesWithMargin(shares: number[], margin: number): number[] {
  const others = shares.slice(2);
  return sharesFromMargin(margin, others);
}

function pollCount(kind: V4PollKind, margin: number, rng: ReturnType<typeof makeRng>): number {
  const distance = Math.abs(margin);
  if (kind === 'PRES') return distance < 3 ? rng.int(7, 10) : distance < 7 ? rng.int(5, 8) : distance < 14 ? rng.int(3, 6) : rng.int(2, 4);
  if (kind === 'PRES_CD') return distance < 4 ? rng.int(2, 4) : distance < 8 ? rng.int(1, 3) : distance < 12 && rng.chance(0.35) ? 1 : 0;
  if (kind === 'HOU') return distance < 4 ? rng.int(1, 3) : distance < 7 ? rng.chance(0.76) ? rng.int(1, 3) : 0 : distance < 10 && rng.chance(0.18) ? 1 : 0;
  if (distance < 5) return rng.int(5, 8);
  if (distance < 10) return rng.int(3, 6);
  if (distance < 18) return rng.chance(0.9) ? rng.int(1, 3) : 0;
  return rng.chance(0.55) ? 1 : 0;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function publicPollAverage(polls: Poll[], priorShares: number[]): number[] | null {
  if (!polls.length) return null;
  const records = polls.map(poll => {
    const profile = pollsterProfile(poll.pollster);
    const recency = 1 / (1 + poll.daysOut * 0.075);
    const populationQuality = poll.pop === 'LV' ? 1.04 : poll.pop === 'RV' ? 0.96 : 0.82;
    const weight = Math.sqrt(poll.n) * profile.quality * populationQuality * recency;
    const allocated = poll.shares.map((share, index) => share * (1 - poll.undecided) + (priorShares[index] ?? 0) * poll.undecided);
    const adjustedMargin = twoPartyMargin(allocated) - profile.publicLean;
    const adjusted = sharesWithMargin(allocated, adjustedMargin);
    return { poll, weight, adjusted };
  });

  const byPollster = new Map<string, typeof records>();
  for (const record of records) byPollster.set(record.poll.pollster, [...(byPollster.get(record.poll.pollster) ?? []), record]);
  const typicalPollWeight = records.reduce((total, record) => total + record.weight, 0) / records.length;
  for (const group of byPollster.values()) {
    const groupWeight = group.reduce((total, record) => total + record.weight, 0);
    const cappedWeight = Math.min(groupWeight, typicalPollWeight * 1.8);
    const scale = groupWeight > 0 ? cappedWeight / groupWeight : 1;
    for (const record of group) record.weight *= scale;
  }

  const output = Array(priorShares.length).fill(0) as number[];
  const denominator = records.reduce((total, record) => total + record.weight, 0);
  for (const record of records) record.adjusted.forEach((share, index) => output[index] += record.weight * share);
  return denominator > 0 ? output.map(share => share / denominator) : null;
}

function ratingFor(input: V4PollInput, pollAvg: number[] | null, trend: number): { rating: V4DeskInputs['rating']; ratingParty: Party } {
  const { world, state, forecastMargin, forecastSd } = input;
  const bias = world.ratingBias(state.region, state.abbr) + keyedRng(world.seed, `rating-race:${input.id}`).normal(0, 0.55);
  const pollMargin = pollAvg ? twoPartyMargin(pollAvg) : forecastMargin;
  const startingSignal = forecastMargin + trend * 0.28 + bias;
  const currentSignal = forecastMargin * 0.72 + pollMargin * 0.28 + bias;
  const excessSd = Math.max(0, forecastSd - 10);
  const cutpoints = [3 + excessSd * 0.02, 8 + excessSd * 0.06, 15 + excessSd * 0.14];
  const levelFor = (margin: number) => Math.abs(margin) >= cutpoints[2] ? 3 : Math.abs(margin) >= cutpoints[1] ? 2 : Math.abs(margin) >= cutpoints[0] ? 1 : 0;
  let level = levelFor(startingSignal);
  while (level < 3 && Math.abs(currentSignal) >= cutpoints[level] + 1.15) level++;
  while (level > 0 && Math.abs(currentSignal) < cutpoints[level - 1] - 1.15) level--;
  const priorParty = startingSignal >= 0 ? 'D' : 'R';
  const ratingParty = priorParty === 'D' ? currentSignal < -1.5 ? 'R' : 'D' : currentSignal > 1.5 ? 'D' : 'R';
  return { rating: (['Toss-up', 'Lean', 'Likely', 'Safe'] as const)[level], ratingParty };
}

function exitPoll(input: V4PollInput, rng: ReturnType<typeof makeRng>, trend: number): V4DeskInputs['exit'] {
  const { world, kind, state, forecastMargin, otherShares, expectedModeShift } = input;
  const housePoll = kind === 'HOU' && ['CA', 'TX', 'FL', 'NY', 'PA', 'IL'].includes(state.abbr) && rng.chance(0.10);
  if (!(kind === 'PRES' || kind === 'SEN' || kind === 'GOV' || housePoll)) return null;
  const n = rng.int(450, 2200);
  const earlySampleSkew = rng.normal(0, 0.075);
  const expectedModeGap = (expectedModeShift[0] - expectedModeShift[1]) * 100;
  const demographicNoise = rng.normal(0, 1.35 + Math.abs(state.lean) * 0.025);
  const sampleNoise = rng.normal(0, 100 / Math.sqrt(n) * 1.05);
  const modeBias = world.exitModeBias + earlySampleSkew * expectedModeGap;
  const areaNoise = world.exitError(state.region, state.abbr);
  const bias = modeBias + areaNoise + demographicNoise + sampleNoise + trend * 0.08;
  return { shares: sharesFromMargin(forecastMargin + bias, otherShares), n };
}

export function generateV4DeskInputs(input: V4PollInput): V4DeskInputs {
  const { world, id, kind, state, otherShares, priorShares, forecastMargin, forecastSd } = input;
  const rng = keyedRng(world.seed, `race:${kind}:${id}`);
  const count = pollCount(kind, forecastMargin, rng);
  const trend = world.campaignTrend(state.region, state.abbr);
  const stateError = world.stateError(state.abbr);
  const sharedRaceError = kind === 'SEN' ? rng.normal(0, 1.7)
    : kind === 'GOV' ? rng.normal(0, 2.2)
      : kind === 'HOU' ? rng.normal(0, 2.7)
        : kind === 'PRES_CD' ? rng.normal(0, 1.0) : 0;
  const raw: { pollster: string; daysOut: number; n: number; pop: Pop; undecided: number; margin: number }[] = [];
  for (let index = 0; index < count; index++) {
    const pollster = rng.pick(POLLSTERS);
    const profile = pollsterProfile(pollster);
    const n = rng.int(profile.sampleRange[0], profile.sampleRange[1]);
    const pop = rng.weighted(['LV', 'RV', 'A'] as const, profile.populationWeights);
    const daysOut = rng.int(1, 45);
    const undecided = rng.range(0.025, 0.16);
    const popOffset = pop === 'LV' ? 0 : pop === 'RV' ? world.rvOffset : world.adultOffset;
    const methodNoise = rng.normal(0, profile.methodNoise * world.errorScale);
    const sampleNoise = rng.normal(0, 100 / Math.sqrt(n) * (pop === 'A' ? 1.18 : pop === 'RV' ? 1.08 : 1) * world.errorScale);
    const undecidedNoise = rng.normal(0, undecided * 15);
    const houseEffect = profile.publicLean + world.houseEffect(pollster) * (profile.sponsor ? 1.15 : 1);
    const margin = forecastMargin + world.nationalError + world.regionalError(state.region) + stateError + sharedRaceError + houseEffect + popOffset + trend * daysOut / 45 + methodNoise + sampleNoise + undecidedNoise;
    raw.push({ pollster, daysOut, n, pop, undecided, margin });
  }
  const consensus = median(raw.map(poll => poll.margin));
  const polls = raw.map(poll => {
    const profile = pollsterProfile(poll.pollster);
    const herd = profile.herd + rng.range(-0.025, 0.025);
    const margin = poll.margin + (consensus - poll.margin) * clamp(herd, 0.02, 0.34);
    return {
      pollster: poll.pollster,
      ...(profile.sponsor ? { sponsor: profile.sponsor } : {}),
      daysOut: poll.daysOut,
      n: poll.n,
      pop: poll.pop,
      shares: sharesFromMargin(margin, otherShares),
      undecided: poll.undecided,
    } satisfies Poll;
  });
  const pollAvg = publicPollAverage(polls, priorShares);
  const exit = exitPoll(input, rng, trend);
  const rating = ratingFor(input, pollAvg, trend);
  return { polls, pollAvg, exit, ...rating };
}

/** Consume the v4 generator's former poll draws so changing desk inputs cannot move later priors. */
export function consumeLegacyV4PollDraws(priorR: ReturnType<typeof makeRng>, kind: V4PollKind, forecastMargin: number, forecastSd: number): void {
  const distance = Math.abs(forecastMargin);
  const count = kind === 'PRES' || kind === 'PRES_CD'
    ? distance < 4 ? priorR.int(6, 14) : distance < 8 ? priorR.int(3, 6) : distance < 15 ? priorR.int(1, 3) : priorR.int(0, 1)
    : kind === 'HOU'
      ? distance < 7 ? priorR.int(0, 3) : 0
      : distance < 4 ? priorR.int(4, 10) : distance < 8 ? priorR.int(2, 5) : distance < 15 ? priorR.int(1, 3) : priorR.int(0, 1);
  for (let index = 0; index < count; index++) {
    const n = priorR.int(400, 1800);
    priorR.pick(POLLSTERS);
    priorR.normal(0, 100 / Math.sqrt(n));
    priorR.int(1, 40);
    priorR.pick(['LV', 'RV', 'A'] as const);
    priorR.range(0.025, 0.12);
  }
  priorR.normal(0, kind === 'PRES' || kind === 'PRES_CD' ? 5.5 : Math.max(4, forecastSd * 0.55));
  priorR.int(300, 1500);
}
