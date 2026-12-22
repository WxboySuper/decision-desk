import type { CountingProfile } from './data';
import type { RNG } from './rng';

export interface ReportingPart {
  type: 0 | 1 | 2;
  fraction: number;
  /** Minutes since this contest's polls closed. */
  time: number;
}

/** The main election's county reporting schedule. Keep draw order stable for saved games. */
export function countyReportingParts(p: CountingProfile, urban: number, central: boolean | undefined, countyIndex: number, r: RNG): ReportingPart[] {
  const early = p.earlyShare, late = p.lateShare, eday = 1 - early - late;
  const parts: ReportingPart[] = [];
  const mailFirst = r.chance(p.mailFirstProb);
  const firstDelay = p.first + (1 - urban) * p.first * .35 + r.range(0, Math.max(2, p.first * .25));
  const bulkDelay = p.bulk * (.35 + .65 * urban);
  if (mailFirst) parts.push({ type: 0, fraction: early, time: firstDelay });
  const nDay = central && countyIndex < 3 ? 1 : r.int(1, Math.min(6, 1 + Math.floor(urban * 5)));
  for (let j = 0; j < nDay; j++) parts.push({ type: 1, fraction: eday / nDay, time: r.range(Math.max(p.first, firstDelay), Math.max(p.first + 1, bulkDelay)) });
  if (!mailFirst) parts.push({ type: 0, fraction: early, time: r.range(Math.max(p.first, bulkDelay * .65), Math.max(p.first + 1, bulkDelay * 1.12)) });
  const nLate = r.int(1, 3);
  for (let j = 0; j < nLate; j++) parts.push({ type: 2, fraction: late / nLate, time: r.range(bulkDelay * 1.1, p.tail) });
  if (central && countyIndex < 3) {
    const day = parts.filter(part => part.type === 1);
    if (day.length > 1) { day.splice(1); day[0].fraction = eday; }
  }
  return parts;
}

/** Historical profiles can have overlapping mail/late shares. New primaries use disjoint, conserved shares. */
export function primaryCountProfile(profile: CountingProfile): CountingProfile {
  const early = Math.max(0, profile.earlyShare), late = Math.max(0, profile.lateShare);
  const total = Math.max(1, early + late);
  return { ...profile, earlyShare: early / total, lateShare: late / total };
}
