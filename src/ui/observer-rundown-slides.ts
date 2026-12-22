import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { fmtCloseHour, kindLabel } from './format';
import { pickSpotlight } from './observer-rundown';

/** One panel of the lower-third rundown. Panels reference live state by id, so their numbers keep moving. */
export type RundownSlide =
  | { id: string; kind: 'balance'; chamber: 'PRES' | 'SEN' | 'HOU' | 'GOV'; label: string }
  | { id: string; kind: 'race'; contestId: string }
  | { id: string; kind: 'winner'; contestId: string };

const CHAMBER_LABEL = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' } as const;

/** The race tag shown in the white box, e.g. "SENATE KENTUCKY". */
export function raceTag(contest: Contest): string {
  const place = contest.kind === 'HOU' || contest.kind === 'PRES_CD' ? contest.label : contest.stateName;
  return `${kindLabel(contest.kind)} ${place}`.toUpperCase();
}

/** What the rundown shows right now: chamber balances, the races worth watching, and the latest projections.
 *  Items interleave so the loop never sits on one kind of graphic for long. */
export function rundownSlides(game: Game, exclude: ReadonlySet<string> = new Set(), maxRaces = 4, maxWinners = 3): RundownSlide[] {
  const modes = game.scenario.modes;
  const chambers = (['PRES', 'SEN', 'HOU', 'GOV'] as const).filter(k => (k === 'PRES' ? modes.pres : k === 'SEN' ? modes.sen : k === 'HOU' ? modes.hou : modes.gov));
  const balances: RundownSlide[] = chambers.map(chamber => ({ id: `balance:${chamber}`, kind: 'balance', chamber, label: `${CHAMBER_LABEL[chamber]} AT THIS HOUR` }));
  const races: RundownSlide[] = pickSpotlight(game, exclude, maxRaces).map(pick => ({ id: `race:${pick.contestId}`, kind: 'race', contestId: pick.contestId }));
  const winners: RundownSlide[] = [...game.calls.values()]
    .filter(call => call.verdict !== 'retracted' && game.byId.has(call.contestId) && !exclude.has(call.contestId))
    .sort((a, b) => b.t - a.t || a.contestId.localeCompare(b.contestId))
    .slice(0, maxWinners)
    .map(call => ({ id: `winner:${call.contestId}`, kind: 'winner', contestId: call.contestId }));
  const out: RundownSlide[] = [];
  for (let i = 0; i < Math.max(balances.length, races.length, winners.length); i++) {
    for (const list of [races, winners, balances]) if (list[i]) out.push(list[i]);
  }
  return out;
}

/** The yellow box: the next poll closing and a countdown, or call progress once every poll has closed. */
export function nextClosing(game: Game): { label: string; mmss: string } | null {
  let next = Infinity;
  for (const c of game.contests) if (c.closeT > game.t && c.closeT < next) next = c.closeT;
  if (!Number.isFinite(next)) return null;
  const seconds = Math.max(0, Math.round((next - game.t) * 60));
  return { label: `${fmtCloseHour(next)} ET`, mmss: `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}` };
}
