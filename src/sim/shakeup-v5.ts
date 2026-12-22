import type { Contest, Party, Scenario } from './types';
import { STATES } from './data';
import { hashSeed, makeRng } from './rng';

export type ShakeupFlavor = 'spoiler' | 'deadlock' | 'plurality' | 'majority';
export interface ShakeupCandidate {
  index: number;
  party: Party;
  name: string;
  homeState: string;
  strongholds: string[];
}
export interface ShakeupPlan {
  version: 1;
  flavor: ShakeupFlavor;
  candidates: ShakeupCandidate[];
  summary: string;
  downBallot: string[];
}

export function shakeupSummary(scenario: Scenario): string | null {
  return scenario.shakeup?.summary ?? null;
}

/** Applies the seeded shake-up to presidential batch truth, leaving batch order and timing intact. */
export function applyShakeupTruth(contests: Contest[], plan: ShakeupPlan): void {
  const candidate = plan.candidates[0];
  if (!candidate) return;
  const strongholds = new Set(candidate.strongholds);
  const stateInfo = new Map(STATES.map(state => [state.abbr, state]));
  const orderedStates = [...stateInfo.keys()].sort((a, b) =>
    (stateInfo.get(a)?.region ?? '').localeCompare(stateInfo.get(b)?.region ?? '') || a.localeCompare(b));
  const evByState = new Map(STATES.map(state => [state.abbr, state.ev]));
  const totalEv = [...evByState.values()].reduce((sum, ev) => sum + ev, 0);
  const minorEv = [...strongholds].reduce((sum, state) => sum + (evByState.get(state) ?? 0), 0);
  const goals = new Map<string, number>();

  if (plan.flavor === 'deadlock' || plan.flavor === 'plurality' || plan.flavor === 'majority') {
    // Spread the remaining states over D and R by electoral weight. Region sorting keeps
    // neighboring states together where possible, while the state vote shares stay noisy.
    const targetMinor = plan.flavor === 'deadlock' ? Math.max(30, Math.min(60, minorEv)) :
      plan.flavor === 'plurality' ? Math.min(260, Math.max(200, Math.floor(totalEv * .44))) : Math.max(300, Math.floor(totalEv * .58));
    let assigned = minorEv;
    if (plan.flavor !== 'deadlock') {
      for (const state of orderedStates) {
        if (assigned >= targetMinor || strongholds.has(state)) continue;
        const ev = evByState.get(state) ?? 0;
        if (plan.flavor === 'plurality' && assigned + ev > 250) continue;
        strongholds.add(state);
        assigned += ev;
      }
    }
    candidate.strongholds = [...strongholds];
    let dEv = 0, rEv = 0;
    for (const state of orderedStates) {
      if (strongholds.has(state)) continue;
      const ev = evByState.get(state) ?? 0;
      const winner = dEv <= rEv ? 'D' : 'R';
      goals.set(state, winner === 'D' ? 0 : 1);
      if (winner === 'D') dEv += ev; else rEv += ev;
    }
  }

  for (const contest of contests.filter(item => item.kind === 'PRES' || item.kind === 'PRES_CD')) {
    const stronghold = strongholds.has(contest.state);
    let shares: number[];
    if (plan.flavor === 'spoiler') {
      const minorShare = stronghold ? .42 : .075;
      shares = contest.cands.map(candidate => candidate.party === 'D' || candidate.party === 'R' ? (1 - minorShare) / 2 : 0);
      shares[candidate.index] = minorShare;
      if (stronghold) shares[contest.finalVotes[0] > contest.finalVotes[1] ? 0 : 1] += .01;
    } else if (stronghold) {
      const minorShare = plan.flavor === 'majority' ? .46 : plan.flavor === 'plurality' ? .39 : .42;
      shares = contest.cands.map(item => item.party === 'D' || item.party === 'R' ? (1 - minorShare) / 2 : 0);
      shares[candidate.index] = minorShare;
    } else {
      const majorWinner = goals.get(contest.state) ?? ((contest.forecast?.margin ?? 0) >= 0 ? 0 : 1);
      const minorShare = plan.flavor === 'deadlock' ? .035 : .06;
      shares = contest.cands.map(item => item.party === 'D' || item.party === 'R' ? (1 - minorShare) * (item.party === (majorWinner === 0 ? 'D' : 'R') ? .57 : .43) : 0);
      shares[candidate.index] = minorShare;
    }
    const totalShare = shares.reduce((sum, value) => sum + value, 0);
    shares = shares.map(value => value / Math.max(.001, totalShare));
    for (const unit of contest.units) {
      for (const batch of unit.batches) {
        const total = batch.votes.reduce((sum, value) => sum + value, 0);
        let used = 0;
        batch.votes = shares.map((share, index) => {
          const votes = index === shares.length - 1 ? total - used : Math.floor(total * share);
          used += votes;
          return votes;
        });
      }
      // The priors and polls remain closer to the major-party baseline than the truth.
      const prior = [...unit.prior];
      const hint = plan.flavor === 'spoiler' ? .025 : .04;
      const oldMinor = prior[candidate.index] ?? 0;
      const majorTotal = Math.max(.001, (prior[0] ?? 0) + (prior[1] ?? 0));
      prior[0] = ((prior[0] ?? 0) / majorTotal) * (1 - hint);
      prior[1] = ((prior[1] ?? 0) / majorTotal) * (1 - hint);
      prior[candidate.index] = hint + oldMinor * .1;
      const priorTotal = prior.reduce((sum, value) => sum + value, 0);
      unit.prior = prior.map(value => value / priorTotal);
    }
    contest.finalVotes = Array(contest.cands.length).fill(0);
    for (const unit of contest.units) for (const batch of unit.batches) batch.votes.forEach((votes, index) => contest.finalVotes[index] += votes);
    contest.winner = contest.finalVotes.indexOf(Math.max(...contest.finalVotes));
    contest.priorState = contest.units.reduce((result, unit) => {
      unit.prior.forEach((share, index) => result[index] += unit.expected * share);
      return result;
    }, Array(contest.cands.length).fill(0)).map(votes => votes / Math.max(1, contest.units.reduce((sum, unit) => sum + unit.expected, 0)));
  }

  if (plan.flavor === 'deadlock') {
    const presidential = contests.filter(item => item.kind === 'PRES' || item.kind === 'PRES_CD');
    const dIndex = presidential[0]?.cands.findIndex(item => item.party === 'D') ?? -1;
    const rIndex = presidential[0]?.cands.findIndex(item => item.party === 'R') ?? -1;
    if (dIndex < 0 || rIndex < 0) return;
    const evTotals = () => {
      const totals = new Map<number, number>();
      for (const contest of presidential) totals.set(contest.winner, (totals.get(contest.winner) ?? 0) + contest.ev);
      return totals;
    };
    const stateMargin = (state: string) => {
      const stateContests = presidential.filter(contest => contest.state === state);
      let d = 0, r = 0, total = 0;
      for (const contest of stateContests) {
        d += contest.finalVotes[dIndex] ?? 0;
        r += contest.finalVotes[rIndex] ?? 0;
        total += (contest.finalVotes[dIndex] ?? 0) + (contest.finalVotes[rIndex] ?? 0);
      }
      return { state, margin: (d - r) / Math.max(1, total), stateContests };
    };
    let totals = evTotals();
    const leadingIndex = (totals.get(dIndex) ?? 0) >= (totals.get(rIndex) ?? 0) ? dIndex : rIndex;
    const trailingIndex = leadingIndex === dIndex ? rIndex : dIndex;
    const eligible = orderedStates.filter(state => !strongholds.has(state))
      .map(stateMargin)
      .filter(state => state.stateContests.some(contest => contest.winner === leadingIndex))
      .sort((a, b) => Math.abs(a.margin) - Math.abs(b.margin));

    // Move the closest non-stronghold states to the trailing major party until the
    // leader is safely short of 270. Votes move within their existing batches, so
    // turnout, reporting order, and timestamps remain unchanged.
    for (const state of eligible) {
      const leaderEv = totals.get(leadingIndex) ?? 0;
      if (leaderEv <= 265) break;
      const trailerEv = totals.get(trailingIndex) ?? 0;
      const movableEv = state.stateContests.filter(contest => contest.winner === leadingIndex).reduce((sum, contest) => sum + contest.ev, 0);
      if (trailerEv + movableEv >= 270) continue;
      for (const contest of state.stateContests) {
        const leaderVotes = contest.finalVotes[leadingIndex] ?? 0;
        const trailerVotes = contest.finalVotes[trailingIndex] ?? 0;
        if (leaderVotes <= trailerVotes) continue;
        const shiftNeeded = Math.floor((leaderVotes - trailerVotes) / 2) + 1;
        let shifted = 0;
        const batches = contest.units.flatMap(unit => unit.batches);
        const batchLeaderTotal = batches.reduce((sum, batch) => sum + (batch.votes[leadingIndex] ?? 0), 0);
        const targets = batches.map(batch => Math.floor(shiftNeeded * (batch.votes[leadingIndex] ?? 0) / Math.max(1, batchLeaderTotal)));
        shifted = targets.reduce((sum, target) => sum + target, 0);
        for (let batchIndex = 0; shifted < shiftNeeded && batchIndex < batches.length; batchIndex++) {
          const available = batches[batchIndex].votes[leadingIndex] ?? 0;
          const extra = Math.min(available - targets[batchIndex], shiftNeeded - shifted);
          targets[batchIndex] += extra;
          shifted += extra;
        }
        shifted = 0;
        for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
          const batch = batches[batchIndex];
          const available = batch.votes[leadingIndex] ?? 0;
          const amount = Math.min(available, targets[batchIndex]);
          batch.votes[leadingIndex] -= amount;
          batch.votes[trailingIndex] = (batch.votes[trailingIndex] ?? 0) + amount;
          shifted += amount;
        }
        contest.finalVotes[leadingIndex] -= shifted;
        contest.finalVotes[trailingIndex] += shifted;
        contest.winner = contest.finalVotes.indexOf(Math.max(...contest.finalVotes));
      }
      totals = evTotals();
    }
  }
}

