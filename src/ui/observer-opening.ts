import type { Game } from '../sim/engine';
import { clockParts } from './format';

export type OpeningBeat = {
  id: 'title' | 'closings' | 'races' | 'balance' | '270';
  eyebrow: string;
  title: string;
  lines: string[];
};

/** Facts shown by the election night opening, derived from this night's public setup. */
export function electionOpeningBeats(game: Game): OpeningBeat[] {
  const year = game.scenario.env.year;
  const closeTimes = [...new Set(game.contests.map(contest => contest.closeT))].sort((a, b) => a - b);
  const closings = closeTimes.map(closeT => {
    const states = [...new Set(game.contests.filter(contest => contest.closeT === closeT).map(contest => contest.stateName))];
    return `${clockParts(closeT, year).time}  ${states.join(' · ')}`;
  });
  const races = [...game.contests]
    .sort((a, b) => Math.abs(a.forecast?.margin ?? 100) - Math.abs(b.forecast?.margin ?? 100) || a.stateName.localeCompare(b.stateName))
    .slice(0, 5)
    .map(contest => contest.title);
  const senate = game.contests.filter(contest => contest.kind === 'SEN');
  const house = game.contests.filter(contest => contest.kind === 'HOU');
  const senateStanding = game.tally('SEN');
  const senateLine = `SENATE  ·  D ${senateStanding.called[0]}  ·  R ${senateStanding.called[1]}  ·  ${senate.length} seats on the ballot`;
  const houseD = house.filter(contest => contest.incumbentParty === 'D').length;
  const houseR = house.filter(contest => contest.incumbentParty === 'R').length;
  const houseUnknown = Math.max(0, house.length - houseD - houseR);
  const houseLine = `HOUSE  ·  D ${houseD} current holders  ·  R ${houseR} current holders  ·  ${houseUnknown} open or unlisted`;
  const presidential = game.contests.filter(contest => contest.kind === 'PRES');
  const candidates = presidential[0]?.cands ?? [];
  const candidateLine = candidates.slice(0, 2).map(candidate => `${candidate.name} (${candidate.party})`).join(' · ');
  return [
    { id: 'title', eyebrow: 'DECISION DESK · ELECTION NIGHT', title: String(year), lines: ['The country votes. We count every race.'] },
    { id: 'closings', eyebrow: 'THE NIGHT AHEAD', title: 'Polls close', lines: closings },
    { id: 'races', eyebrow: 'RACES TO WATCH', title: 'The calls that could move the night', lines: races },
    { id: 'balance', eyebrow: 'CONTROL OF CONGRESS', title: 'Balance of power', lines: [senateLine, houseLine, `Senate control takes 50 with the ${game.scenario.senBase.vpParty === 'D' ? 'Democratic' : 'Republican'} vice president's tiebreaker, 51 otherwise. House control takes 218.`] },
    { id: '270', eyebrow: 'THE WHITE HOUSE', title: 'Road to 270', lines: [candidateLine || 'The presidential race is on the ballot.', '270 electoral votes to win the presidency.'] },
  ];
}

export const OPENING_BEAT_MS = 7_200;

/** Restored and reduced-motion sessions start directly on the live picture. */
export function shouldPlayObserverOpening(token: string | null | undefined, reducedMotion: boolean): boolean {
  return !!token && !reducedMotion;
}
