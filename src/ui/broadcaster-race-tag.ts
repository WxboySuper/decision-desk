import type { Contest } from '../sim/types';
import { raceTag } from './observer-rundown-slides';
import { contestParty, partyLabel } from './primary-party';

/** Control-room race tag: a primary adds its party so both parties' primaries stay distinct in the feed and pitches. */
export function broadcasterRaceTag(contest: Contest): string {
  const tag = raceTag(contest);
  const party = contestParty(contest);
  return party ? `${tag} · ${partyLabel(party).toUpperCase()} PRIMARY` : tag;
}
