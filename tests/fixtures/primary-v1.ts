/** Frozen primary-v1 generator and model from 6aeb742 (before primary-v2).
 * Compare on the same runtime: Math transcendental functions may differ in their final
 * bits across operating systems. This reference deliberately uses exact comparisons,
 * never rounded probabilities or a host-specific floating-point JSON digest.
 * Only imports and unused delegate/standings helpers were removed from the source.
 * Do not update this fixture when modifying the current primary implementation.
 */
import counties from '../../src/sim/counties.json';
import { POLLSTERS, REGIONS, STATES } from '../../src/sim/data';
import { clamp, hashSeed, makeRng, phi } from '../../src/sim/rng';
import type { Candidate, Contest, ModelOut, PrimaryOptions, Rival, Scenario, SetupOptions, Unit } from '../../src/sim/types';

const DEFAULT_NAMES = {
  D: ['Alex Morgan', 'Jordan Ellis', 'Morgan Rivera', 'Taylor Brooks'],
  R: ['Cameron Hayes', 'Riley Bennett', 'Casey Walker', 'Parker Reed'],
};
const COLORS = ['#2da5ee', '#ee8b36', '#a77be9', '#36bea3', '#e3619e', '#d4b63f'];
const START_DATE = '2028-01-10T18:00:00.000Z';
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const normalize = (values: number[]) => {
  const positive = values.map(value => Math.max(.0001, value));
  const total = sum(positive);
  return positive.map(value => value / total);
};

export function defaultPrimaryOptions(party: 'D' | 'R' = 'D'): PrimaryOptions {
  return { version: 1, party, candidates: [...DEFAULT_NAMES[party]] };
}

/** Do not silently replace a malformed shared/saved roster with different candidates. */
export function normalizePrimaryOptions(input: unknown): PrimaryOptions | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const value = input as Record<string, unknown>;
  if (value.version !== 1 || (value.party !== 'D' && value.party !== 'R') || !Array.isArray(value.candidates) || value.candidates.length < 2 || value.candidates.length > 6) return undefined;
  const names: string[] = [];
  for (const entry of value.candidates) {
    if (typeof entry !== 'string' || /[\u0000-\u001f\u007f]/.test(entry)) return undefined;
    const name = entry.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 40 || names.some(existing => existing.toLocaleLowerCase('en-US') === name.toLocaleLowerCase('en-US'))) return undefined;
    names.push(name);
  }
  return { version: 1, party: value.party, candidates: names };
}

/** Hamilton apportionment; exact remainder ties go to the earlier roster position. */
function apportion(total: number, weights: number[]): number[] {
  const denominator = sum(weights);
  if (total <= 0 || denominator <= 0) return weights.map(() => 0);
  const raw = weights.map(weight => weight / denominator * total);
  const result = raw.map(Math.floor);
  const order = raw.map((value, index) => ({ index, remainder: value - result[index] })).sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0, left = total - sum(result); i < left; i++) result[order[i % order.length].index]++;
  return result;
}

// A deliberately simulated calendar and simplified statewide rules, independent of official 2028 scheduling.
const CALENDAR: [string, string][] = [
  ['01-10', 'IA'], ['01-18', 'NH'], ['01-29', 'SC'], ['02-05', 'NV'], ['02-15', 'MI'], ['02-26', 'WY'],
  ['03-07', 'AL AK AR CA CO ID MA ME MN NC ND OK TN TX UT VT VA'], ['03-14', 'GA HI MS WA'],
  ['03-21', 'AZ FL IL KS MO OH'], ['04-04', 'CT DE NY RI WI'], ['04-18', 'PA MD'],
  ['05-02', 'IN'], ['05-09', 'NE WV'], ['05-16', 'KY OR'], ['05-23', 'LA'], ['06-06', 'MT NJ NM SD DC'],
];
const DATES = new Map(CALENDAR.flatMap(([day, states]) => states.split(' ').map(state => [state, `2028-${day}`] as const)));
type County = [string, string, number, number, number, string?];
const COUNTY_DATA = counties as unknown as Record<string, County[]>;

