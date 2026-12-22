import { clamp, hashSeed, makeRng } from './rng';

export type NewsLevel = 'minimal' | 'normal' | 'rich';

export interface CandidateCampaign {
  active: boolean;
  momentum: number;
  endorsed: number;
  pollShift: number;
  money: number;
  droppedOn?: string;
  endorsedTo?: number;
}

export interface CampaignState {
  party: 'D' | 'R';
  candidates: CandidateCampaign[];
}

export interface CampaignEvent {
  date: string;
  party: 'D' | 'R';
  kind: 'dropout' | 'endorsement' | 'momentum' | 'poll-shift' | 'debate' | 'scandal';
  candidate: number;
  target?: number;
  text: string;
  core: boolean;
}

const rng = (seed: string, party: 'D' | 'R', label: string) =>
  makeRng(hashSeed(`cycle:dynamics:${seed}:${party}:${label}`));
const clampMomentum = (value: number) => clamp(value, -.6, .6);

export function initCampaign(seed: string, party: 'D' | 'R', roster: number): CampaignState {
  if (!Number.isInteger(roster) || roster < 2 || roster > 6) throw new RangeError('roster must be an integer from 2 to 6');
  return {
    party,
    candidates: Array.from({ length: roster }, (_, candidate) => {
      const random = rng(seed, party, `start:${candidate}`);
      return { active: true, momentum: random.range(-.08, .08), endorsed: 0, pollShift: 0, money: random.range(.52, .98) };
    }),
  };
}

export function supportOffsets(state: CampaignState): number[] {
  return state.candidates.map(candidate => candidate.active
    ? candidate.momentum + Math.min(.3, candidate.endorsed * .045)
    : -Infinity);
}

export function pollOffsets(state: CampaignState): number[] {
  return state.candidates.map((candidate, index) => candidate.active
    ? supportOffsets(state)[index] + candidate.pollShift
    : -Infinity);
}

export function visibleEvents(events: CampaignEvent[], level: NewsLevel): CampaignEvent[] {
  if (level === 'rich') return events.slice();
  if (level === 'normal') return events.filter(event => event.core);
  const dropouts = events.filter(event => event.kind === 'dropout');
  const dropoutEndorsements = events.filter(event => event.kind === 'endorsement' &&
    event.candidate !== event.target && dropouts.some(dropout => dropout.candidate === event.candidate));
  return [...dropouts, ...dropoutEndorsements].sort((a, b) => a.date.localeCompare(b.date) || a.candidate - b.candidate);
}

type StepContext = {
  clusterIndex: number;
  date: string;
  names: string[];
  results: { sharePct: number[]; wins: number[]; delegates: number[] };
  standings: { delegates: number[]; needed: number; remaining: number };
};

