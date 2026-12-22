import type { Unit } from './types';

/** One district's share of a county, or of a block that no county claims. */
export interface DistrictPiece {
  district: string;
  /** Display name for a county piece. Unplaced blocks keep the name of the unit they came from. */
  name: string;
  fraction: number;
}

/**
 * Split `total` into whole parts that add up to it exactly and follow `weights` (largest remainder).
 * Ties go to the earlier piece, so the same inputs always give the same split.
 */
export function splitLargest(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const target = Math.max(0, Math.round(total));
  const clean = weights.map(weight => (Number.isFinite(weight) ? Math.max(0, weight) : 0));
  const weightTotal = clean.reduce((sum, weight) => sum + weight, 0);
  if (weightTotal <= 0) return clean.map((_, index) => (index === 0 ? target : 0));
  const raw = clean.map(weight => (weight / weightTotal) * target);
  const parts = raw.map(Math.floor);
  let left = target - parts.reduce((sum, part) => sum + part, 0);
  const order = raw
    .map((value, index) => ({ index, rest: value - parts[index] }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (let step = 0; left > 0; step++, left--) parts[order[step % order.length].index]++;
  return parts;
}

/**
 * Cut statewide units into district units. Each county unit goes to the district pieces named in
 * `pieces` (keyed by FIPS), and every batch is split candidate by candidate, so the district units add
 * back to the statewide unit exactly, batch by batch.
 *
 * A unit with no FIPS, or with a FIPS that no district claims, is an unplaced block. It is split across
 * `unplaced` pieces (the districts' shares of the state electorate) instead of being dropped.
 */
export function partitionUnitsByDistrict(units: Unit[], pieces: Map<string, DistrictPiece[]>, unplaced: DistrictPiece[]): Map<string, Unit[]> {
  const byDistrict = new Map<string, Unit[]>();
  for (const unit of units) {
    const placed = unit.fips === undefined ? undefined : pieces.get(unit.fips);
    const parts = placed ?? unplaced;
    const fractions = parts.map(part => part.fraction);
    const expected = splitLargest(unit.expected, fractions);
    const splitBatches = unit.batches.map(batch => ({ batch, votes: batch.votes.map(votes => splitLargest(votes, fractions)) }));
    parts.forEach((part, index) => {
      const next: Unit = {
        name: placed ? part.name : unit.name,
        expected: expected[index],
        expShare: [...unit.expShare] as Unit['expShare'],
        prior: [...unit.prior],
        urban: unit.urban,
        batches: splitBatches.map(({ batch, votes }) => ({ t: batch.t, type: batch.type, votes: votes.map(split => split[index]) })),
        rep: unit.rep.map(() => 0),
        repT: unit.repT.map(row => row.map(() => 0)),
        done: 0,
        total: 0,
        ...(unit.fips === undefined ? {} : { fips: unit.fips }),
        ...(unit.history ? { history: [...unit.history] as Unit['history'] } : {}),
        ...(unit.basis ? { basis: [...unit.basis] } : {}),
        ...(unit.plannedBatchCount === undefined ? {} : { plannedBatchCount: unit.plannedBatchCount }),
      };
      const list = byDistrict.get(part.district) ?? [];
      list.push(next);
      byDistrict.set(part.district, list);
    });
  }
  return byDistrict;
}
