import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { DEFAULT_ROOM_OPTIONS, type PlayerInfo } from '../src/shared/protocol';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { SetupOptions } from '../src/sim/types';
import { houseCountyCoverage, type HouseCountyGeometry } from '../src/ui/houseCountyResults';
import { buildMpGame } from '../src/ui/mp/replay';
import { setupOf } from '../src/ui/saves';

const directory = new URL('../public/broadcast/house-counties-119/', import.meta.url);
const geometry = Object.assign({}, ...readdirSync(directory).filter(name => name.endsWith('.json')).map(name =>
  (JSON.parse(readFileSync(new URL(name, directory), 'utf8')) as { districts: HouseCountyGeometry }).districts,
)) as HouseCountyGeometry;
let checks = 0;
const check = (name: string, run: () => void) => { run(); checks++; console.log(`✓ ${name}`); };
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const observed = (game: Game) => ({
  t: game.t,
  contests: game.contests.map(race => ({
    id: race.id, votes: race.votes, total: race.total, pctIn: race.pctIn, model: race.model,
    units: race.units.map(unit => ({ name: unit.name, fips: unit.fips, expected: unit.expected, rep: unit.rep, total: unit.total, done: unit.done })),
  })),
});
function assertCoverage(game: Game, when: string) {
  for (const race of game.contests) {
    const pieces = geometry[race.label];
    assert(pieces?.length, `${race.id}: county geometry exists`);
    const coverage = houseCountyCoverage(race, pieces);
    assert.equal(coverage.unmatchedUnits.length, 0, `${race.id} ${when}: every reporting area is located`);
    assert(coverage.results.every(county => county.available && county.source === 'fips'), `${race.id} ${when}: every county has explicit FIPS reporting areas`);
    assert.equal(coverage.matchedTotal, race.total, `${race.id} ${when}: county votes conserve the district total`);
    assert.equal(coverage.unmatchedTotal, 0, `${race.id} ${when}: no unlocated votes`);
    assert.equal(sum(race.units.map(unit => unit.total)), race.total, `${race.id} ${when}: all reporting areas conserve the district total`);
    race.cands.forEach((_, index) => {
      const mapped = sum(coverage.results.map(county => county.votes?.[index] ?? 0));
      assert.equal(mapped, race.votes[index], `${race.id} ${when}: candidate ${index} county votes conserve reported votes`);
    });
  }
}

for (const generationVersion of [3, 4] as const) {
  const options: SetupOptions = { seed: 'HOUSE-COUNTY-GEOGRAPHY', generationVersion, houseGeographyVersion: 2, network: 'County test', modes: { pres: false, sen: false, hou: true }, assist: 'rookie', playMode: 'live' };
  const game = new Game(generateScenario(options));
  check(`v${generationVersion}: every House unit and county follow actual district membership`, () => {
    assert.equal(game.scenario.houseGeographyVersion, 2);
    assert.equal(game.contests.length, 435);
    assert.deepEqual(game.contests.map(race => race.label).sort(), Object.keys(geometry).sort());
    for (const race of game.contests) {
      const allowed = new Set(geometry[race.label].map(piece => piece.fips));
      for (const unit of race.units) {
        assert.match(unit.fips ?? '', /^\d{5}$/, `${race.id}: ${unit.name} has a county FIPS`);
        assert(allowed.has(unit.fips!), `${race.id}: ${unit.name} (${unit.fips}) belongs to the district`);
      }
      assert.deepEqual([...new Set(race.units.map(unit => unit.fips))].sort(), [...allowed].sort(), `${race.id}: every county portion has reporting areas`);
    }
    assertCoverage(game, 'before reporting');
    assert(game.contests.every(race => race.total === 0), 'county availability does not fabricate reported votes');
  });
  check(`v${generationVersion}: county candidate totals exactly conserve first and later reports`, () => {
    game.stepNextBatch();
    assert(game.contests.some(race => race.total > 0), 'first batch has reported votes');
    assertCoverage(game, 'first report');
    game.jumpTo(330);
    assert(game.contests.filter(race => race.total > 0).length > 1, 'later reports cover multiple districts');
    assertCoverage(game, 'later reports');
  });
  check(`v${generationVersion}: new snapshots and save setup retain county geography through restore and continuation`, () => {
    const setup = setupOf(game);
    assert.equal(setup.houseGeographyVersion, 2);
    const snapshot = JSON.parse(JSON.stringify(game.snapshot()));
    assert.equal(snapshot.houseGeographyVersion, 2);
    // Deliberately provide the old layout: restore must honor the snapshot's geography.
    const restored = Game.restore(generateScenario({ ...setup, houseGeographyVersion: 1 }), snapshot);
    assert.equal(restored.scenario.houseGeographyVersion, 2);
    assert.deepEqual(observed(restored), observed(game), 'new snapshot recovers the correct county identities and votes');
    game.jumpTo(1440); restored.jumpTo(1440);
    assert.deepEqual(observed(restored), observed(game), 'new save continues identically after restoring against an old layout');
    assertCoverage(restored, 'restored later reports');
  });
  check(`v${generationVersion}: unversioned older snapshots retain their reporting areas and votes`, () => {
    const { houseGeographyVersion: _newGeography, ...oldOptions } = options;
    const oldGame = new Game(generateScenario(oldOptions));
    oldGame.jumpTo(330);
    assert.equal(setupOf(oldGame).houseGeographyVersion, 1);
    const snapshot = JSON.parse(JSON.stringify(oldGame.snapshot()));
    delete snapshot.houseGeographyVersion;
    // An older save loaded while the app defaults to new geography still uses its original units.
    const restored = Game.restore(generateScenario(options), snapshot);
    assert.equal(restored.scenario.houseGeographyVersion ?? 1, 1);
    assert.deepEqual(observed(restored), observed(oldGame), 'legacy save retains original reporting area identities and totals');
    oldGame.jumpTo(1440); restored.jumpTo(1440);
    assert.deepEqual(observed(restored), observed(oldGame), 'legacy save continues without reallocating votes to counties');
    assert(oldGame.contests.some(race => houseCountyCoverage(race, geometry[race.label]).unmatchedUnits.length > 0), 'fixture exercises older unlocated reporting areas');
  });
}

const player: PlayerInfo = { id: 'county-host', name: 'County host', connected: true, host: true };
check('Multiplayer propagates new geography and preserves rooms without a geography version', () => {
  const options = { ...DEFAULT_ROOM_OPTIONS('HOUSE-COUNTY-ROOM'), modes: { pres: false, sen: false, hou: true } };
  const current = buildMpGame(options, player, []);
  assert.equal(current.scenario.houseGeographyVersion, 3);
  assertCoverage(current, 'new multiplayer room');
  const { houseGeographyVersion: _newGeography, ...oldOptions } = options;
  const legacy = buildMpGame(oldOptions, player, []);
  assert.equal(legacy.scenario.houseGeographyVersion ?? 1, 1);
  assert.equal(setupOf(legacy).houseGeographyVersion, 1);
  const explicitLegacy = buildMpGame({ ...oldOptions, houseGeographyVersion: 1 }, player, []);
  assert.deepEqual(observed(legacy), observed(explicitLegacy), 'absent room flag exactly preserves explicit legacy geography');
  assert(legacy.contests.some(race => houseCountyCoverage(race, geometry[race.label]).unmatchedUnits.length > 0));
});

console.log(`House county generation checks passed (${checks} cases).`);
