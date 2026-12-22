import type { Game } from '../sim/engine';
import { cyclePartyStandings, primaryStandings, type PrimaryStandings } from '../sim/primary';

export interface TurnRecap {
  votesAdded: number;
  completed: { id: string; title: string }[];
  firstVotes: { id: string; title: string }[];
  primary?: PrimaryStandings;
  /** Election cycle: every party's delegate race, so a two-party season reports both. */
  parties?: Partial<Record<'D' | 'R', PrimaryStandings>>;
}

export function captureTurnRecapStart(game: Game) {
  return {
    votes: game.contests.reduce((total, contest) => total + contest.total, 0),
    completed: new Set(game.contests.filter(contest => contest.unitsDone === contest.units.length).map(contest => contest.id)),
    started: new Set(game.contests.filter(contest => contest.total > 0).map(contest => contest.id)),
  };
}

/** Capture the finished interval once; later turns must not rewrite an earlier recap. */
export function buildTurnRecap(game: Game, before: ReturnType<typeof captureTurnRecapStart>): TurnRecap {
  const name = (contest: Game['contests'][number]) => ({ id: contest.id, title: contest.title });
  return {
    votesAdded: Math.max(0, game.contests.reduce((total, contest) => total + contest.total, 0) - before.votes),
    completed: game.contests.filter(contest => contest.unitsDone === contest.units.length && !before.completed.has(contest.id)).map(name),
    firstVotes: game.contests.filter(contest => contest.total > 0 && !before.started.has(contest.id)).map(name),
    // primaryStandings uses reported votes and public estimates only. Copy candidates as
    // well as totals so edits or subsequent returns cannot alter this historical view.
    ...(game.scenario.primary ? { primary: structuredClone(primaryStandings(game)) } : {}),
    ...(game.scenario.cycleSeason ? { parties: structuredClone(cyclePartyStandings(game)) } : {}),
  };
}
