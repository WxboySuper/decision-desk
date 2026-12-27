import { PRIMARY_COLORS } from '../sim/primary-colors';
import type { Contest, Party } from '../sim/types';

export const PARTY_COLOR: Record<Party, string> = {
  D: '#3b82f6',
  R: '#ef4444',
  I: '#f5a524',
  L: '#a78bfa',
  G: '#22c55e',
  O: '#94a3b8',
};
export const PARTY_NAME: Record<Party, string> = {
  D: 'Democratic',
  R: 'Republican',
  I: 'Independent',
  L: 'Libertarian',
  G: 'Green',
  O: 'Other',
};

export const partyColor = (p: Party) => PARTY_COLOR[p] ?? PARTY_COLOR.O;
/** Party implied by a positive/negative Democratic margin; used to style text safely on dark surfaces. */
export const marginParty = (m: number | null | undefined): Party | undefined => (m == null ? undefined : m >= 0 ? 'D' : 'R');

export function electionDate(year: number): Date {
  // Tuesday after the first Monday in November
  const d = new Date(Date.UTC(year, 10, 1));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** t = sim minutes since 6:00 PM ET election day. */
export function clockParts(t: number, year: number) {
  const base = electionDate(year).getTime() + 18 * 3600_000;
  const d = new Date(base + t * 60_000);
  let h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return {
    time: `${h}:${String(m).padStart(2, '0')} ${ap}`,
    day: `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`,
    dow: DOW[d.getUTCDay()],
  };
}

export function fmtClock(t: number, year: number): string {
  const p = clockParts(t, year);
  return `${p.dow} ${p.time}`;
}

export function fmtCloseHour(closeT: number): string {
  const mins = 18 * 60 + closeT;
  let h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}

export const fmtVotes = (n: number) => Math.round(n).toLocaleString('en-US');
export const fmtPct = (x: number, d = 1) => (x * 100).toFixed(d) + '%';

/** Counted share for whole-percent wording. Above zero but under half a percent reads "<1%", never "0%". */
export function fmtCounted(x: number): string {
  if (x > 0 && x < 0.005) return '<1%';
  return fmtPct(x, 0);
}

export function fmtCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(0) + 'K';
  if (a >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n));
}

export function leaderIdx(c: Contest): number {
  let best = -1;
  let bv = -1;
  c.votes.forEach((v, i) => {
    if (v > bv) {
      bv = v;
      best = i;
    }
  });
  return bv > 0 ? best : -1;
}

/** Candidate indices sorted by current votes (ties by pre-election expectation). */
export function ranked(c: Contest): number[] {
  const idx = c.cands.map((_, i) => i);
  idx.sort((a, b) => c.votes[b] - c.votes[a] || (c.preExpect[b] ?? 0) - (c.preExpect[a] ?? 0));
  return idx;
}

/** Lead of #1 over #2 as a fraction of total votes. */
export function leadMargin(c: Contest): number {
  if (c.total <= 0) return 0;
  const r = ranked(c);
  return (c.votes[r[0]] - c.votes[r[1]]) / c.total;
}

/** A candidate's colour on a results surface. A primary field shares one party, so each candidate has their own. */
export function candColor(c: Contest, index: number): string {
  return c.primary ? c.cands[index].color || PRIMARY_COLORS[index % PRIMARY_COLORS.length] : partyColor(c.cands[index].party);
}
/** The party hook for theme colour rules. Primaries leave it off so candidate colours are not repainted. */
export const candParty = (c: Contest, index: number) => c.primary ? undefined : c.cands[index].party;

export function ratingLabel(c: Contest): string {
  if (c.rating === 'Toss-up') return 'Toss-up';
  return `${c.rating} ${c.ratingParty ?? ''}`.trim();
}

export function kindLabel(k: Contest['kind']): string {
  return k === 'PRES' || k === 'PRES_CD' ? 'President' : k === 'SEN' ? 'Senate' : k === 'GOV' ? 'Governor' : 'House';
}

export const SPEED_LABELS = ['0.1×', '0.25×', '0.5×', '1×', '2×', '5×', '15×', '60×', '300×'];
/** Labels for the slow observer speeds (index -1, -2, -3). */
export const SLOW_SPEED_LABELS = ['0.05×', '0.025×', 'Real time'];
export const speedLabel = (idx: number) => idx >= 0 ? SPEED_LABELS[idx] : SLOW_SPEED_LABELS[-idx - 1];

/** D-R margin in points -> "D+12.3" / "R+8.0" */
export function fmtMargin(m: number | null | undefined): string {
  if (m == null || !isFinite(m)) return '—';
  return Math.abs(m) < 0.05 ? 'EVEN' : m > 0 ? `D+${m.toFixed(1)}` : `R+${(-m).toFixed(1)}`;
}
export const marginColor = (m: number | null | undefined) => (m == null ? 'var(--muted)' : m >= 0 ? partyColor('D') : partyColor('R'));

/** Swing (points) of a unit's reported D-R margin vs its previous-election margin. Positive = toward D. */
export function unitSwing(u: { rep: number[]; total: number; prior: number[] }): number | null {
  if (u.total <= 0) return null;
  return ((u.rep[0] - u.rep[1]) / u.total - (u.prior[0] - u.prior[1])) * 100;
}
export function fmtSwing(s: number | null): string {
  if (s == null) return '—';
  return Math.abs(s) < 0.05 ? 'even' : s > 0 ? `D ${s.toFixed(1)}` : `R ${(-s).toFixed(1)}`;
}

/** Party that carried this race last cycle (the "vs 2024" baseline), or null when there is no baseline. Not for primaries. */
export function priorWinnerParty(c: Contest): Party | null {
  if (c.primary || c.priorState.length < 2) return null;
  let best = 0;
  c.priorState.forEach((share, i) => { if (share > c.priorState[best]) best = i; });
  return c.priorState[best] > 0 ? c.cands[best]?.party ?? null : null;
}
