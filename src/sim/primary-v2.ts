import counties from './counties.json';
import { countyReportingParts, primaryCountProfile } from './reporting';
import { POLLSTERS, REGIONS, STATES, STATE_BY_ABBR } from './data';
import { clamp, hashSeed, makeRng, phi } from './rng';
import type { Contest, ModelOut, PrimaryOptions, Scenario, Unit } from './types';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const normalize = (values: number[]) => {
  const positive = values.map(value => Math.max(.0001, value));
  const total = sum(positive);
  return positive.map(value => value / total);
};
const softmax = (values: number[]) => normalize(values.map(value => Math.exp(clamp(value, -8, 8))));
function allocate(total: number, weights: number[]): number[] {
  const shares = normalize(weights), raw = shares.map(share => share * total), result = raw.map(Math.floor);
  const order = raw.map((value, index) => ({ index, remainder: value - result[index] })).sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0, left = total - sum(result); i < left; i++) result[order[i % order.length].index]++;
  return result;
}
type County = [string, string, number, number, number, string?, [number | null, number | null, number | null, number | null]?];
const COUNTY_DATA = counties as unknown as Record<string, County[]>;

/** Versions 2+ keep the fictional calendar/rules but replace the v1 vote and forecast model.
 * Version 3 shares the main election reporting schedule; v2 is retained for saved seasons.
 * The legacy scenario supplies only geography identities, delegates, candidate names, and room setup.
 * Its votes, county priors, polls, and reporting schedule are all replaced with this versioned stream.
 */
