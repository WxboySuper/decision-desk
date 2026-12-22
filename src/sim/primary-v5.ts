import counties from './counties.json';
import { FIRST_NAMES, LAST_NAMES, POLLSTERS, REGIONS, STATES, STATE_BY_ABBR } from './data';
import { generateScenario } from './generate';
import { generateCycleCalendar, type CalendarSlot } from './cycle-calendar';
import { generateDelegateRules, allocateDelegates, districtWeights, type DelegateRule, type PartyPools } from './cycle-rules';
import { initCampaign, stepCampaign, supportOffsets, pollOffsets, type CampaignEvent, type CampaignState, type NewsLevel } from './cycle-dynamics';
import { runConvention, type ConventionResult } from './cycle-convention';
import { generalSeedFor, type CycleHandoff, type NomineeProfile } from './cycle-handoff';
import { countyReportingParts } from './reporting';
import { clamp, hashSeed, makeRng } from './rng';
import type { Candidate, Contest, Scenario, SetupOptions, Unit } from './types';
import { generateDownBallotPrimaries } from './cycle-downballot';

type Party = 'D' | 'R';
type County = [string, string, number, number, number, string?, ([number | null, number | null, number | null, number | null] | null)?];
const COUNTY_DATA = counties as unknown as Record<string, County[]>;
const COLORS: Record<Party, string[]> = { D: ['#2da5ee', '#ee8b36', '#a77be9', '#36bea3', '#e3619e', '#d4b63f'], R: ['#e34d4d', '#4e9bca', '#a77be9', '#36bea3', '#e39a36', '#c3619e'] };
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const normalize = (values: number[]) => {
  const positive = values.map(value => Math.max(0, Number.isFinite(value) ? value : 0));
  const total = sum(positive);
  return total > 0 ? positive.map(value => value / total) : positive.map(() => 1 / Math.max(1, positive.length));
};
const softmax = (values: number[]) => {
  const maximum = Math.max(...values);
  return normalize(values.map(value => Math.exp(Math.max(-40, value - maximum))));
};
function apportion(total: number, weights: number[]): number[] {
  if (total <= 0 || !weights.length) return weights.map(() => 0);
  const raw = normalize(weights).map(share => share * total), result = raw.map(Math.floor);
  const order = raw.map((value, index) => ({ index, remainder: value - result[index] })).sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0, left = total - sum(result); i < left; i++) result[order[i % order.length].index]++;
  return result;
}
const stream = (root: string, label: string) => makeRng(hashSeed(`${root}:${label}`));
const partyName = (party: Party) => party === 'D' ? 'Democratic' : 'Republican';

export interface CycleSeasonOptions {
  seed: string;
  parties?: Party[];
  newsLevel?: NewsLevel;
  network: string;
  assist: SetupOptions['assist'];
  playMode?: SetupOptions['playMode'];
  turnMinutes?: number;
  aiRivalCount?: number;
  humanRivals?: string[];
  rosters?: Partial<Record<Party, string[]>>;
  startDate?: string;
  cycleYear?: number;
  labTruthSalt?: string;
  setup?: SetupOptions;
}

interface PriorProfile { base: number; ideology: number; urban: number; regions: Record<string, number>; early: number; electionDay: number; late: number; homeState: string; coalition: string }
interface TruthProfile { base: number; regions: Record<string, number>; early: number; electionDay: number; late: number; homeState: string }
interface BuiltContest { contest: Contest; countyVotes: number[][]; delegateResult: number[] }

