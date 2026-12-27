import type { Contest, Party } from '../sim/types';
import { summarizePolls } from './poll-presentation';

export interface PollsRow { source: string; detail: string; shares: number[] | null; margin: number | null; note: string }
export interface PollsData { title: string; names: { name: string; party: Party }[]; rows: PollsRow[] }

/** Pre-election polls and the exit poll beside the votes counted so far. Margins are the first name minus the second, in points. */
export function pollsVsResults(c: Contest | undefined, t: number): PollsData {
  if (!c || c.cands.length < 2) return { title: 'Select a race', names: [], rows: [] };
  const polls = summarizePolls(c.polls, c.cands);
  // The two names follow the polls, or the count when nobody polled the race.
  const basis = polls?.shares ?? c.votes;
  const top = c.cands.map((_, i) => i).sort((a, b) => basis[b] - basis[a]).slice(0, 2);
  const row = (source: string, detail: string, all: number[] | null, note: string): PollsRow => {
    const shares = all && top.map(i => all[i] ?? 0);
    return { source, detail, shares, margin: shares && (shares[0] - shares[1]) * 100, note: shares ? '' : note };
  };
  const closed = t >= c.closeT;
  return {
    title: (c.title || c.stateName).replace(/\s*\u2014\s*/g, ' '),
    names: top.map(i => ({ name: c.cands[i].last, party: c.cands[i].party })),
    rows: [
      row('Poll average', polls ? `${polls.count} poll${polls.count === 1 ? '' : 's'}` : '', polls?.shares ?? null, 'No polls of this race'),
      row('Exit poll', closed && c.exit ? `${c.exit.n.toLocaleString('en-US')} voters` : '', closed && c.exit ? c.exit.shares : null, c.exit && !closed ? 'Arrives at poll close' : 'No exit poll'),
      row('Counted votes', c.total > 0 ? `${Math.round(c.pctIn * 100)}% in` : '', c.total > 0 ? c.votes.map(v => v / c.total) : null, 'No votes counted yet'),
    ],
  };
}
