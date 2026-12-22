import type { CycleGame } from '../sim/cycle-game';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';

export type PrimarySummaryGame = Pick<Game, 'contests' | 't' | 'scenario'>;

/** Project a broadcast room's cycle into its interlude stage without replacing the cycle or running the primary
 *  engine. Convention and recap only need the season script; the primary tally is completed separately. */
export function syncCycleStage(cycle: CycleGame, stage: 'convention' | 'recap'): void {
  if (stage === 'convention') {
    if (cycle.stage === 'primaries') { cycle.stage = 'convention'; cycle.conventionIndex = 0; }
    return;
  }
  if (cycle.stage === 'primaries') { cycle.stage = 'convention'; cycle.conventionIndex = 0; }
  if (cycle.stage === 'convention') {
    const parties = cycle.conventions.map(convention => convention.party);
    cycle.conventionIndex = Math.max(0, parties.length - 1);
    for (const party of parties) if (!cycle.conventionsSeen.includes(party)) cycle.conventionsSeen.push(party);
    cycle.stage = 'recap';
  }
}

/** A cycle primary broadcast that was not played to the end still needs its final delegate standings for the
 *  convention ticker and recap. Tally every batch into the game's contests instead of running the observer desk
 *  loop. Leaves an already-complete game alone. Returns true when it completed the summary. */
export function completePrimarySummary(game: PrimarySummaryGame): boolean {
  const complete = game.contests.every(contest => contest.unitsDone === contest.units.length && !contest.units.some(unit => unit.done !== unit.batches.length));
  if (complete) {
    if (typeof game.scenario.endT === 'number') game.t = Math.max(game.t, game.scenario.endT);
    return false;
  }
  for (const contest of game.contests) tallyContest(contest);
  if (typeof game.scenario.endT === 'number') game.t = Math.max(game.t, game.scenario.endT);
  return true;
}

function tallyContest(contest: Contest): void {
  const candidates = contest.cands.length;
  const votes = contest.votes;
  if (votes.length !== candidates) contest.votes = new Array<number>(candidates).fill(0);
  const contestVotes = contest.votes;
  contestVotes.fill(0);
  let total = 0, started = 0;
  for (const unit of contest.units) {
    if (unit.rep.length !== candidates) unit.rep = new Array<number>(candidates).fill(0);
    if (unit.repT.length !== 3) unit.repT = [new Array<number>(candidates).fill(0), new Array<number>(candidates).fill(0), new Array<number>(candidates).fill(0)];
    const rep = unit.rep, repT = unit.repT;
    rep.fill(0);
    repT[0].fill(0); repT[1].fill(0); repT[2].fill(0);
    const batches = unit.batches;
    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi], batchVotes = batch.votes, byType = repT[batch.type];
      for (let i = 0; i < batchVotes.length; i++) {
        const value = batchVotes[i];
        rep[i] += value;
        byType[i] += value;
        contestVotes[i] += value;
      }
    }
    let unitTotal = 0;
    for (let i = 0; i < candidates; i++) unitTotal += rep[i];
    if (unitTotal > 0) started++;
    unit.done = batches.length;
    unit.total = unitTotal;
    total += unitTotal;
  }
  contest.total = total;
  contest.unitsStarted = started;
  contest.unitsDone = contest.units.length;
  contest.started = contest.total > 0;
  contest.pctIn = 1;
}