export function applyShakeupDownBallot(contests: Contest[], plan: ShakeupPlan, seed: string): void {
  const rng = makeRng(hashSeed(`${seed}:shakeup:downballot:5`));
  const chosen: string[] = [];
  const races = [
    ...rng.shuffle(contests.filter(contest => contest.kind === 'HOU')).slice(0, rng.int(0, 6)),
    ...rng.shuffle(contests.filter(contest => contest.kind === 'SEN')).slice(0, rng.int(0, 2)),
    ...(rng.chance(.35) ? rng.shuffle(contests.filter(contest => contest.kind === 'GOV')).slice(0, 1) : []),
  ];
  for (const contest of races) {
    let index = contest.cands.findIndex(candidate => candidate.party === 'I' || candidate.party === 'L' || candidate.party === 'G');
    if (index < 0) {
      index = contest.cands.length;
      const first = rng.pick(['Alex', 'Jordan', 'Taylor', 'Morgan']);
      contest.cands.push({ id: `shakeup-v5-${contest.id}`, name: `${first} Independent`, last: 'Independent', party: 'I', caucus: rng.pick(['D', 'R'] as const) });
      contest.units.forEach(unit => { unit.prior.push(0); unit.rep.push(0); unit.repT.forEach(type => type.push(0)); });
      contest.votes.push(0);
      contest.preExpect.push(0);
      contest.priorState.push(0);
      contest.polls.forEach(poll => poll.shares.push(0));
      if (contest.pollAvg) contest.pollAvg.push(0);
      if (contest.exit) contest.exit.shares.push(0);
      contest.shiftHat = [...contest.shiftHat] as [number, number, number];
    }
    const win = contest.kind !== 'HOU' && rng.chance(.6);
    const share = win ? rng.range(.34, .43) : rng.range(.07, .18);
    for (const unit of contest.units) {
      const original = unit.prior.reduce((sum, value) => sum + value, 0);
      const hint = Math.min(share, win ? .12 : .05);
      const otherTotal = Math.max(.001, original - (unit.prior[index] ?? 0));
      unit.prior = unit.prior.map((value, candidateIndex) => candidateIndex === index ? hint : value * (1 - hint) / otherTotal);
      for (const batch of unit.batches) {
        const total = batch.votes.reduce((sum, value) => sum + value, 0);
        const priorMinor = batch.votes[index] ?? 0;
        const target = Math.max(priorMinor, Math.round(total * share));
        const oldMajor = batch.votes[0] + batch.votes[1];
        const delta = Math.min(Math.max(0, target - priorMinor), oldMajor);
        const fromD = Math.min(batch.votes[0], Math.round(delta * batch.votes[0] / Math.max(1, oldMajor)));
        batch.votes[0] -= fromD;
        batch.votes[1] = Math.max(0, batch.votes[1] - (delta - fromD));
        batch.votes[index] = priorMinor + delta;
        const used = batch.votes.reduce((sum, value) => sum + value, 0);
        if (used < total) batch.votes[0] += total - used;
      }
    }
    contest.finalVotes = Array(contest.cands.length).fill(0);
    for (const unit of contest.units) for (const batch of unit.batches) batch.votes.forEach((votes, candidateIndex) => contest.finalVotes[candidateIndex] += votes);
    contest.winner = contest.finalVotes.indexOf(Math.max(...contest.finalVotes));
    chosen.push(contest.id);
  }
  plan.downBallot = chosen;
}
