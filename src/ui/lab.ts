/**
 * Local lab build flag (data model v4). Set only by `npm run dev:lab` (Vite mode "lab" loads .env.lab).
 * Normal builds and tests never set it, so the lab never reaches production.
 */
export const LAB_BUILD: boolean =
  typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_LAB === '1';

/** Generation version used for new solo nights in the lab build. */
export const LAB_GENERATION_VERSION = 4;

/** Download name for an exported telemetry file, e.g. telemetry-AB12CD-complete-20261112-2105.json */
export function telemetryFileName(seed: string, complete: boolean, at: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
  const safeSeed = seed.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 24) || 'seed';
  return `telemetry-${safeSeed}-${complete ? 'complete' : 'partial'}-${stamp}.json`;
}

/** Generation version for new solo nights (not primaries, not multiplayer, which stay on v3). */
export const SOLO_GENERATION_VERSION = 5;
