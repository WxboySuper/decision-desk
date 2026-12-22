import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { houseCountyCoverage, houseCountyResults, loadHouseCountyPieces, type HouseCountyPiece, type HouseCountyGeometry } from '../src/ui/houseCountyResults';
import type { Contest, Unit } from '../src/sim/types';
import rawDistricts from '../public/broadcast/house-districts-119.json';

let checks = 0;
const check = (description: string, test: () => void) => { test(); checks++; };
const pieces: HouseCountyPiece[] = [
  { fips: '01001', name: 'Lake', label: 'Lake', d: 'M1,1L3,1L3,3L1,3Z', bbox: [1,1,3,3], partial: false, legacyNameMatchSafe: true },
  { fips: '01003', name: 'River', label: 'River (partial county)', d: 'M8,1L10,1L10,3L8,3Z', bbox: [8,1,10,3], partial: true, legacyNameMatchSafe: true },
];
const assetDirectory = new URL('../public/broadcast/house-counties-119/', import.meta.url);
const assets = Object.fromEntries(readdirSync(assetDirectory).filter(name => name.endsWith('.json')).map(name => {
  const data = JSON.parse(readFileSync(new URL(name, assetDirectory), 'utf8')) as { congress: number; sourceYear: number; state: string; districts: HouseCountyGeometry };
  return [data.state, data];
}));
check('Precomputed county geometry covers every fixed-reference House seat', () => {
  assert.equal(Object.keys(assets).length, 50);
  let totalDistricts = 0;
  for (const [state, asset] of Object.entries(assets)) {
    assert.equal(asset.congress, 119);
    assert.equal(asset.sourceYear, 2025);
    const existing = rawDistricts.states[state as keyof typeof rawDistricts.states];
    assert.deepEqual(Object.keys(asset.districts).sort(), existing.map(district => district.id).sort());
    for (const [id, rows] of Object.entries(asset.districts)) {
      totalDistricts++;
      assert(rows.length > 0, id);
      assert.equal(new Set(rows.map(row => row.fips)).size, rows.length, `${id} has one row per county`);
      for (const row of rows) {
        assert(/^\d{5}$/.test(row.fips), row.fips);
        assert(row.d.startsWith('M') && row.d.endsWith('Z') && !/NaN|Infinity/.test(row.d), `${id} ${row.name}`);
        assert.equal(row.bbox.length, 4);
        assert(row.bbox.every(Number.isFinite));
        assert(row.bbox[0] <= row.bbox[2] && row.bbox[1] <= row.bbox[3]);
        assert.equal(row.label, row.name + (row.partial ? ' (partial county)' : ''));
      }
    }
  }
  assert.equal(totalDistricts, 435);
});
check('Indiana district 1 excludes false adjacent-county slivers and identifies the partial county', () => {
  const rows = assets.IN.districts['IN-01'];
  assert.deepEqual(rows.map(row => row.name), ['LaPorte', 'Lake', 'Porter']);
  assert.deepEqual(rows.map(row => row.partial), [true, false, false]);
});
check('North Carolina district 1 preserves actual county relationships before display simplification', () => {
  const rows = assets.NC.districts['NC-01'];
  assert.equal(rows.length, 22);
  assert.deepEqual(rows.filter(row => row.partial).map(row => row.name), ['Granville']);
  assert(!rows.some(row => ['Franklin', 'Johnston', 'Duplin', 'Jones'].includes(row.name)));
});
check('At-large districts contain whole counties with current county-equivalent geography', () => {
  for (const state of ['AK', 'DE', 'ND', 'SD', 'VT', 'WY']) {
    assert(assets[state].districts[`${state}-01`].every(row => !row.partial), state);
  }
  assert.equal(assets.AK.districts['AK-01'].length, 30);
  assert(assets.AK.districts['AK-01'].some(row => row.name === 'Chugach'));
  assert(assets.AK.districts['AK-01'].some(row => row.name === 'Copper River'));
});

