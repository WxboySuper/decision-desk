import type { Game } from '../sim/engine';
import { cachedPrimaryStandings, type PrimaryStandings } from '../sim/primary';
import type { Contest } from '../sim/types';

/** A contest's delegate contribution only changes with reported votes, completion, or the model estimate. */
function contributionToken(contest: Contest): string {
  return `${contest.total}|${contest.unitsDone}/${contest.units.length}|${contest.votes.join(',')}|${contest.model?.projectedVotes?.join(',') ?? ''}`;
}

const seen = new WeakMap<object, Map<string, Map<string, string>>>();

/** `cachedPrimaryStandings` for UI render paths: pass only contests whose inputs changed since the last call. */
export function primaryStandingsCached(game: Pick<Game, 'scenario' | 'contests'>, party?: 'D' | 'R'): PrimaryStandings {
  const key = game.scenario.cycleSeason ? (party ?? game.scenario.cycleSeason.parties[0] ?? 'D') : 'legacy';
  let byGame = seen.get(game as object);
  if (!byGame) { byGame = new Map(); seen.set(game as object, byGame); }
  let tokens = byGame.get(key);
  if (!tokens) { tokens = new Map(); byGame.set(key, tokens); }
  const touched: Contest[] = [];
  for (const contest of game.contests) {
    const token = contributionToken(contest);
    if (tokens.get(contest.id) !== token) {
      tokens.set(contest.id, token);
      touched.push(contest);
    }
  }
  return cachedPrimaryStandings(game, party, touched);
}

/** Cached cycle standings for both parties, matching `cyclePartyStandings`. */
export function cyclePartyStandingsCached(game: Pick<Game, 'scenario' | 'contests'>): Partial<Record<'D' | 'R', PrimaryStandings>> {
  const parties = game.scenario.cycleSeason?.parties ?? [];
  return Object.fromEntries(parties.map(party => [party, primaryStandingsCached(game, party)])) as Partial<Record<'D' | 'R', PrimaryStandings>>;
}