export function stepCampaign(seed: string, state: CampaignState, ctx: StepContext): { state: CampaignState; events: CampaignEvent[] } {
  const next: CampaignState = { party: state.party, candidates: state.candidates.map(candidate => ({ ...candidate })) };
  const events: CampaignEvent[] = [];
  const active = next.candidates.map((candidate, index) => candidate.active ? index : -1).filter(index => index >= 0);
  if (!active.length) return { state: next, events };
  const allocated = ctx.standings.delegates.reduce((total, value) => total + Math.max(0, value), 0);
  const totalDelegates = allocated + ctx.standings.remaining;
  const leader = active.slice().sort((a, b) =>
    (ctx.standings.delegates[b] ?? 0) - (ctx.standings.delegates[a] ?? 0))[0];
  const leaderCount = ctx.standings.delegates[leader] ?? 0;
  const leaderShareAllocated = allocated > 0 ? leaderCount / allocated : 0;
  const clinched = leaderCount >= ctx.standings.needed;
  const early = totalDelegates > 0 && allocated / totalDelegates < .4;
  const ranked = active.slice().sort((a, b) => (ctx.results.sharePct[b] ?? 0) - (ctx.results.sharePct[a] ?? 0));
  const rank = new Map(ranked.map((candidate, position) => [candidate, position]));
  const priorRanked = active.slice().sort((a, b) =>
    (ctx.standings.delegates[b] ?? 0) - (ctx.standings.delegates[a] ?? 0));
  const priorRank = new Map(priorRanked.map((candidate, position) => [candidate, position]));
  const expectationWeights = active.map(index => Math.exp(clamp(next.candidates[index].momentum + next.candidates[index].endorsed * .045, -1.5, 1.5)));
  const weightTotal = expectationWeights.reduce((sum, value) => sum + value, 0);
  const expectations = new Map(active.map((index, position) => [index, 100 * expectationWeights[position] / Math.max(.001, weightTotal)]));

  for (const candidate of active) {
    const campaign = next.candidates[candidate];
    const activeNow = next.candidates.reduce((count, item) => count + Number(item.active), 0);
    const random = rng(seed, state.party, `cluster:${ctx.clusterIndex}:candidate:${candidate}`);
    const share = Math.max(0, ctx.results.sharePct[candidate] ?? 0);
    const expected = expectations.get(candidate) ?? 100 / active.length;
    const resultSurprise = clamp((share - expected) / Math.max(8, expected), -1.5, 1.5);
    const position = rank.get(candidate) ?? active.length - 1;
    const priorPosition = priorRank.get(candidate) ?? position;
    const rankSignal = active.length < 2 ? 0 : (
      ((active.length - 1 - position) / (active.length - 1) - .5) * .11 +
      ((active.length - 1 - priorPosition) / (active.length - 1) - .5) * .05
    );
    const momentumBefore = campaign.momentum;
    campaign.momentum = clampMomentum(campaign.momentum * .76 + resultSurprise * .17 + rankSignal);
    campaign.pollShift = clamp(campaign.pollShift * .48 + resultSurprise * .055 + random.range(-.012, .012), -.18, .18);
    campaign.money = clamp(campaign.money - random.range(.035, .095) - share / 100 * .018, 0, 1);

    if (Math.abs(campaign.momentum - momentumBefore) >= .045) {
      events.push({ date: ctx.date, party: state.party, kind: 'momentum', candidate,
        text: `${ctx.names[candidate] ?? `Candidate ${candidate + 1}`} ${campaign.momentum > momentumBefore ? 'gains' : 'loses'} momentum after the results.`, core: true });
    }
    if (Math.abs(campaign.pollShift) >= .045) {
      events.push({ date: ctx.date, party: state.party, kind: 'poll-shift', candidate,
        text: `Public polling moves for ${ctx.names[candidate] ?? `Candidate ${candidate + 1}`}.`, core: true });
    }

    const hopeless = (ctx.standings.delegates[candidate] ?? 0) + ctx.standings.remaining < ctx.standings.needed;
    const badResult = share < 5;
    let hazard = .006 + (badResult ? .11 : 0) + (campaign.money < .35 ? .1 : campaign.money < .55 ? .04 : 0) + (hopeless ? .1 : 0);
    if (leaderShareAllocated > .6) hazard += .08;
    if (early && !clinched && activeNow <= 2) hazard = 0;
    if (candidate === leader && !clinched) hazard = 0;
    if (activeNow <= 1 || random.next() >= hazard) continue;

    campaign.active = false;
    campaign.droppedOn = ctx.date;
    events.push({ date: ctx.date, party: state.party, kind: 'dropout', candidate,
      text: `${ctx.names[candidate] ?? `Candidate ${candidate + 1}`} suspends the campaign.`, core: true });

    const survivors = active.filter(index => index !== candidate && next.candidates[index].active);
    if (survivors.length) {
      const endorseRng = rng(seed, state.party, `cluster:${ctx.clusterIndex}:endorsement:${candidate}`);
      const targets = survivors.map(index => index);
      const weights = survivors.map(index => Math.exp(clamp(next.candidates[index].momentum, -.6, .6)) * (.65 + endorseRng.next() * .7));
      const target = endorseRng.weighted(targets, weights);
      campaign.endorsedTo = target;
      const recipient = next.candidates[target];
      recipient.endorsed += 1;
      recipient.momentum = clampMomentum(recipient.momentum + .045 + endorseRng.range(0, .055));
      events.push({ date: ctx.date, party: state.party, kind: 'endorsement', candidate, target,
        text: `${ctx.names[candidate] ?? `Candidate ${candidate + 1}`} endorses ${ctx.names[target] ?? `Candidate ${target + 1}`}.`, core: true });
    }
  }

  const flavorRng = rng(seed, state.party, `cluster:${ctx.clusterIndex}:flavor`);
  if (flavorRng.chance(.09) && next.candidates.some(candidate => candidate.active)) {
    const target = active.filter(index => next.candidates[index].active)[flavorRng.int(0, Math.max(0, active.filter(index => next.candidates[index].active).length - 1))];
    const scandal = flavorRng.chance(.5);
    events.push({ date: ctx.date, party: state.party, kind: scandal ? 'scandal' : 'debate', candidate: target,
      text: scandal ? `${ctx.names[target] ?? `Candidate ${target + 1}`} faces a short news cycle over a campaign controversy.` : 'Debate performances dominate the next round of coverage.', core: false });
  }
  return { state: next, events };
}
