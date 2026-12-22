import membership from './house-counties-119.json';
import type { StateInfo } from './data';

export type CountyRow = [string, string, number, number, number, string?, ([number | null, number | null, number | null, number | null] | null)?];
type CountyPiece = [fips: string, name: string, partial: boolean];
const districts = membership as unknown as Record<string, CountyPiece[]>;
const appearances = new Map<string, number>();
for (const pieces of Object.values(districts)) for (const [fips] of pieces) appearances.set(fips, (appearances.get(fips) ?? 0) + 1);

/** Real membership with simulated electorate weights. Split counties share their
 * public population/turnout prior across their districts, then each district is
 * normalized to its expected electorate. These are not Census district turnout
 * estimates. Crucially, this happens BEFORE votes are generated: the map reads
 * actual reported batches for these county portions, never apportions returns. */
export function houseCountySpecs(state: StateInfo, districtId: string, rows: CountyRow[]) {
  const pieces = districts[districtId];
  if (!pieces?.length) throw new Error(`Missing House county geography: ${districtId}`);
  const byFips = new Map(rows.map(row => [row[5], row]));
  const fallbackPopulation = rows.reduce((sum, row) => sum + row[2], 0) / Math.max(1, rows.length);
  const specs = pieces.map(([fips, name, partial]) => {
    // Current county equivalents missing from the historical table receive a
    // neutral statewide prior; never borrow an unrelated county's identity.
    const row: CountyRow = byFips.get(fips) ?? [name, 'County equivalent', fallbackPopulation, 0, 0, fips];
    const weight = Math.max(1, row[6]?.[3] ?? row[2] * .42) / (appearances.get(fips) ?? 1);
    return { row, name: name + (partial ? ' (part)' : ''), weight };
  });
  const totalWeight = specs.reduce((sum, spec) => sum + spec.weight, 0);
  const expectedTotal = Math.round(state.turnout * 1000 / state.house);
  return specs.map(({ row, name, weight }) => ({ row, name, expected: Math.max(50, Math.round(expectedTotal * weight / totalWeight)), minimumExpected: 50 }));
}