export function generatePrimaryV2(base: Scenario, config: PrimaryOptions): Scenario {
  const rng = makeRng(hashSeed(`primary:${config.version}:${base.seed}:${config.party}`));
  const cands = base.contests[0].cands;
  const n = cands.length;
  const profiles = cands.map(candidate => {
    const urban = rng.normal(0, .85), ideology = rng.range(-.8, .8);
    const home = rng.pick(STATES.filter(state => state.abbr !== 'DC'));
    candidate.primaryProfile = { homeState: home.abbr, coalition: urban > .35 ? 'Metropolitan coalition' : urban < -.35 ? 'Small-town coalition' : ideology > 0 ? 'Traditional coalition' : 'Reform coalition' };
    return { base: rng.normal(0, .23), urban, ideology, home, regions: Object.fromEntries(REGIONS.map(region => [region, rng.normal(0, .3)])), momentum: rng.normal(0, .35), early: rng.normal(0, .3), late: rng.normal(0, .13) };
  });
  const favorite = rng.int(0, n - 1), challenger = (favorite + rng.int(1, n - 1)) % n;
  const dates = [...new Set(base.contests.map(contest => contest.primary!.date))];
  const news = Array(n).fill(0);
  const campaign = new Map(dates.map((date, wave) => {
    const progress = wave / Math.max(1, dates.length - 1);
    const support = profiles.map((profile, index) => {
      news[index] = news[index] * .7 + rng.normal(0, .12);
      return profile.base + profile.momentum * progress + news[index] + (index === favorite ? progress * 1.25 : index === challenger ? progress * .45 : -progress * 1.35);
    });
    return [date, support] as const;
  }));
  // Shared polling error persists between states; it is not erased by averaging more pollsters.
  const nationalPollError = cands.map(() => rng.normal(0, .1));
  const contests: Contest[] = base.contests.map(legacy => {
    const state = STATE_BY_ABBR[legacy.state], rules = legacy.primary!;
    const rows = COUNTY_DATA[state.abbr] ?? [[state.name, 'County', state.turnout * 1000, 0, 0] as County];
    const national = campaign.get(rules.date)!;
    const knownState = profiles.map((profile, index) => national[index] + profile.regions[state.region] + (profile.home.abbr === state.abbr ? .6 : profile.home.region === state.region ? .12 : 0));
    // Unforeseen local movement is separate from the desk's pre-election geographic priors.
    const stateSurprise = cands.map(() => rng.normal(0, .13));
    const typeSurprise = Array.from({ length: 3 }, () => cands.map(() => rng.normal(0, .08)));
    const statePollError = cands.map((_, index) => nationalPollError[index] + rng.normal(0, .08));
    const electorate = rows.map(row => {
      const history = row[6], lastMargin = history?.[2] ?? state.lean;
      const partyShare = clamp(.5 + (config.party === 'D' ? 1 : -1) * lastMargin / 200, .05, .95);
      // Population and prior voting composition are proxies, not claimed demographic records.
      const urban = clamp(Math.log(Math.max(2500, row[2]) / 2500) / Math.log(2000000 / 2500), 0, 1);
      const pastVotes = history?.[3] ?? row[2] * .45;
      return { urban, partyShare, weight: Math.max(1, pastVotes * partyShare * (.78 + .35 * urban) * Math.exp(rng.normal(0, .09))) };
    });
    const statePartyShare = clamp(.5 + (config.party === 'D' ? 1 : -1) * state.lean / 200, .1, .9);
    const turnout = Math.round(state.turnout * 1000 * statePartyShare * rng.range(.36, .52));
    const countyTotals = allocate(turnout, electorate.map(unit => unit.weight));
    const units: Unit[] = rows.map((row, countyIndex) => {
      const { urban, partyShare } = electorate[countyIndex];
      const localIdeology = clamp((.5 - partyShare) * .9 + (.5 - urban) * .6, -.85, .85);
      const known = profiles.map((profile, index) => knownState[index] + profile.urban * (urban - .5) - .9 * (localIdeology - profile.ideology) ** 2);
      const prior = softmax(known);
      const actual = known.map((value, index) => value + stateSurprise[index] + rng.normal(0, .13));
      const typeEffects = [profiles.map(profile => profile.early + profile.urban * .12), profiles.map(profile => -profile.early * .65), profiles.map(profile => profile.late + profile.early * .25)];
      const priorByType = typeEffects.map(effect => softmax(known.map((value, index) => value + effect[index])));
      let expShare: [number, number, number];
      let parts: { type: 0 | 1 | 2; share: number; delay: number }[];
      if (config.version >= 3) {
        const profile = primaryCountProfile(state.count);
        expShare = [profile.earlyShare, Math.max(0, 1 - profile.earlyShare - profile.lateShare), profile.lateShare];
        // Separate stream makes county reporting independent of candidate names and vote preferences.
        const reportingRng = makeRng(hashSeed(`primary-count:3:${base.seed}:${state.abbr}:${countyIndex}`));
        parts = countyReportingParts(profile, urban, state.central, countyIndex, reportingRng)
          .filter(part => part.fraction > 0)
          .map(part => ({ type: part.type, share: part.fraction, delay: part.time }));
      } else {
        const late = clamp(state.count.lateShare * .65 + rng.normal(0, .008), .02, .22);
        const early = clamp(state.count.earlyShare * .8 + rng.normal(0, .025), .13, .88 - late);
        const day = 1 - early - late;
        expShare = [early, day, late];
        const first = Math.max(3, state.count.first * rng.range(.7, 1.2) * (.7 + urban * .6));
        const bulk = Math.max(first + 25, state.count.bulk * rng.range(.55, .95) * (.65 + urban * .55));
        const tail = Math.max(bulk + 90, state.count.tail * rng.range(.38, .62));
        const mailFirst = rng.chance(state.count.mailFirstProb);
        parts = [];
        const mailDrops = rng.int(1, early > .55 ? 3 : 2);
        for (let index = 0; index < mailDrops; index++) parts.push({ type: 0, share: early / mailDrops, delay: mailFirst ? first + index * Math.max(15, bulk * .25) : bulk * rng.range(.65, 1.15) + index * 25 });
        const dayDrops = state.central && countyIndex < 3 ? 1 : rng.int(1, 2 + Math.floor(urban * 4));
        for (let index = 0; index < dayDrops; index++) parts.push({ type: 1, share: day / dayDrops, delay: rng.range(first + 5, bulk) });
        const lateDrops = rng.int(1, 3);
        for (let index = 0; index < lateDrops; index++) parts.push({ type: 2, share: late / lateDrops, delay: rng.range(bulk + 60, tail) });
      }
      const amounts = allocate(countyTotals[countyIndex], parts.map(part => part.share));
      const batches = parts.map((part, index) => ({ t: legacy.closeT + Math.round(part.delay), type: part.type, votes: allocate(amounts[index], softmax(actual.map((value, candidate) => value + typeEffects[part.type][candidate] + typeSurprise[part.type][candidate] + rng.normal(0, .025)))) })).sort((a, b) => a.t - b.t);
      return {
        name: row[0], ...(row[5] ? { fips: row[5] } : {}),
        primary: { version: config.version >= 3 ? 3 : 2, electorate: { urban, partyShare }, priorByType },
        expected: Math.max(1, Math.round(countyTotals[countyIndex] * rng.range(.94, 1.07))), expShare,
        prior: normalize(prior.map((share, index) => .25 * share + .75 * sum(priorByType.map((type, k) => type[index] * expShare[k])))),
        urban, batches, rep: Array(n).fill(0), repT: Array.from({ length: 3 }, () => Array(n).fill(0)), done: 0, total: 0,
      };
    });
    const finalVotes = Array(n).fill(0), priorState = Array(n).fill(0);
    for (const unit of units) {
      unit.prior.forEach((share, index) => priorState[index] += share * unit.expected);
      for (const batch of unit.batches) batch.votes.forEach((votes, index) => finalVotes[index] += votes);
    }
    const prior = normalize(priorState), actualShares = normalize(finalVotes);
    const polls = Array.from({ length: rng.int(2, 6) }, (_, index) => ({
      pollster: POLLSTERS[index], daysOut: rng.int(1, 21), n: rng.int(450, 1800), pop: 'LV' as const,
      shares: softmax(prior.map((share, candidate) => Math.log(share) + statePollError[candidate] + rng.normal(0, .055))), undecided: rng.range(.04, .19),
    }));
    const pollWeights = polls.map(poll => Math.sqrt(poll.n) / (1 + poll.daysOut * .06));
    const pollAvg = cands.map((_, index) => sum(polls.map((poll, pi) => poll.shares[index] * pollWeights[pi])) / sum(pollWeights));
    const preExpect = normalize(prior.map((share, index) => share * .35 + pollAvg[index] * .65));
    const ranked = [...preExpect].sort((a, b) => b - a), lead = (ranked[0] - ranked[1]) * 100;
    return {
      ...legacy, primary: { ...rules, version: config.version >= 3 ? 3 : 2 }, units, finalVotes, winner: finalVotes.indexOf(Math.max(...finalVotes)),
      priorState: prior, polls, pollAvg, preExpect, preSd: .055,
      exit: { shares: softmax(actualShares.map((share, index) => Math.log(share) + nationalPollError[index] * .4 + rng.normal(0, .12))), n: rng.int(500, 1700) },
      rating: lead < 3 ? 'Toss-up' : lead < 7 ? 'Lean' : lead < 15 ? 'Likely' : 'Safe',
    } satisfies Contest;
  });
  return {
    ...base, primary: { ...base.primary!, config }, contests,
    env: { ...base.env, headline: 'Regional coalitions, different voting methods, and uneven county reporting shape this simulated nomination race.', topIssues: [{ name: 'Cost of living', pct: 28 }, { name: 'Health care', pct: 20 }, { name: 'Jobs and wages', pct: 18 }, { name: 'Public services', pct: 14 }, { name: 'Immigration', pct: 12 }, { name: 'Other issues', pct: 8 }] },
    endT: Math.max(...contests.map(contest => Math.max(...contest.units.flatMap(unit => unit.batches.map(batch => batch.t))))),
  };
}