export function generatePrimaryScenario(opts: SetupOptions): Scenario {
  const config = normalizePrimaryOptions(opts.primary);
  if (!config) throw new Error('Choose a party and two to six unique primary candidate names.');
  const rng = makeRng(hashSeed(`primary:1:${opts.seed}:${config.party}`));
  const cands: Candidate[] = config.candidates.map((name, index) => ({ id: `primary-${config.party}-${index}`, name, last: name.split(' ').at(-1)!, party: config.party, color: COLORS[index] }));
  const n = cands.length;
  const ai: Rival[] = ['Beacon News', 'Meridian Network', 'Liberty Net'].map(name => ({ name, short: name.split(' ')[0], boldness: rng.range(.985, .9995), delay: rng.range(2, 12) }));
  const rivals: Rival[] = [...(opts.humanRivals ?? []).map(name => ({ human: true, name, short: name.slice(0, 10), boldness: 2, delay: 0 })), ...ai.slice(0, opts.aiRivalCount ?? 3)];
  const totalDelegates = config.party === 'D' ? 4000 : 2400;
  const delegateCounts = apportion(totalDelegates, STATES.map(state => state.ev));
  const profiles = cands.map(() => ({ base: rng.normal(0, .25), urban: rng.normal(0, .9), regions: Object.fromEntries(REGIONS.map(region => [region, rng.normal(0, .4)])), momentum: rng.normal(0, .45), phase: rng.range(0, Math.PI * 2) }));
  const frontrunner = rng.int(0, n - 1);
  const runnerup = (frontrunner + rng.int(1, n - 1)) % n;
  const contests: Contest[] = STATES.map((state, stateIndex) => {
    const date = DATES.get(state.abbr)!;
    if (!date) throw new Error(`Primary calendar missing ${state.abbr}`);
    const dayT = (Date.parse(`${date}T18:00:00.000Z`) - Date.parse(START_DATE)) / 60000;
    const closeT = dayT + (state.close - 18) * 60;
    const progress = dayT / (147 * 1440);
    // Candidate support evolves before play begins, so human calls cannot change later results.
    const national = profiles.map((profile, index) => profile.base + profile.momentum * progress + .16 * Math.sin(profile.phase + progress * Math.PI * 2) + (index === frontrunner ? progress * 1.25 : index === runnerup ? progress * .45 : -progress * 1.4));
    const stateSupport = national.map((value, index) => value + profiles[index].regions[state.region] + rng.normal(0, .16));
    const rows = COUNTY_DATA[state.abbr] ?? [[state.name, 'County', state.turnout * 1000, 0, 0] as County];
    const populations = rows.map(row => Math.max(1, row[2]));
    const logPop = populations.map(Math.log), min = Math.min(...logPop), max = Math.max(...logPop);
    const expectedVotes = Math.round(state.turnout * 1000 * (config.party === 'D' ? .22 : .2) * rng.range(.82, 1.2));
    const countyTotals = apportion(expectedVotes, populations);
    const units: Unit[] = rows.map((row, countyIndex) => {
      const urban = (logPop[countyIndex] - min) / (max - min || 1);
      const truth = normalize(stateSupport.map((value, index) => Math.exp(value + profiles[index].urban * (urban - .5) + rng.normal(0, .15))));
      const prior = normalize(truth.map(value => value * Math.exp(rng.normal(0, .15))));
      const early = clamp(state.count.earlyShare * .65, .12, .6), late = clamp(state.count.lateShare * .3, .02, .09);
      const expShare: [number, number, number] = [early, 1 - early - late, late];
      const fractions = [early, (1 - early - late) * .3, (1 - early - late) * .4, (1 - early - late) * .3, late];
      const amounts = apportion(countyTotals[countyIndex], fractions);
      const delays = [rng.range(8, 45), rng.range(30, 110), rng.range(100, 210), rng.range(180, 350), rng.range(420, 1440)];
      const types: (0 | 1 | 2)[] = [0, 1, 1, 1, 2];
      const batches = amounts.map((amount, index) => ({ t: closeT + Math.round(delays[index] + urban * 40), type: types[index], votes: apportion(amount, normalize(truth.map(value => value * Math.exp(rng.normal(0, index === 0 ? .12 : .04))))) })).sort((a, b) => a.t - b.t);
      return { name: row[0], ...(row[5] ? { fips: row[5] } : {}), expected: Math.max(1, Math.round(countyTotals[countyIndex] * rng.range(.97, 1.05))), expShare, prior, urban, batches, rep: Array(n).fill(0), repT: Array.from({ length: 3 }, () => Array(n).fill(0)), done: 0, total: 0 };
    });
    const finalVotes = Array(n).fill(0), priorState = Array(n).fill(0);
    for (const unit of units) {
      for (const batch of unit.batches) batch.votes.forEach((value, index) => finalVotes[index] += value);
      unit.prior.forEach((share, index) => priorState[index] += share * unit.expected);
    }
    const shares = normalize(priorState);
    const polls = Array.from({ length: 3 }, (_, index) => ({ pollster: POLLSTERS[index], daysOut: rng.int(2, 14), n: rng.int(600, 1200), pop: 'LV' as const, shares: normalize(shares.map(value => value * Math.exp(rng.normal(0, .12)))), undecided: rng.range(.05, .15) }));
    const pollAvg = shares.map((_, index) => sum(polls.map(poll => poll.shares[index])) / polls.length);
    const ranked = [...pollAvg].sort((a, b) => b - a), lead = (ranked[0] - ranked[1]) * 100;
    return {
      id: `PRIMARY-${config.party}-${state.abbr}`, kind: 'PRES', state: state.abbr, stateName: state.name, label: state.abbr,
      title: `${state.name} — ${config.party === 'D' ? 'Democratic' : 'Republican'} primary`, ev: 0, closeT, cands, units, unitWord: 'counties',
      primary: { date, delegates: delegateCounts[stateIndex], allocation: config.party === 'R' && date >= '2028-03-21' ? 'winner-take-all' : 'proportional', threshold: config.party === 'D' ? .15 : .2 },
      finalVotes, winner: finalVotes.indexOf(Math.max(...finalVotes)), priorState: shares, shiftHat: [0, 0, 0], preSd: .06, polls, pollAvg, exit: null,
      rating: lead < 3 ? 'Toss-up' : lead < 7 ? 'Lean' : lead < 15 ? 'Likely' : 'Safe', ratingParty: config.party, preExpect: pollAvg,
      weight: 60 + delegateCounts[stateIndex] / 2, open: true, incumbentParty: null, votes: Array(n).fill(0), total: 0, unitsStarted: 0, unitsDone: 0, pctIn: 0, model: null, hist: [], dirty: false, started: false,
      rivalCalls: Array(rivals.length).fill(null), rivalPending: Array(rivals.length).fill(null), readyAlerted: false, firstAlerted: false,
    } satisfies Contest;
  }).sort((a, b) => a.closeT - b.closeT || a.id.localeCompare(b.id));
  return {
    generationVersion: opts.generationVersion ?? 3, primary: { config, startDate: START_DATE, totalDelegates, needed: Math.floor(totalDelegates / 2) + 1 },
    seed: opts.seed, network: opts.network, assist: opts.assist, playMode: opts.playMode ?? 'turn', turnMinutes: opts.turnMinutes ?? 10,
    modes: { pres: true, sen: false, hou: false }, contests, rivals, senBase: { dHold: 0, rHold: 0, iHoldD: 0, iHoldR: 0, up: 0, vpParty: config.party },
    env: { year: 2028, archetype: 'Simulated primary season', headline: 'Follow the January–June nomination race. Calendar and delegate rules are simplified for this game.', nat: 0, houseDelta: 0, pollBias: 0, exitBias: 0, earlyShift: 0, approval: 50, incumbentParty: config.party, indep: null, topIssues: [], nationalPoll: { d: 0, r: 0, other: 0, generic: 0 } },
    endT: Math.max(...contests.map(contest => Math.max(...contest.units.flatMap(unit => unit.batches.map(batch => batch.t))))),
  };
}