function candidateName(rng: ReturnType<typeof stream>, used: Set<string>): string {
  for (let tries = 0; tries < 100; tries++) {
    const name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
    if (!used.has(name)) return name;
  }
  const name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)} ${used.size + 1}`;
  used.add(name);
  return name;
}

function makeRoster(seed: string, party: Party, truthRoot: string, fixedNames?: string[]): { candidates: Candidate[]; priors: PriorProfile[]; truths: TruthProfile[]; campaignTruths: TruthProfile[] } {
  const namesRng = stream(`${seed}:prior:5`, `roster:${party}`);
  const names = fixedNames ? [...fixedNames] : Array.from({ length: namesRng.int(3, 6) }, () => '');
  if (names.length < 2 || names.length > 6) throw new RangeError(`The ${party} roster must contain between 2 and 6 candidates`);
  const used = new Set<string>();
  const candidates: Candidate[] = [], priors: PriorProfile[] = [], truths: TruthProfile[] = [], campaignTruths: TruthProfile[] = [];
  names.forEach((provided, index) => {
    const name = provided.trim() || candidateName(namesRng, used);
    if (used.has(name)) throw new Error(`Candidate name appears more than once in ${party} roster: ${name}`);
    used.add(name);
    const prior = stream(`${seed}:prior:5`, `candidate:${party}:${index}`);
    const homeState = prior.pick(STATES.filter(state => state.abbr !== 'DC'));
    const regions = Object.fromEntries(REGIONS.map(region => [region, prior.normal(0, .23)]));
    const coalition = prior.pick(['labor', 'college-educated', 'rural', 'small-business', 'populist', 'suburban', 'progressive', 'traditionalist']);
    const priorProfile: PriorProfile = { base: prior.normal(0, .3), ideology: prior.range(-.85, .85), urban: prior.normal(0, .36), regions, early: prior.normal(0, .12), electionDay: prior.normal(0, .1), late: prior.normal(0, .14), homeState: homeState.abbr, coalition };
    const regionStrength = Object.fromEntries(REGIONS.map(region => [region, clamp(regions[region] / .5, -1, 1)]));
    candidates.push({ id: `cycle-${party}-${index}`, name, last: name.split(/\s+/).at(-1) ?? name, party, color: COLORS[party][index], primaryProfile: { homeState: homeState.abbr, coalition, regionStrength, urbanLean: clamp(priorProfile.urban, -1, 1) } });
    priors.push(priorProfile);
    const drawTruth = (root: string): TruthProfile => {
      const truth = stream(root, `candidate:${party}:${index}`);
      return { base: truth.normal(0, .26), regions: Object.fromEntries(REGIONS.map(region => [region, truth.normal(0, .24)])), early: priorProfile.early + truth.normal(0, .09), electionDay: priorProfile.electionDay + truth.normal(0, .09), late: priorProfile.late + truth.normal(0, .1), homeState: homeState.abbr };
    };
    truths.push(drawTruth(truthRoot));
    campaignTruths.push(drawTruth(`${seed}:truth:5`));
  });
  return { candidates, priors, truths, campaignTruths };
}

function makeUnits(args: {
  seed: string; truthRoot: string; slot: CalendarSlot; party: Party; rule: DelegateRule; candidates: Candidate[];
  priors: PriorProfile[]; truths: TruthProfile[]; campaign: CampaignState; clusterIndex: number; baseT: number; standingsOffsets: number[];
}): Unit[] {
  const { seed, truthRoot, slot, party, rule, candidates, priors, truths, campaign, clusterIndex, baseT, standingsOffsets } = args;
  const state = STATE_BY_ABBR[slot.state];
  const rows: County[] = state
    ? (COUNTY_DATA[state.abbr] ?? [[state.name, 'County', state.turnout * 1000, 0, 0] as County])
    : [[({ PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands', DA: 'Democrats Abroad' } as Record<string, string>)[slot.state] ?? slot.state, 'Territory', 180000, 0, 0] as County];
  const priorRoot = `${seed}:prior:5`, count = rows.length;
  const stateLean = state?.lean ?? 0, region = state?.region ?? 'PC';
  const partyShare = clamp(.5 + (party === 'D' ? 1 : -1) * stateLean / 200, .1, .9);
  const turnoutRng = stream(priorRoot, `turnout:${party}:${slot.state}`);
  const turnoutScale = slot.territory ? .16 : slot.format[party] === 'caucus' ? .23 : turnoutRng.range(.34, .5);
  const expectedTurnout = Math.max(400, Math.round((state?.turnout ?? 180) * 1000 * partyShare * turnoutScale));
  const rowWeights = rows.map((row, index) => {
    const history = row[6], margin = history?.[2] ?? stateLean;
    const share = clamp(.5 + (party === 'D' ? 1 : -1) * margin / 200, .05, .95);
    const urban = clamp(Math.log(Math.max(2500, row[2]) / 2500) / Math.log(2000000 / 2500), 0, 1);
    const votes = history?.[3] ?? row[2] * .45;
    return Math.max(1, votes * share * (.78 + .35 * urban) * Math.exp(stream(priorRoot, `electorate:${party}:${slot.state}:${index}`).normal(0, .08)));
  });
  const countyExpectations = apportion(expectedTurnout, rowWeights);
  const campaignOffsets = supportOffsets(campaign).map((value, index) => value + standingsOffsets[index]);
  return rows.map((row, index) => {
    const urban = clamp(Math.log(Math.max(2500, row[2]) / 2500) / Math.log(2000000 / 2500), 0, 1);
    const localIdeology = clamp((.5 - partyShare) * .9 + (.5 - urban) * .6, -.85, .85);
    const known = priors.map(candidate => candidate.base + (candidate.regions[region] ?? 0) + candidate.urban * (urban - .5) - .75 * (localIdeology - candidate.ideology) ** 2);
    const priorRng = stream(priorRoot, `unit:${party}:${slot.state}:${index}`);
    const expShare = slot.format[party] === 'caucus'
      ? [0.03, 0.92, 0.05] as [number, number, number]
      : [clamp((state?.count.earlyShare ?? .35) * .8 + priorRng.normal(0, .025) + (urban - .5) * .035, .08, .7), 0, clamp((state?.count.lateShare ?? .04) * .7 + priorRng.normal(0, .02), .03, .25)] as [number, number, number];
    if (slot.format[party] === 'primary') expShare[1] = Math.max(.05, 1 - expShare[0] - expShare[2]);
    const typeEffect = (candidateIndex: number, type: number) => type === 0 ? priors[candidateIndex].early : type === 1 ? priors[candidateIndex].electionDay : priors[candidateIndex].late;
    const truthTypeEffect = (candidateIndex: number, type: number) => type === 0 ? truths[candidateIndex].early : type === 1 ? truths[candidateIndex].electionDay : truths[candidateIndex].late;
    const priorByType = [0, 1, 2].map(type => softmax(known.map((value, candidate) => value + typeEffect(candidate, type))));
    const prior = normalize(priorByType.map((_, candidate) => sum(priorByType.map((shares, type) => shares[candidate] * expShare[type]))));
    const expected = Math.max(1, Math.round(countyExpectations[index] * priorRng.range(.94, 1.07)));
    const progress = clusterIndex / Math.max(1, 20);
    const truthRng = stream(truthRoot, `ballots:${party}:${slot.state}:${index}`);
    const dropoutDate = (candidate: number) => campaign.candidates[candidate].droppedOn;
    const baseTruth = known.map((value, candidateIndex) => {
      const priorCandidate = priors[candidateIndex], actual = truths[candidateIndex], droppedOn = dropoutDate(candidateIndex);
      const campaignBonus = campaignOffsets[candidateIndex];
      const supports = (candidateIndex: number, offset: number) => {
        const p = priors[candidateIndex], t = truths[candidateIndex], home = t.homeState === slot.state ? .6 : STATE_BY_ABBR[t.homeState]?.region === region ? .16 : 0;
        return known[candidateIndex] + t.base + (t.regions[region] ?? 0) + home + offset + p.regions[region] * .45;
      };
      if (droppedOn) {
        const elapsed = Math.max(0, Math.round((Date.parse(`${slot.date}T00:00:00Z`) - Date.parse(`${droppedOn}T00:00:00Z`)) / 86400000));
        return elapsed <= 1 ? supports(candidateIndex, -4.5 - elapsed * 1.5) : -40;
      }
      return value + actual.base + (actual.regions[region] ?? 0) + (actual.homeState === slot.state ? .6 : STATE_BY_ABBR[actual.homeState]?.region === region ? .16 : 0) + campaignBonus + (priors[candidateIndex].regions[region] ?? 0) * .45 + progress * .08;
    });
    // Polls depend only on stream A and the campaign's public shifts, never on generated votes.
    const initialTruth = softmax(baseTruth.map(value => value + truthRng.normal(0, .09)));
    let shares = initialTruth;
    if (slot.format[party] === 'caucus' && party === 'D') {
      const firstAlignment = apportion(expected, initialTruth);
      const firstTotal = Math.max(1, sum(firstAlignment));
      const eligible = firstAlignment.map((votes, candidate) => votes / firstTotal >= rule.threshold ? candidate : -1).filter(candidate => candidate >= 0);
      if (eligible.length > 0 && eligible.length < candidates.length) {
        const viableWeights = initialTruth.map((value, candidate) => eligible.includes(candidate) ? value : 0);
        shares = normalize(viableWeights);
      }
    }
    const countProfile = state?.count ?? { first: 25, bulk: 120, tail: 900, earlyShare: .35, lateShare: .04, mailFirstProb: .5 };
    const priorProfile = { ...countProfile, earlyShare: expShare[0], lateShare: expShare[2] };
    const scheduleRng = stream(truthRoot, `schedule:${party}:${slot.state}:${index}`);
    const parts = slot.format[party] === 'caucus'
      ? Array.from({ length: scheduleRng.int(2, 3) }, (_, part) => ({ type: 1 as const, fraction: 0, time: [scheduleRng.range(90, 360), scheduleRng.range(420, 1800), scheduleRng.range(1800, 4200)][part] })).sort((a, b) => a.time - b.time)
      : countyReportingParts(priorProfile, urban, state?.central, index, scheduleRng).map(part => ({ ...part, time: part.time * scheduleRng.range(.7, 1.3) }));
    const amounts = apportion(Math.max(1, Math.round(expected * truthRng.range(.88, 1.12))), parts.map(part => part.fraction));
    const batches = parts.map((part, batchIndex) => {
      let finalShares = shares;
      if (slot.format[party] === 'caucus' && party === 'D') finalShares = shares;
      const typeIndex = part.type;
      const voteShares = softmax(finalShares.map((value, candidate) => Math.log(Math.max(.0001, value)) + truthTypeEffect(candidate, typeIndex) + truthRng.normal(0, .09)));
      return { t: baseT + Math.round(part.time), type: part.type as 0 | 1 | 2, votes: apportion(amounts[batchIndex], voteShares) };
    }).sort((a, b) => a.t - b.t);
    const unit: Unit = {
      name: row[0], ...(row[5] ? { fips: row[5] } : {}), expected, plannedBatchCount: batches.length,
      expShare, prior, urban, batches,
      primary: { version: 4, electorate: { urban, partyShare }, priorByType },
      rep: Array(candidates.length).fill(0), repT: Array.from({ length: 3 }, () => Array(candidates.length).fill(0)), done: 0, total: 0,
    };
    // Keep the public profile available for county maps and future rollups.
    if (row[6]) unit.history = [row[6][0], row[6][1], row[6][2]];
    return unit;
  });
}

function buildContest(seed: string, truthRoot: string, slot: CalendarSlot, party: Party, rule: DelegateRule, profiles: ReturnType<typeof makeRoster>, campaign: CampaignState, clusterIndex: number, startDate: string, standingsOffsets: number[], rivalCount: number): BuiltContest {
  const dayOffset = Math.round((Date.parse(`${slot.date}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / 60000);
  const closeOffset = slot.territory ? 120 : ((STATE_BY_ABBR[slot.state]?.close ?? 20) - 18) * 60;
  const closeT = dayOffset + closeOffset;
  const units = makeUnits({ seed, truthRoot, slot, party, rule, candidates: profiles.candidates, priors: profiles.priors, truths: profiles.truths, campaign, clusterIndex, baseT: closeT, standingsOffsets });
  const count = profiles.candidates.length;
  const finalVotes = Array(count).fill(0);
  const priorVotes = Array(count).fill(0);
  for (const unit of units) {
    for (const batch of unit.batches) batch.votes.forEach((value, candidate) => { finalVotes[candidate] += value; });
    unit.prior.forEach((value, candidate) => { priorVotes[candidate] += value * unit.expected; });
  }
  const priorState = normalize(priorVotes);
  const pollsRng = stream(`${seed}:prior:5`, `polls:${party}:${slot.state}`);
  const polls = Array.from({ length: pollsRng.int(2, 6) }, (_, index) => {
    const n = pollsRng.int(450, 1800), daysOut = pollsRng.int(1, 24);
    const shares = softmax(priorState.map((value, candidate) => Math.log(Math.max(.0001, value)) + (pollOffsets(campaign)[candidate] + standingsOffsets[candidate]) * .55 + pollsRng.normal(0, .055)));
    return { pollster: POLLSTERS[index], daysOut, n, pop: 'LV' as const, shares, undecided: pollsRng.range(.04, .2) };
  });
  const pollWeights = polls.map(poll => Math.sqrt(poll.n) / (1 + poll.daysOut * .06));
  const pollAvg = normalize(priorState.map((_, candidate) => sum(polls.map((poll, index) => poll.shares[candidate] * pollWeights[index])) / sum(pollWeights)));
  const preExpect = normalize(priorState.map((value, candidate) => value * .35 + pollAvg[candidate] * .65));
  const sorted = [...preExpect].sort((a, b) => b - a), lead = (sorted[0] - sorted[1]) * 100;
  const weights = districtWeights(slot.state);
  const districtResult = allocateDelegates(rule, units.map(unit => unit.batches.reduce((votes, batch) => votes.map((value, candidate) => value + batch.votes[candidate]), Array(count).fill(0))), weights);
  const contest: Contest = {
    id: `PRIMARY-${party}-${slot.state}`, kind: 'PRES', state: slot.state, stateName: STATE_BY_ABBR[slot.state]?.name ?? slot.state,
    label: slot.state, title: `${STATE_BY_ABBR[slot.state]?.name ?? slot.state} ${partyName(party)} presidential ${slot.format[party]}`,
    ev: 0, closeT, cands: profiles.candidates.map(candidate => ({ ...candidate })), units,
    unitWord: slot.format[party] === 'caucus' ? 'precincts' : 'counties',
    primary: { version: 5, date: slot.date, delegates: rule.statewide + rule.districts.reduce((total, district) => total + district.delegates, 0) + rule.bonus + rule.unpledged, allocation: rule.allocation === 'winner-take-all' ? 'winner-take-all' : 'proportional', threshold: rule.threshold, cycle: { party, format: slot.format[party], territory: slot.territory, rule, districtWeights: weights, cluster: slot.cluster } },
    finalVotes, winner: finalVotes.indexOf(Math.max(...finalVotes)), priorState, shiftHat: [0, 0, 0], preSd: .075,
    polls, pollAvg, exit: null, rating: lead < 3 ? 'Toss-up' : lead < 7 ? 'Lean' : lead < 15 ? 'Likely' : 'Safe',
    ratingParty: party, preExpect, weight: 40, open: false, incumbentParty: null,
    votes: Array(count).fill(0), total: 0, unitsStarted: 0, unitsDone: 0, pctIn: 0, model: null, hist: [], dirty: false, started: false,
    rivalCalls: Array(rivalCount).fill(null), rivalPending: Array(rivalCount).fill(null), readyAlerted: false, firstAlerted: false,
  };
  return { contest, countyVotes: units.map(unit => unit.batches.reduce((votes, batch) => votes.map((value, candidate) => value + batch.votes[candidate]), Array(count).fill(0))), delegateResult: districtResult.total };
}

