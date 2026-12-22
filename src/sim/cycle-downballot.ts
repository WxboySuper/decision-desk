import { FIRST_NAMES, LAST_NAMES, POLLSTERS, STATE_BY_ABBR } from './data';
import { generateCycleCalendar } from './cycle-calendar';
import { PRIMARY_COLORS } from './primary-colors';
import { generateScenario } from './generate';
import { hashSeed, makeRng } from './rng';
import type { Candidate, Contest, Kind, Scenario, SetupOptions } from './types';

type CycleParty = 'D' | 'R';
const partyLabel = (party: CycleParty) => party === 'D' ? 'Democratic' : 'Republican';
const stream = (seed: string, kind: string, state: string, party: string, contestId = '') => makeRng(hashSeed(`cycle:downballot:${seed}:${kind}:${state}:${contestId}:${party}`));

export function seededDownBallotFieldSize(seed: string, kind: 'SEN' | 'GOV' | 'HOU', state: string, party: CycleParty, hasIncumbent: boolean, contestId = ''): number {
  const rng = stream(seed, kind, state, `${party}:field`, contestId);
  return hasIncumbent ? (rng.chance(.85) ? 1 : 2) : rng.int(2, 5);
}

export function downBallotScoreWeight(contest: Pick<Contest, 'kind' | 'primary'>): number {
  if (!contest.primary?.downBallot) return 1;
  return contest.kind === 'HOU' ? 0.25 : 0.5;
}

export interface DownBallotNominees {
  [generalContestId: string]: Partial<Record<CycleParty, string>>;
}
export interface DownBallotPrimaries {
  contests: Contest[];
  autoNominees: Record<string, Partial<Record<CycleParty, string>>>;
  nominees: DownBallotNominees;
}

export function listDownBallotPrimaries(source: Pick<Scenario, 'contests'>, filters: { party?: CycleParty; kind?: 'SEN' | 'GOV' | 'HOU' } = {}): Contest[] {
  return source.contests.filter(contest => contest.primary?.downBallot && (!filters.party || contest.primary.downBallotParty === filters.party) && (!filters.kind || contest.kind === filters.kind));
}

export function resolveDownBallotNominees(contests: readonly Contest[], autoNominees: DownBallotPrimaries['autoNominees']): DownBallotNominees {
  const result: DownBallotNominees = structuredClone(autoNominees);
  for (const contest of contests) {
    if (!contest.primary?.downBallot) continue;
    const generalContestId = contest.primary.downBallotContestId ?? contest.id.replace(/^CYCLE-PRIMARY-/, '').replace(/-(D|R)$/, '');
    const party = contest.primary.downBallotParty ?? contest.cands[contest.winner]?.party;
    if (party !== 'D' && party !== 'R') continue;
    (result[generalContestId] ??= {})[party] = contest.cands[contest.winner].name;
  }
  return result;
}

