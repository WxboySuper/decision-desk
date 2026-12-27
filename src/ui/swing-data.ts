import type { Contest, Unit } from '../sim/types';

/** Margins are Democrat minus Republican, in points. */
export interface SwingRow { name: string; pctIn: number; now: number | null; was: number | null; before: number | null; swing: number | null; bellwether?: boolean }
export interface SwingData { title: string; total: SwingRow | null; rows: SwingRow[] }

const COUNTY_ROWS = 9;
const BELLWETHERS = 3;

/** Past results are by county, so only statewide races compare like for like. */
export const statewide = (c: Contest) => c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV';

function sides(c: Contest) {
  const d = c.cands.findIndex(cand => cand.party === 'D'), r = c.cands.findIndex(cand => cand.party === 'R');
  return statewide(c) && !c.primary && d >= 0 && r >= 0 ? { d, r } : null;
}

type Past = Unit & { history: [number, number, number] };
const hasPast = (u: Unit): u is Past => u.history?.[1] != null && u.history[2] != null;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Counted places against what the same places did before, weighted by the votes counted in each. */
function compare(name: string, pctIn: number, units: Past[], d: number, r: number): SwingRow {
  const counted = units.filter(u => u.total > 0);
  const votes = sum(counted.map(u => u.total));
  if (!votes) return { name, pctIn, now: null, was: null, before: null, swing: null };
  const now = sum(counted.map(u => u.rep[d] - u.rep[r])) / votes * 100;
  const was = sum(counted.map(u => u.history[2] * u.total)) / votes;
  const before = sum(counted.map(u => u.history[1] * u.total)) / votes;
  return { name, pctIn, now, was, before, swing: now - was };
}

/** Places that have tracked the statewide margin most closely. Very small ones are left out. */
function bellwethers(units: Past[]): Set<Past> {
  const all = sum(units.map(u => u.expected));
  const state = [0, 1, 2].map(i => sum(units.map(u => (u.history[i] ?? u.history[2]) * u.expected)) / all);
  const miss = (u: Past) => sum(state.map((margin, i) => Math.abs((u.history[i] ?? u.history[2]) - margin)));
  return new Set(units.filter(u => u.expected >= all * .01).sort((a, b) => miss(a) - miss(b)).slice(0, BELLWETHERS));
}

export function countySwing(c: Contest | undefined): SwingData {
  const side = c && sides(c);
  if (!c || !side) return { title: 'Select a statewide race', total: null, rows: [] };
  const units = c.units.filter(hasPast);
  const keys = bellwethers(units);
  const rest = units.filter(u => !keys.has(u) && u.total > 0).sort((a, b) => b.total - a.total);
  const rows = [...keys, ...rest].slice(0, COUNTY_ROWS).map(u => ({
    ...compare(u.name, u.expected > 0 ? Math.min(1, u.total / u.expected) : 0, [u], side.d, side.r),
    bellwether: keys.has(u),
  }));
  const total = compare('Counted counties', c.pctIn, units, side.d, side.r);
  return { title: (c.title || c.stateName).replace(/\s*\u2014\s*/g, ' '), total: total.now === null ? null : total, rows };
}

/** Presidential swing in every state with votes counted, biggest movers first. */
export function stateSwing(contests: Contest[]): SwingData {
  const rows = contests.flatMap(c => {
    const side = c.kind === 'PRES' ? sides(c) : null;
    if (!side) return [];
    const row = compare(c.stateName, c.pctIn, c.units.filter(hasPast), side.d, side.r);
    return row.swing === null ? [] : [row];
  }).sort((a, b) => Math.abs(b.swing!) - Math.abs(a.swing!) || a.name.localeCompare(b.name));
  return { title: 'President by state', total: null, rows };
}