/** County/type-stratified inference. Only desk priors, exit estimates and reported counts enter this model. */
export function primaryModelV2(contest: Contest): ModelOut {
  const n = contest.cands.length;
  const typeVotes = [0, 0, 0], typeUnitSq = [0, 0, 0];
  const residual = Array.from({ length: 3 }, () => Array(n).fill(0));
  for (const unit of contest.units) for (let type = 0; type < 3; type++) {
    const votes = sum(unit.repT[type]), prior = unit.primary?.priorByType[type] ?? unit.prior;
    typeVotes[type] += votes; typeUnitSq[type] += votes * votes;
    prior.forEach((share, index) => residual[type][index] += (unit.repT[type][index] ?? 0) - share * votes);
  }
  const observed = residual.map((values, type) => values.map(value => value / Math.max(1, typeVotes[type])));
  const dispersion = Array.from({ length: 3 }, () => Array(n).fill(0));
  for (const unit of contest.units) for (let type = 0; type < 3; type++) {
    const votes = sum(unit.repT[type]);
    if (!votes) continue;
    const prior = unit.primary?.priorByType[type] ?? unit.prior;
    prior.forEach((share, index) => dispersion[type][index] += votes * ((unit.repT[type][index] / votes - share) - observed[type][index]) ** 2);
  }
  const priorShift = contest.preExpect.map((share, index) => {
    const polling = share - contest.priorState[index];
    const exit = contest.exit ? contest.exit.shares[index] - contest.priorState[index] : polling;
    return .65 * polling + .35 * exit;
  });
  const shifts: number[][] = [], shiftVariance: number[][] = [];
  for (let type = 0; type < 3; type++) {
    const effectiveUnits = typeVotes[type] ** 2 / Math.max(1, typeUnitSq[type]);
    const weight = typeVotes[type] / (typeVotes[type] + 12000) * effectiveUnits / (effectiveUnits + 3);
    shifts[type] = priorShift.map((prior, index) => prior * (1 - weight) + observed[type][index] * weight);
    shiftVariance[type] = priorShift.map((prior, index) => .012 ** 2 + .035 ** 2 * (1 - weight) + dispersion[type][index] / Math.max(1, typeVotes[type]) / (effectiveUnits + 1) + weight * (1 - weight) * (prior - observed[type][index]) ** 2);
  }
  const projected = [...contest.votes], localVariance = Array(n).fill(0), remainingByType = [0, 0, 0];
  let remaining = 0;
  for (const unit of contest.units) {
    if (unit.done === unit.batches.length) continue;
    const rem = Math.max(unit.expected - unit.total, unit.expected * .015);
    remaining += rem;
    const outstanding = unit.expShare.map((share, type) => Math.max(0, unit.expected * share - sum(unit.repT[type])));
    const outstandingShares = sum(outstanding) > 0 ? normalize(outstanding) : normalize(unit.expShare);
    for (let type = 0; type < 3; type++) {
      const count = rem * outstandingShares[type]; remainingByType[type] += count;
      const prior = unit.primary?.priorByType[type] ?? unit.prior;
      const reported = sum(unit.repT[type]), localWeight = reported / (reported + 4000) * .6;
      const shares = normalize(prior.map((share, index) => {
        const localResidual = reported ? unit.repT[type][index] / reported - share : shifts[type][index];
        return share + shifts[type][index] * (1 - localWeight) + localResidual * localWeight;
      }));
      shares.forEach((share, index) => { projected[index] += count * share; localVariance[index] += (count * .035) ** 2; });
    }
  }
  const variance = candsVariance(n, localVariance, remainingByType, shiftVariance, remaining);
  const order = projected.map((_, index) => index).sort((a, b) => projected[b] - projected[a] || a - b);
  const a = order[0], b = order[1] ?? a;
  const pairSd = (index: number) => Math.max(1, Math.sqrt(variance[a] + variance[index]));
  let p = 1 / projected.filter(value => value === projected[a]).length;
  if (remaining > 0) {
    const loseBound = sum(order.slice(1).map(index => 1 - phi((projected[a] - projected[index]) / pairSd(index))));
    const evidence = Math.min(1, contest.total / Math.max(1, contest.total + remaining) / .1);
    p = 1 / n + (Math.max(0, 1 - loseBound) - 1 / n) * evidence;
  }
  return { a, b, winner: a, projMargin: projected[a] - projected[b], projTotal: contest.total + remaining, projectedVotes: projected, sd: pairSd(b), p: clamp(p, 0, 1), remaining, needs: null };
}

function candsVariance(n: number, local: number[], remainingByType: number[], shifts: number[][], remaining: number): number[] {
  return Array.from({ length: n }, (_, index) => local[index] + sum(remainingByType.map((votes, type) => votes ** 2 * shifts[type][index])) + (remaining * .025) ** 2);
}