/** Compare the projected leader with every rival; no two-party assumption or hidden final vote access. */
export function primaryModelFor(contest: Contest): ModelOut {
  const n = contest.cands.length;
  const reported = Math.max(1, contest.total);
  const observedPrior = Array(n).fill(0);
  for (const unit of contest.units) unit.prior.forEach((share, index) => observedPrior[index] += share * unit.total);
  const evidenceWeight = contest.total / (contest.total + 20000);
  const shifts = contest.votes.map((votes, index) => (votes / reported - observedPrior[index] / reported) * evidenceWeight);
  const projected = [...contest.votes];
  let remaining = 0, variance = 0;
  for (const unit of contest.units) {
    if (unit.done === unit.batches.length) continue;
    const rem = Math.max(unit.expected - unit.total, unit.expected * .02);
    remaining += rem;
    const shares = normalize(unit.prior.map((share, index) => share + shifts[index]));
    shares.forEach((share, index) => projected[index] += share * rem);
    variance += (rem * .08) ** 2;
  }
  const order = projected.map((_, index) => index).sort((a, b) => projected[b] - projected[a] || a - b);
  const a = order[0], b = order[1] ?? a;
  const sd = Math.max(1, Math.sqrt(variance + (remaining * .045) ** 2));
  let p: number;
  if (!remaining) {
    const tied = projected.filter(value => value === projected[a]).length;
    p = 1 / tied;
  } else {
    const loseBound = sum(order.slice(1).map(index => 1 - phi((projected[a] - projected[index]) / sd)));
    const evidence = Math.min(1, contest.total / Math.max(1, contest.total + remaining) / .1);
    p = 1 / n + (Math.max(0, 1 - loseBound) - 1 / n) * evidence;
  }
  return { a, b, winner: a, projMargin: projected[a] - projected[b], projTotal: contest.total + remaining, sd, p: clamp(p, 0, 1), remaining, needs: null };
}