function nomineeProfile(party: Party, candidates: Candidate[], active: boolean[], delegates: number[], pool: PartyPools, momentum: number[]): NomineeProfile {
  const eligible = candidates.map((_, index) => index).filter(index => active[index]);
  const nominee = eligible.sort((a, b) => delegates[b] - delegates[a] || a - b)[0] ?? 0;
  const candidate = candidates[nominee], profile = candidate.primaryProfile!;
  const regionStrength = Object.fromEntries(REGIONS.map(region => [region, profile.regionStrength?.[region] ?? 0]));
  return {
    name: candidate.name, party, color: candidate.color, homeState: profile.homeState, coalition: profile.coalition,
    regionStrength, urbanLean: profile.urbanLean ?? 0, momentum: momentum[nominee] ?? 0,
    delegateShare: (delegates[nominee] ?? 0) / Math.max(1, pool.pledged), bruising: clamp((candidates.length - eligible.length) / Math.max(1, candidates.length - 1), 0, 1),
  };
}

export function generateCycleSeason(opts: CycleSeasonOptions): Scenario {
  const parties: Party[] = [...new Set<Party>(opts.parties ?? ['D', 'R'])];
  if (!parties.length || parties.some(party => party !== 'D' && party !== 'R')) throw new Error('Cycle season needs at least one major party');
  const cycleYear = opts.cycleYear ?? 2028, startDate = opts.startDate ?? `${cycleYear}-01-15`;
  const calendar = generateCycleCalendar(opts.seed, { cycleYear, startDate });
  const setup: SetupOptions = {
    seed: opts.seed, generationVersion: 4, network: opts.network, assist: opts.assist,
    playMode: opts.playMode ?? 'turn', turnMinutes: opts.turnMinutes ?? 10,
    aiRivalCount: opts.aiRivalCount, humanRivals: opts.humanRivals,
    modes: { pres: false, sen: false, hou: false },
  };
  const base = generateScenario(setup);
  const downBallot = generateDownBallotPrimaries({ seed: opts.seed, truthSalt: opts.labTruthSalt, startDate, parties, modes: opts.setup?.modes ?? { pres: true, sen: false, hou: false }, calendar, setup: opts.setup ?? { ...setup, modes: { pres: true, sen: false, hou: false } } });
  const pools = {} as Record<Party, PartyPools>;
  const rules = {} as Record<Party, DelegateRule[]>;
  const rosterSets = {} as Record<Party, ReturnType<typeof makeRoster>>;
  const truthRoot = `${opts.seed}:truth:5${opts.labTruthSalt === undefined ? '' : `:${opts.labTruthSalt}`}`;
  for (const party of ['D', 'R'] as const) {
    const generatedRules = generateDelegateRules(opts.seed, calendar, party);
    pools[party] = generatedRules.pools;
    rules[party] = generatedRules.rules;
    rosterSets[party] = makeRoster(opts.seed, party, truthRoot, opts.rosters?.[party]);
  }
  const campaigns = { D: initCampaign(opts.seed, 'D', rosterSets.D.candidates.length), R: initCampaign(opts.seed, 'R', rosterSets.R.candidates.length) };
  const contests: Contest[] = [];
  const totals = { D: Array(rosterSets.D.candidates.length).fill(0) as number[], R: Array(rosterSets.R.candidates.length).fill(0) as number[] };
  const campaignStandings = { D: Array(rosterSets.D.candidates.length).fill(0) as number[], R: Array(rosterSets.R.candidates.length).fill(0) as number[] };
  const stateDelegates: Record<Party, { state: string; delegates: number[] }[]> = { D: [], R: [] };
  const events: CampaignEvent[] = [];
  const orderedClusters = [...new Set(calendar.slots.map(slot => slot.cluster))].sort((a, b) => a - b);
  for (const clusterIndex of orderedClusters) {
    const clusterSlots = calendar.slots.filter(slot => slot.cluster === clusterIndex);
    for (const party of parties) {
      const allocatedSoFar = sum(campaignStandings[party]);
      const settling = clamp(allocatedSoFar / Math.max(1, pools[party].pledged * .22), 0, 1);
      const evenShare = 1 / rosterSets[party].candidates.length;
      const standingsOffsets = campaignStandings[party].map(value => settling * clamp((value / Math.max(1, allocatedSoFar) - evenShare) * 9, -2.2, 3.5));
      const built: BuiltContest[] = [];
      const campaignBuilt: BuiltContest[] = [];
      for (const slot of clusterSlots) {
        const rule = rules[party].find(entry => entry.state === slot.state)!;
        built.push(buildContest(opts.seed, truthRoot, slot, party, rule, rosterSets[party], campaigns[party], clusterIndex, startDate, standingsOffsets, base.rivals.length));
        campaignBuilt.push(truthRoot === `${opts.seed}:truth:5`
          ? built[built.length - 1]
          : buildContest(opts.seed, `${opts.seed}:truth:5`, slot, party, rule, { ...rosterSets[party], truths: rosterSets[party].campaignTruths }, campaigns[party], clusterIndex, startDate, standingsOffsets, base.rivals.length));
      }
      const campaignVotes = Array(rosterSets[party].candidates.length).fill(0) as number[];
      const campaignDelegates = Array(rosterSets[party].candidates.length).fill(0) as number[];
      let campaignTotal = 0;
      for (let entryIndex = 0; entryIndex < built.length; entryIndex++) {
        const entry = built[entryIndex], campaignEntry = campaignBuilt[entryIndex];
        contests.push(entry.contest);
        entry.delegateResult.forEach((value, candidate) => { totals[party][candidate] += value; });
        stateDelegates[party].push({ state: entry.contest.state, delegates: [...entry.delegateResult] });
        campaignEntry.countyVotes.flat().forEach((value, candidate) => { campaignVotes[candidate] += value; campaignTotal += value; });
        campaignEntry.delegateResult.forEach((value, candidate) => { campaignDelegates[candidate] += value; campaignStandings[party][candidate] += value; });
      }
      const remaining = Math.max(0, pools[party].pledged - sum(campaignStandings[party]));
      const result = stepCampaign(opts.seed, campaigns[party], {
        clusterIndex, date: clusterSlots[0].date, names: rosterSets[party].candidates.map(candidate => candidate.name),
        results: { sharePct: campaignVotes.map(value => campaignTotal ? value * 100 / campaignTotal : 0), wins: [], delegates: campaignDelegates },
        standings: { delegates: campaignStandings[party], needed: pools[party].needed, remaining },
      });
      campaigns[party] = result.state;
      const secured = campaignStandings[party].findIndex(value => value >= pools[party].needed);
      if (secured >= 0) {
        campaigns[party].candidates[secured].active = true;
        delete campaigns[party].candidates[secured].droppedOn;
      }
      events.push(...result.events);
    }
  }
  const conventions = {} as Record<Party, ConventionResult>;
  for (const party of ['D', 'R'] as const) {
    const chosen = parties.includes(party);
    const active = campaigns[party].candidates.map(candidate => candidate.active);
    const conventionDelegates = chosen ? totals[party] : [pools[party].needed, ...Array(rosterSets[party].candidates.length - 1).fill(0)];
    conventions[party] = runConvention({
      seed: opts.seed, party, names: rosterSets[party].candidates.map(candidate => candidate.name), allocated: conventionDelegates,
      active: chosen ? active : active.map((_, index) => index === 0), unpledged: pools[party].unpledged, needed: pools[party].needed,
      delegatesByState: stateDelegates[party], endorsedTo: campaigns[party].candidates.map(candidate => candidate.endorsedTo),
      homeStates: rosterSets[party].candidates.map(candidate => candidate.primaryProfile?.homeState ?? 'Iowa'), date: `${cycleYear} Convention`,
    });
  }
  const handoff = { seed: opts.seed, nominees: {} as CycleHandoff['nominees'], vps: {} as CycleHandoff['vps'] } as CycleHandoff;
  for (const party of ['D', 'R'] as const) {
    const nominee = nomineeProfile(party, rosterSets[party].candidates, campaigns[party].candidates.map(candidate => candidate.active), totals[party], pools[party], campaigns[party].candidates.map(candidate => candidate.momentum));
    const conventionNominee = rosterSets[party].candidates[conventions[party].nominee];
    nominee.name = conventionNominee?.name ?? nominee.name;
    handoff.nominees[party] = nominee;
    handoff.vps[party] = { name: conventions[party].vp.name, homeState: conventions[party].vp.homeState, effect: conventions[party].vp.effect };
  }
  handoff.downBallot = downBallot.nominees;
  const allEvents = events.sort((a, b) => a.date.localeCompare(b.date) || a.party.localeCompare(b.party) || a.candidate - b.candidate || a.kind.localeCompare(b.kind));
  contests.push(...downBallot.contests);
  const sortedContests = contests.sort((a, b) => a.closeT - b.closeT || a.id.localeCompare(b.id));
  const maxBatch = sortedContests.reduce((maximum, contest) => contest.units.reduce((contestMaximum, unit) => unit.batches.reduce((unitMaximum, batch) => Math.max(unitMaximum, batch.t), contestMaximum), maximum), 0);
  const primaryParty = parties[0];
  const cycleScenario: Scenario = {
    ...base, generationVersion: 4,
    primary: { config: { version: 3, party: primaryParty, candidates: rosterSets[primaryParty].candidates.map(candidate => candidate.name) }, startDate: `${startDate}T18:00:00.000Z`, totalDelegates: pools[primaryParty].pledged, needed: pools[primaryParty].needed },
    contests: sortedContests, modes: { pres: true, sen: opts.setup?.modes.sen ?? false, hou: opts.setup?.modes.hou ?? false, gov: opts.setup?.modes.gov ?? false },
    env: { ...base.env, year: cycleYear, archetype: 'Simulated election cycle', headline: 'Candidate coalitions and campaign results shift across a seeded primary calendar.' },
    endT: maxBatch + 1, cycleSeason: {
      version: 1, seed: opts.seed, parties, calendar, pools,
      rosters: { D: rosterSets.D.candidates, R: rosterSets.R.candidates }, events: allEvents,
      newsLevel: opts.newsLevel ?? 'normal', conventions, handoff, generalSeed: generalSeedFor(opts.seed), downBallot,
    },
  };
  return cycleScenario;
}
