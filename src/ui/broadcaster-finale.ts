import type { Game } from '../sim/engine';
import type { EvCandidate } from '../sim/contingent';
import { actualElectoralVotes, contingentResult } from './contingent';
import { PRESIDENTIAL_MAJORITY } from './presidential-projection';

/** The result an election night finishes on, for the on-air finale. `null` while the night is still counting (or on a primary night). */
export type NightOverState = {
  over: true;
  /** `president`: someone reached 270. `contingent`: the House elects a winner. `deadlock`: the House fails and the VP-elect acts.
   *  `chambers`: no presidential race on tonight's ballot. */
  outcome: 'president' | 'contingent' | 'deadlock' | 'chambers';
  winner: EvCandidate | null;
  /** Final electoral votes for every candidate who received any, highest first. */
  finalVotes: EvCandidate[];
  winnerVotes: number;
  needed: number;
  viaHouse: boolean;
  headline: string;
};

/** What the night ended on. Only a finished general election night has one; primaries use their own on-to-the-next-stage flow. */
export function nightOverState(game: Game): NightOverState | null {
  if (!game.isFinished() || game.contests.some(contest => contest.primary)) return null;
  const finalVotes = actualElectoralVotes(game);
  const top = finalVotes[0];
  if (!top) {
    return {
      over: true, outcome: 'chambers', winner: null, finalVotes: [], winnerVotes: 0,
      needed: PRESIDENTIAL_MAJORITY, viaHouse: false,
      headline: 'Election night is complete. Every race is called.',
    };
  }
  if (top.ev >= PRESIDENTIAL_MAJORITY) {
    return {
      over: true, outcome: 'president', winner: top, finalVotes, winnerVotes: top.ev,
      needed: PRESIDENTIAL_MAJORITY, viaHouse: false,
      headline: `${top.name} wins the presidency with ${top.ev} electoral votes.`,
    };
  }
  const contingent = contingentResult(game);
  if (contingent?.result.decidedBy === 'contingent') {
    const id = contingent.result.winnerId;
    const winner = id
      ? finalVotes.find(candidate => candidate.id === id) ?? contingent.result.finalists.find(candidate => candidate.id === id) ?? null
      : null;
    if (winner) {
      return {
        over: true, outcome: 'contingent', winner, finalVotes, winnerVotes: winner.ev,
        needed: PRESIDENTIAL_MAJORITY, viaHouse: true,
        headline: `No one reaches 270; the House elects ${winner.name}.`,
      };
    }
    return {
      over: true, outcome: 'deadlock', winner: null, finalVotes, winnerVotes: 0,
      needed: PRESIDENTIAL_MAJORITY, viaHouse: true,
      headline: 'The House deadlocks; the Vice President-elect acts as President.',
    };
  }
  return {
    over: true, outcome: 'deadlock', winner: null, finalVotes, winnerVotes: 0,
    needed: PRESIDENTIAL_MAJORITY, viaHouse: false,
    headline: 'No candidate reaches 270 electoral votes.',
  };
}

/** Whether the recap should open by itself: once, as soon as the count is complete and nothing is on air.
 *  Desk calls still waiting to be aired are not a reason to keep the wrap-up hidden. */
export function shouldOpenRecap({ finished, busy, alreadyShown }: {
  finished: boolean; busy: boolean; alreadyShown: boolean;
}): boolean {
  return finished && !busy && !alreadyShown;
}
