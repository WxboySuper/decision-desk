import type { Contest, Unit } from '../sim/types';
import type { Bounds } from './mapGeometry';

export interface HouseCountyPiece {
  fips: string;
  name: string;
  label: string;
  /** Precomputed county-within-district path in the district map projection. */
  d: string;
  bbox: Bounds;
  partial: boolean;
  /** A legacy name-only reporting unit must have a unique county name in this state. */
  legacyNameMatchSafe: boolean;
}

export interface HouseCountyResult extends HouseCountyPiece {
  available: boolean;
  unitCount: number;
  unitIndices: number[];
  source: 'fips' | 'name' | 'mixed' | 'unavailable';
  votes: number[] | null;
  percentages: number[] | null;
  total: number | null;
  expected: number | null;
  /** Fraction of estimated votes reported; not a declaration of a complete count. */
  pctIn: number | null;
  leaderIndex: number | null;
  marginVotes: number | null;
  marginPct: number | null;
  /** Public expected total minus reported votes, never the hidden final total. */
  remaining: number | null;
}

export type HouseCountyGeometry = Record<string, HouseCountyPiece[]>;
interface HouseCountyAsset { congress: number; sourceYear: number; state: string; districts: HouseCountyGeometry }
const geometryPromises = new Map<string, Promise<HouseCountyGeometry>>();

/** Fetch only this state's precomputed Census pieces. No polygon intersections or
 * independently simplified county/district comparisons run in the browser. */
export function loadHouseCountyPieces(state: string): Promise<HouseCountyGeometry> {
  if (!/^[A-Z]{2}$/.test(state)) return Promise.reject(new Error('Invalid state for county boundaries.'));
  const cached = geometryPromises.get(state);
  if (cached) return cached;
  const promise = fetch(`${import.meta.env?.BASE_URL ?? '/'}broadcast/house-counties-119/${state}.json`)
    .then(response => { if (!response.ok) throw new Error('District county boundaries could not be loaded.'); return response.json() as Promise<HouseCountyAsset>; })
    .then(asset => {
      if (asset.congress !== 119 || asset.sourceYear !== 2025 || asset.state !== state || !asset.districts || typeof asset.districts !== 'object') throw new Error('District county boundaries are invalid.');
      return asset.districts;
    }).catch(error => { geometryPromises.delete(state); throw error; });
  geometryPromises.set(state, promise);
  return promise;
}

function countyName(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\s*\(part(?:\s+\d+)?\)\s*$/i, '').replace(/\s+(?:county|parish|borough|census area|municipality)\s*$/i, '')
    .replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
}
const normalizeFips = (value: string | undefined) => value && /^\d{4,5}$/.test(value.trim()) ? value.trim().padStart(5, '0') : null;

function matches(unit: Unit, piece: HouseCountyPiece): 'fips' | 'name' | null {
  if (unit.fips != null && unit.fips.trim() !== '') return normalizeFips(unit.fips) === piece.fips ? 'fips' : null;
  return piece.legacyNameMatchSafe && countyName(unit.name) === countyName(piece.name) ? 'name' : null;
}

/** Reads only public reported totals and the desk's imperfect estimate. Hidden
 * finalVotes, unit batches, truth winners and statewide calls are never consulted. */
export function houseCountyResults(contest: Contest, piece: HouseCountyPiece): HouseCountyResult {
  const unitIndices: number[] = [], sources = new Set<'fips' | 'name'>();
  if (contest.kind === 'HOU') contest.units.forEach((unit, i) => { const source = matches(unit, piece); if (source) { unitIndices.push(i); sources.add(source); } });
  const empty: HouseCountyResult = { ...piece, available: false, unitCount: 0, unitIndices, source: 'unavailable', votes: null, percentages: null, total: null, expected: null, pctIn: null, leaderIndex: null, marginVotes: null, marginPct: null, remaining: null };
  if (contest.kind !== 'HOU' || !unitIndices.length) return empty;
  const units = unitIndices.map(i => contest.units[i]);
  const votes = contest.cands.map((_, index) => units.reduce((sum, unit) => sum + Math.max(0, unit.rep[index] ?? 0), 0));
  const total = units.reduce((sum, unit) => sum + Math.max(0, unit.total), 0);
  const expected = units.reduce((sum, unit) => sum + Math.max(0, unit.expected), 0);
  const order = votes.map((_, i) => i).sort((a, b) => votes[b] - votes[a]);
  const first = order[0], marginVotes = total > 0 ? (votes[first] ?? 0) - (votes[order[1]] ?? 0) : null;
  return { ...piece, available: true, unitCount: units.length, unitIndices, source: sources.size > 1 ? 'mixed' : [...sources][0], votes, total, expected,
    percentages: votes.map(vote => total > 0 ? vote / total * 100 : 0), pctIn: expected > 0 ? Math.min(1, total / expected) : null,
    leaderIndex: total > 0 && marginVotes! > 0 ? first : null, marginVotes, marginPct: marginVotes == null ? null : marginVotes / total * 100, remaining: Math.max(0, expected - total) };
}

export function houseCountyCoverage(contest: Contest, pieces: HouseCountyPiece[]) {
  const results = pieces.map(piece => houseCountyResults(contest, piece));
  const mapped = new Set(results.flatMap(result => result.unitIndices));
  const unmatchedUnits = contest.units.flatMap((unit, index) => mapped.has(index) ? [] : [{ index, name: unit.name, fips: unit.fips, total: unit.total, votes: [...unit.rep] }]);
  return { results, unmatchedUnits, matchedTotal: results.reduce((sum, result) => sum + (result.total ?? 0), 0), unmatchedTotal: unmatchedUnits.reduce((sum, unit) => sum + unit.total, 0) };
}
