import { strict as assert } from 'node:assert';
import { partitionUnitsByDistrict, splitLargest, type DistrictPiece } from '../src/sim/district-partition';
import { houseCountyPieces, houseDistrictIds } from '../src/sim/house-geography';
import type { Unit } from '../src/sim/types';

const unit = (name: string, fips: string | undefined, expected: number, batches: { t: number; type: 0 | 1 | 2; votes: number[] }[]): Unit => ({
  name, ...(fips === undefined ? {} : { fips }), expected, expShare: [.4, .5, .1], prior: [.52, .46, .02], urban: .5,
  batches, rep: [0, 0, 0], repT: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], done: 0, total: 0,
});
const sumBy = (values: number[]) => values.reduce((total, value) => total + value, 0);

{
  for (let seed = 1; seed <= 200; seed++) {
    const weights = [seed % 7, (seed * 3) % 5, 1, seed % 11 + 1];
    const total = seed * 37 % 1000;
    const parts = splitLargest(total, weights);
    assert.equal(sumBy(parts), total, `seed ${seed}: parts add up to the total`);
    assert.ok(parts.every(part => Number.isInteger(part) && part >= 0), `seed ${seed}: whole, non-negative parts`);
  }
  assert.deepEqual(splitLargest(10, [1, 1, 1]), [4, 3, 3], 'ties go to the earlier piece');
  assert.deepEqual(splitLargest(7, [0, 2, 1]), [0, 5, 2], 'zero weights get nothing');
  assert.deepEqual(splitLargest(5, [0, 0]), [5, 0], 'all-zero weights fall back to the first piece');
  console.log('✓ largest-remainder splits add up exactly');
}

{
  const pieces = new Map<string, DistrictPiece[]>([
    ['A', [{ district: 'XX-01', name: 'Alpha (part)', fraction: .5 }, { district: 'XX-02', name: 'Alpha (part)', fraction: .5 }]],
    ['B', [{ district: 'XX-02', name: 'Beta', fraction: 1 }]],
  ]);
  const unplaced: DistrictPiece[] = [{ district: 'XX-01', name: '', fraction: 3 }, { district: 'XX-02', name: '', fraction: 1 }];
  const statewide: Unit[] = [
    unit('Alpha', 'A', 1001, [{ t: 100, type: 0, votes: [201, 150, 3] }, { t: 200, type: 1, votes: [333, 401, 7] }, { t: 400, type: 2, votes: [5, 9, 1] }]),
    unit('Beta', 'B', 500, [{ t: 150, type: 1, votes: [120, 80, 0] }]),
    // A late block with no county: it lands in the unplaced pieces, split 3 to 1.
    unit('Late block', undefined, 40, [{ t: 500, type: 2, votes: [41, 19, 2] }]),
  ];
  const split = partitionUnitsByDistrict(statewide, pieces, unplaced);
  const one = split.get('XX-01')!, two = split.get('XX-02')!;
  assert.deepEqual(one.map(u => u.name), ['Alpha (part)', 'Late block']);
  assert.deepEqual(two.map(u => u.name), ['Alpha (part)', 'Beta', 'Late block']);
  assert.equal(one[0].fips, 'A');
  assert.equal(one[1].fips, undefined, 'an unplaced block carries no FIPS');

  for (let index = 0; index < statewide.length; index++) {
    const source = statewide[index];
    const parts = [...one, ...two].filter(part => (source.fips === undefined ? part.fips === undefined && part.name === source.name : part.fips === source.fips));
    assert.equal(sumBy(parts.map(part => part.expected)), source.expected, `${source.name}: expected turnout adds up`);
    source.batches.forEach((batch, batchIndex) => {
      for (let candidate = 0; candidate < batch.votes.length; candidate++) {
        const total = sumBy(parts.map(part => part.batches[batchIndex].votes[candidate]));
        assert.equal(total, batch.votes[candidate], `${source.name}: batch ${batchIndex} candidate ${candidate} adds up`);
      }
      for (const part of parts) assert.equal(part.batches[batchIndex].t, batch.t, `${source.name}: batch times are kept`);
    });
  }
  assert.deepEqual(one[1].batches[0].votes.map((v, i) => v + two[2].batches[0].votes[i]), [41, 19, 2], 'the unplaced block is shared by both districts');
  console.log('✓ district units add back to statewide units, including an unplaced block');
}

{
  for (const abbr of ['ME', 'NE']) {
    const ids = houseDistrictIds(abbr);
    assert.equal(ids.length, abbr === 'ME' ? 2 : 3, `${abbr}: district count`);
    const pieces = houseCountyPieces(abbr);
    for (const [fips, list] of pieces) {
      const total = sumBy(list.map(piece => piece.fraction));
      assert.ok(Math.abs(total - 1) < 1e-12, `${abbr} ${fips}: county pieces add up to one county`);
    }
  }
  console.log('✓ every Maine and Nebraska county is fully assigned to districts');
}
