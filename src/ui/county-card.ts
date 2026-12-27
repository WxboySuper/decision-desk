import type { Contest, Unit } from '../sim/types';
import { fmtMargin, unitSwing } from './format';

export interface CountyCardRow { name: string; party: string; votes: number; share: number; priorShare: number | null }
export interface CountyCardData {
  title: string;
  /** Share of the expected vote counted, 0..1; never shows 1 until every batch is in. */
  pctIn: number;
  complete: boolean;
  total: number;
  /** Estimated votes still to be counted. */
  remaining: number;
  rows: CountyCardRow[];
  margin: string | null;
  swing: number | null;
  past: { year: number; margin: string }[];
}

/** One county's reported returns beside past elections. Reads reported votes only, never final results. */
export function countyCard(contest: Contest, unit: Unit): CountyCardData {
  const total = unit.total;
  const complete = unit.done >= unit.batches.length;
  const rows = contest.cands.map((c, i) => ({
    name: c.name, party: c.party, votes: unit.rep[i], share: total ? unit.rep[i] / total : 0,
    priorShare: contest.primary ? null : c.party === 'D' ? unit.prior[0] : c.party === 'R' ? unit.prior[1] : null,
  })).sort((a, b) => b.votes - a.votes).slice(0, contest.primary ? 4 : 3);
  const h = unit.history;
  return {
    title: `${unit.name}, ${contest.state}`,
    pctIn: complete ? 1 : Math.min(.99, total / Math.max(1, unit.expected)),
    complete, total,
    remaining: complete ? 0 : Math.max(0, Math.round(unit.expected - total)),
    rows,
    margin: !total || contest.primary ? null : fmtMargin((unit.rep[0] - unit.rep[1]) / total * 100),
    swing: contest.primary || !total ? null : unitSwing(unit),
    // 2024 is the game's seeded baseline, the same one as the 2024 shares and the swing. Older years are stored history.
    past: contest.primary ? [] : [{ year: 2024, margin: fmtMargin((unit.prior[0] - unit.prior[1]) * 100) },
      ...(h ? [{ year: 2020, margin: fmtMargin(h[1]) }, { year: 2016, margin: fmtMargin(h[0]) }] : [])],
  };
}
