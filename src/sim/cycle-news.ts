import type { CampaignEvent } from './cycle-dynamics';
import type { Game } from './engine';
import { isPresidentialPrimary } from './primary';

/** Campaign events are worked out from final results when the season is built, so each one stays hidden until every
 *  presidential contest of that party in its calendar cluster has finished counting on screen. */
export function revealedCampaignEvents(game: Pick<Game, 'scenario' | 'contests'>): CampaignEvent[] {
  const season = game.scenario.cycleSeason;
  if (!season) return [];
  const { slots } = season.calendar;
  return season.events.filter(event => {
    const cluster = slots.find(slot => slot.date === event.date)?.cluster;
    const states = new Set(slots.filter(slot => slot.cluster === cluster).map(slot => slot.state));
    const contests = game.contests.filter(contest => isPresidentialPrimary(contest) && contest.primary?.cycle?.party === event.party && states.has(contest.state));
    return contests.length > 0 && contests.every(contest => contest.unitsDone === contest.units.length);
  });
}
