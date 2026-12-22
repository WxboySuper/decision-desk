import type { Contest, PresidentialCandidateNames } from './types';

export const PRESIDENTIAL_NAME_LIMIT = 60;

/** Blank names keep the seeded candidate. Also normalize names loaded from save files. */
export function normalizePresidentialNames(input: unknown): PresidentialCandidateNames | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const names: PresidentialCandidateNames = {};
  for (const party of ['D', 'R'] as const) {
    const value = (input as Record<string, unknown>)[party];
    if (typeof value !== 'string') continue;
    const name = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, PRESIDENTIAL_NAME_LIMIT).trim();
    if (name) names[party] = name;
  }
  return Object.keys(names).length ? names : undefined;
}

function surname(name: string): string {
  const parts = name.split(' ');
  const suffix = /^(?:jr\.?|sr\.?|ii|iii|iv|v)$/i.test(parts.at(-1)!);
  return parts.slice(suffix && parts.length > 1 ? -2 : -1).join(' ');
}

/** Applied after generation: renaming never consumes random draws or changes any votes. */
export function applyPresidentialNames(contests: Contest[], names: PresidentialCandidateNames | undefined): void {
  if (!names) return;
  for (const contest of contests) {
    if (contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') continue;
    contest.cands = contest.cands.map(candidate => {
      const name = candidate.party === 'D' || candidate.party === 'R' ? names[candidate.party] : undefined;
      return name ? { ...candidate, name, last: surname(name) } : candidate;
    });
  }
}