const unit = (name: string, fips: string | undefined, rep: number[], expected = 200): Unit => ({ name, fips, rep, total: rep.reduce((a,b) => a+b, 0), expected } as Unit);
const contest = (units: Unit[]): Contest => ({ kind: 'HOU', state: 'AL', units, cands: [
  { name: 'Democrat', last: 'Democrat', party: 'D' }, { name: 'Republican', last: 'Republican', party: 'R' }, { name: 'Independent', last: 'Independent', party: 'I' },
] } as Contest);
const race = contest([
  unit('Lake (part 1)', '01001', [60, 30, 10]),
  unit('Lake (part 2)', '1001', [40, 40, 20], 300),
  unit('River (part 1)', undefined, [30, 50, 20]),
  unit('Lake', '01099', [2, 8, 0]),
  unit('Unrelated', undefined, [3, 7, 0]),
]);
check('Only matched district units contribute reported votes and public estimates', () => {
  const result = houseCountyResults(race, pieces[0]);
  assert.equal(result.available, true);
  assert.deepEqual(result.unitIndices, [0, 1]);
  assert.equal(result.unitCount, 2);
  assert.equal(result.source, 'fips');
  assert.deepEqual(result.votes, [100, 70, 30]);
  assert.equal(result.total, 200);
  assert.equal(result.expected, 500);
  assert.equal(result.pctIn, .4);
  assert.equal(result.remaining, 300);
  assert.deepEqual(result.percentages, [50, 35, 15]);
  assert.equal(result.leaderIndex, 0);
  assert.equal(result.marginVotes, 30);
  assert.equal(result.marginPct, 15);
});
check('Legacy name matching is exact and only used without FIPS', () => {
  const result = houseCountyResults(race, pieces[1]);
  assert.equal(result.source, 'name');
  assert.deepEqual(result.unitIndices, [2]);
  assert.equal(result.leaderIndex, 1);
  const legacy = houseCountyResults(contest([unit('  LAKE County (part) ', undefined, [1, 2, 0])]), pieces[0]);
  assert.equal(legacy.available, true);
  assert.equal(houseCountyResults(contest([unit('Lake', 'not-a-fips', [1, 2, 0])]), pieces[0]).available, false);
  assert.equal(houseCountyResults(contest([unit('Lake region', undefined, [1, 2, 0])]), pieces[0]).available, false);
});
check('Duplicate normalized names anywhere in the state disable legacy name matching', () => {
  const duplicate = { ...pieces[0], legacyNameMatchSafe: false };
  assert.equal(duplicate.legacyNameMatchSafe, false);
  assert.equal(houseCountyResults(contest([unit('Lake (part 1)', undefined, [1, 2, 0])]), duplicate).available, false);
  assert.equal(houseCountyResults(race, duplicate).available, true, 'Explicit FIPS remains valid despite duplicate names');
});
check('Missing county data stays unavailable with null totals, not fabricated zeros', () => {
  const result = houseCountyResults(contest([]), pieces[0]);
  assert.equal(result.available, false);
  for (const key of ['votes', 'percentages', 'total', 'expected', 'pctIn', 'remaining', 'leaderIndex', 'marginVotes', 'marginPct'] as const) assert.equal(result[key], null, key);
});
check('A different contest kind cannot supply House district county votes', () => {
  const other = { ...race, kind: 'PRES' as const };
  assert.equal(houseCountyResults(other, pieces[0]).available, false);
  const coverage = houseCountyCoverage(other, pieces);
  assert.equal(coverage.matchedTotal, 0);
  assert.equal(coverage.unmatchedTotal, 320);
});
check('Unreported and tied units do not invent a leader', () => {
  const unreported = houseCountyResults(contest([unit('Lake', '01001', [0, 0, 0])]), pieces[0]);
  assert.equal(unreported.available, true);
  assert.equal(unreported.total, 0);
  assert.equal(unreported.pctIn, 0);
  assert.equal(unreported.leaderIndex, null);
  assert.equal(unreported.marginVotes, null);
  const tied = houseCountyResults(contest([unit('Lake', '01001', [10, 10, 0])]), pieces[0]);
  assert.equal(tied.leaderIndex, null);
  assert.equal(tied.marginVotes, 0);
});
check('Public expected totals can be exceeded without revealing final counts', () => {
  const result = houseCountyResults(contest([unit('Lake', '01001', [60, 30, 10], 90)]), pieces[0]);
  assert.equal(result.pctIn, 1);
  assert.equal(result.remaining, 0);
  assert.equal(result.expected, 90);
  assert.equal(houseCountyResults(contest([unit('Lake', '01001', [0, 0, 0], 0)]), pieces[0]).pctIn, null);
});
check('All unmatched reporting areas remain visible separately and total votes are conserved', () => {
  const coverage = houseCountyCoverage(race, pieces);
  assert.equal(coverage.matchedTotal, 300);
  assert.equal(coverage.unmatchedTotal, 20);
  assert.deepEqual(coverage.unmatchedUnits.map(row => row.index), [3, 4]);
  assert.deepEqual(coverage.unmatchedUnits[0].votes, [2, 8, 0]);
  assert.equal(coverage.matchedTotal + coverage.unmatchedTotal, race.units.reduce((sum, unit) => sum + unit.total, 0));
});
check('No hidden results, future batches, model projections, or statewide calls are read', () => {
  const safe = contest([unit('Lake', '01001', [1, 2, 0])]);
  for (const key of ['finalVotes', 'winner', 'model', 'votes', 'total']) Object.defineProperty(safe, key, { get: () => { throw new Error(`Read forbidden ${key}`); } });
  Object.defineProperty(safe.units[0], 'batches', { get: () => { throw new Error('Read hidden future batches'); } });
  assert.equal(houseCountyResults(safe, pieces[0]).leaderIndex, 1);
  assert.equal(houseCountyCoverage(safe, pieces).matchedTotal, 3);
});

const originalFetch = globalThis.fetch;
try {
  let calls = 0;
  globalThis.fetch = (async (url: string) => {
    calls++;
    assert.equal(url, '/broadcast/house-counties-119/IN.json');
    return { ok: true, json: async () => assets.IN } as Response;
  }) as typeof fetch;
  const first = loadHouseCountyPieces('IN'), second = loadHouseCountyPieces('IN');
  assert.strictEqual(first, second, 'Concurrent requests share a single per-state load');
  assert.equal(calls, 1);
  assert.equal((await first)['IN-01'].length, 3);
  checks++;
  let attempts = 0;
  globalThis.fetch = async () => new Response(JSON.stringify(assets.AL), { status: ++attempts > 1 ? 200 : 503 });
  await assert.rejects(loadHouseCountyPieces('AL'), /could not be loaded/);
  assert((await loadHouseCountyPieces('AL'))['AL-01']);
  assert.equal(attempts, 2, 'A failed fetch can be retried');
  checks++;
  globalThis.fetch = (async () => { throw new Error('Invalid states must not fetch'); }) as typeof fetch;
  await assert.rejects(loadHouseCountyPieces('../IN'), /Invalid state/);
  checks++;
} finally {
  globalThis.fetch = originalFetch;
}

console.log(`House county results checks passed (${checks} cases).`);