function uniqueName(rng: ReturnType<typeof stream>, used: Set<string>): string {
  for (let i = 0; i < 100; i++) {
    const name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
    if (!used.has(name.toLocaleLowerCase('en-US'))) { used.add(name.toLocaleLowerCase('en-US')); return name; }
  }
  const name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)} ${used.size + 1}`;
  used.add(name.toLocaleLowerCase('en-US'));
  return name;
}

function makeContest(args: { seed: string; truthSalt?: string; source: Contest; party: CycleParty; date: string; cycleStart: string; rivalCount: number; existingNames: Set<string>; open: boolean }): Contest | null {
  const { seed, truthSalt, source, party, date, cycleStart, rivalCount, existingNames, open } = args;
  const kind = source.kind as 'SEN' | 'GOV' | 'HOU';
  const rng = stream(seed, kind, source.state, `${party}:names`, source.id);
  const incumbent = !open ? source.cands.find(candidate => candidate.party === party && candidate.incumbent) : undefined;
  const count = seededDownBallotFieldSize(seed, kind, source.state, party, !!incumbent, source.id);
  const cands: Candidate[] = [];
  if (incumbent) cands.push({ id: `cycle-downballot-${party}-${source.id}-incumbent`, name: incumbent.name, last: incumbent.name.split(/\s+/).at(-1) ?? incumbent.name, party, incumbent: true });
  while (cands.length < count) {
    const name = uniqueName(rng, existingNames);
    cands.push({ id: `cycle-downballot-${party}-${source.id}-${cands.length}`, name, last: name.split(/\s+/).at(-1) ?? name, party });
  }
  // Each candidate gets a primary colour, as presidential fields do (display only; no random draws).
  cands.forEach((candidate, index) => { candidate.color = PRIMARY_COLORS[index % PRIMARY_COLORS.length]; });
  // The field draw is independent of the public desk inputs and truth draws.
  const candidates = cands.map(candidate => ({ ...candidate }));
  const state = STATE_BY_ABBR[source.state];
  const dayOffset = (Date.parse(`${date}T00:00:00.000Z`) - Date.parse(`${cycleStart}T00:00:00.000Z`)) / 60000;
  const closeT = dayOffset + ((state?.close ?? 20) - 18) * 60;
  const units = source.units.map((sourceUnit, ui) => {
    const publicRng = stream(seed, kind, source.state, `${party}:public:${ui}`, source.id);
    const truthRng = stream(seed, kind, source.state, `${party}:truth:${truthSalt ?? ''}:${ui}`, source.id);
    const expected = Math.max(100, Math.round(sourceUnit.expected * .12 * publicRng.range(.88, 1.13)));
    const raw = candidates.map(() => publicRng.range(.7, 1.3));
    const total = raw.reduce((a, b) => a + b, 0);
    const prior = raw.map(value => value / total);
    const truthRaw = candidates.map((_, i) => Math.exp(Math.log(Math.max(.01, prior[i])) + truthRng.normal(0, .24)));
    const truthTotal = truthRaw.reduce((a, b) => a + b, 0);
    const truth = truthRaw.map(value => value / truthTotal);
    const parts = [.34, .51, .15];
    let remaining = expected;
    const batches = parts.map((fraction, bi) => {
      const votesTotal = bi === parts.length - 1 ? remaining : Math.round(expected * fraction);
      remaining -= votesTotal;
      const rawVotes = truth.map(value => value * Math.exp(truthRng.normal(0, bi === 0 ? .18 : .08)));
      const denominator = rawVotes.reduce((a, b) => a + b, 0);
      const votes = rawVotes.map(value => Math.floor(votesTotal * value / denominator));
      let left = votesTotal - votes.reduce((a, b) => a + b, 0);
      for (let i = 0; left > 0; i++, left--) votes[i % votes.length]++;
      return { t: closeT + [35, 180, 540][bi] + Math.round(publicRng.range(0, 75)), type: ([0, 1, 2] as const)[bi], votes };
    }).sort((a, b) => a.t - b.t);
    return { name: sourceUnit.name, ...(sourceUnit.fips ? { fips: sourceUnit.fips } : {}), expected, expShare: [0.34, 0.51, 0.15] as [number, number, number], prior, urban: sourceUnit.urban, batches, rep: Array(candidates.length).fill(0), repT: Array.from({ length: 3 }, () => Array(candidates.length).fill(0)), done: 0, total: 0 };
  });
  const finalVotes = Array(candidates.length).fill(0) as number[];
  for (const unit of units) for (const batch of unit.batches) batch.votes.forEach((votes, i) => { finalVotes[i] += votes; });
  const expectedTotal = units.reduce((sum, unit) => sum + unit.expected, 0);
  const priorState = candidates.map((_, i) => units.reduce((sum, unit) => sum + unit.expected * unit.prior[i], 0) / Math.max(1, expectedTotal));
  const pollRng = stream(seed, kind, source.state, `${party}:polls`, source.id);
  const polls = Array.from({ length: 3 }, (_, i) => ({ pollster: POLLSTERS[i], daysOut: pollRng.int(2, 18), n: pollRng.int(400, 1500), pop: 'LV' as const, shares: priorState.map(value => Math.max(.01, value + pollRng.normal(0, .025))), undecided: pollRng.range(.04, .18) }));
  const pollAvg = candidates.map((_, i) => polls.reduce((sum, poll) => sum + poll.shares[i], 0) / polls.length);
  const candsForParty = candidates;
  const id = `CYCLE-PRIMARY-${source.id}-${party}`;
  return {
    id, kind, state: source.state, stateName: source.stateName, label: source.label,
    title: `${kind === 'HOU' ? source.label : source.stateName} — ${kind === 'SEN' ? 'Senate' : kind === 'GOV' ? 'Governor' : 'House'} ${partyLabel(party)} Primary`,
    ev: 0, closeT, cands: candsForParty, units, unitWord: kind === 'HOU' ? 'county parts' : 'counties',
    primary: { version: 5, date, delegates: 0, allocation: 'proportional', threshold: 0, downBallot: true, downBallotParty: party, downBallotContestId: source.id },
    finalVotes, winner: finalVotes.indexOf(Math.max(...finalVotes)), priorState, shiftHat: [0, 0, 0], preSd: .07,
    polls, pollAvg, exit: null, rating: 'Toss-up', ratingParty: party, preExpect: [...pollAvg], weight: 40, open, incumbentParty: source.incumbentParty,
    votes: Array(candidates.length).fill(0), total: 0, unitsStarted: 0, unitsDone: 0, pctIn: 0, model: null, hist: [], dirty: false, started: false,
    rivalCalls: Array(rivalCount).fill(null), rivalPending: Array(rivalCount).fill(null), readyAlerted: false, firstAlerted: false,
  };
}

export function generateDownBallotPrimaries(opts: {
  seed: string; truthSalt?: string; startDate?: string; parties: CycleParty[]; modes: SetupOptions['modes']; calendar?: ReturnType<typeof generateCycleCalendar>;
  setup: SetupOptions;
}): DownBallotPrimaries {
  if (!opts.modes.sen && !opts.modes.gov && !opts.modes.hou) return { contests: [], autoNominees: {}, nominees: {} };
  const calendar = opts.calendar ?? generateCycleCalendar(opts.seed);
  const generalSetup: SetupOptions = { ...opts.setup, cycle: undefined, primary: undefined, seed: `${opts.seed}::general`, generationVersion: 5, houseGeographyVersion: opts.setup.houseGeographyVersion ?? 2, modes: { ...opts.modes, pres: true } };
  const skeleton = generateScenario(generalSetup);
  const enabled = new Set<Kind>([
    ...(opts.modes.sen ? ['SEN' as const] : []), ...(opts.modes.gov ? ['GOV' as const] : []), ...(opts.modes.hou ? ['HOU' as const] : []),
  ]);
  const slots = new Map(calendar.slots.map(slot => [slot.state, slot]));
  const existingNames = new Set(skeleton.contests.flatMap(contest => contest.cands.map(candidate => candidate.name.toLocaleLowerCase('en-US'))));
  const contests: Contest[] = [];
  const autoNominees: DownBallotPrimaries['autoNominees'] = {};
  for (const source of skeleton.contests) {
    if (!enabled.has(source.kind) || !['SEN', 'GOV', 'HOU'].includes(source.kind)) continue;
    const slot = slots.get(source.state);
    if (!slot) continue;
    const generalId = source.id;
    const auto: Partial<Record<CycleParty, string>> = {};
    for (const party of ['D', 'R'] as const) {
      if (!opts.parties.includes(party)) {
        const candidate = source.cands.find(entry => entry.party === party);
        if (candidate) auto[party] = candidate.name;
        continue;
      }
      const contest = makeContest({ seed: opts.seed, truthSalt: opts.truthSalt, source, party, date: slot.date, cycleStart: opts.startDate ?? `${calendar.cycleYear}-01-15`, rivalCount: skeleton.rivals.length, existingNames: new Set(existingNames), open: source.open });
      if (!contest) continue;
      // An unopposed candidate is the nominee without a contest on the board.
      if (contest.cands.length === 1) { auto[party] = contest.cands[0].name; continue; }
      contests.push(contest);
    }
    autoNominees[generalId] = auto;
  }
  const nominees = resolveDownBallotNominees(contests, autoNominees);
  return { contests: contests.sort((a, b) => a.closeT - b.closeT || a.id.localeCompare(b.id)), autoNominees, nominees };
}
