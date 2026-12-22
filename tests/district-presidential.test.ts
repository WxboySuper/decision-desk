import { strict as assert } from 'node:assert';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest, Scenario, SetupOptions } from '../src/sim/types';
import { contestDigest, scenarioDigest } from './support/scenario-digest';

// House geography 3 gives Maine and Nebraska districts the statewide presidential candidates and
// county-based votes. Version 2 must keep the old independent district draws byte for byte.
const setup = (seed: string, houseGeographyVersion: 2 | 3): SetupOptions => ({
  seed, network: 'Test', assist: 'analyst', playMode: 'live',
  modes: { pres: true, sen: true, gov: true, hou: true }, observer: {}, generationVersion: 5, houseGeographyVersion,
} as SetupOptions);

// DIST-11 has a third-party candidate, DIST-6 has a shake-up candidate and a late ballot window in ME or NE,
// DIST-54 has a late ballot window, DIST-32 has a photo finish in ME or NE.
const SEEDS = ['DIST-11', 'DIST-6', 'DIST-54', 'DIST-32', 'ME-NE-A'];
const DISTRICT_COUNT: Record<string, number> = { ME: 2, NE: 3 };

const cache = new Map<string, Scenario>();
const scenarioFor = (seed: string, version: 2 | 3) => {
  const key = `${seed}:${version}`;
  if (!cache.has(key)) cache.set(key, generateScenario(setup(seed, version)));
  return cache.get(key)!;
};
const statewide = (scenario: Scenario, abbr: string) => scenario.contests.find(c => c.kind === 'PRES' && c.state === abbr)!;
const districts = (scenario: Scenario, abbr: string) => scenario.contests
  .filter(c => c.kind === 'PRES_CD' && c.state === abbr)
  .sort((a, b) => a.id.localeCompare(b.id));
const sumBy = (values: number[]) => values.reduce((total, value) => total + value, 0);
const marginOf = (contest: Contest, units = contest.units) => {
  const expected = sumBy(units.map(unit => unit.expected));
  return sumBy(units.map(unit => unit.expected * (unit.prior[0] - unit.prior[1]) * 100)) / Math.max(1, expected);
};

let checks = 0;
const check = (name: string, run: () => void) => { run(); checks++; console.log(`✓ ${name}`); };

check('version 3 districts use the statewide candidates in the same order', () => {
  for (const seed of SEEDS) {
    const scenario = scenarioFor(seed, 3);
    assert.equal(scenario.houseGeographyVersion, 3, `${seed}: the scenario records geography 3`);
    for (const abbr of Object.keys(DISTRICT_COUNT)) {
      const state = statewide(scenario, abbr);
      const cds = districts(scenario, abbr);
      assert.equal(cds.length, DISTRICT_COUNT[abbr], `${seed} ${abbr}: district count`);
      for (const cd of cds) {
        assert.equal(JSON.stringify(cd.cands), JSON.stringify(state.cands), `${seed} ${cd.id}: candidates match ${state.id}`);
      }
    }
  }
});

check('version 3 district units partition each statewide county batch exactly', () => {
  for (const seed of SEEDS) {
    const scenario = scenarioFor(seed, 3);
    for (const abbr of Object.keys(DISTRICT_COUNT)) {
      const state = statewide(scenario, abbr);
      const cds = districts(scenario, abbr);
      for (const unit of state.units) {
        assert.ok(unit.fips, `${seed} ${abbr} ${unit.name}: statewide county has a FIPS code`);
        const parts = cds.flatMap(cd => cd.units.filter(part => part.fips === unit.fips));
        assert.ok(parts.length >= 1, `${seed} ${abbr} ${unit.name}: a district holds the county`);
        assert.equal(sumBy(parts.map(part => part.expected)), unit.expected, `${seed} ${abbr} ${unit.name}: expected turnout adds up`);
        for (const part of parts) assert.equal(part.batches.length, unit.batches.length, `${seed} ${abbr} ${unit.name}: same batch count`);
        unit.batches.forEach((batch, index) => {
          for (const part of parts) {
            assert.equal(part.batches[index].t, batch.t, `${seed} ${abbr} ${unit.name}: batch ${index} keeps its time`);
            assert.equal(part.batches[index].type, batch.type, `${seed} ${abbr} ${unit.name}: batch ${index} keeps its type`);
          }
          batch.votes.forEach((votes, candidate) => {
            const split = sumBy(parts.map(part => part.batches[index].votes[candidate]));
            assert.equal(split, votes, `${seed} ${abbr} ${unit.name}: batch ${index} candidate ${candidate} adds up`);
          });
        });
      }
    }
  }
});

check('version 3 district totals add up to the statewide contest and derive their own results', () => {
  for (const seed of SEEDS) {
    const scenario = scenarioFor(seed, 3);
    for (const abbr of Object.keys(DISTRICT_COUNT)) {
      const state = statewide(scenario, abbr);
      const cds = districts(scenario, abbr);
      const totals = state.cands.map((_, candidate) => sumBy(cds.map(cd => cd.finalVotes[candidate])));
      assert.deepEqual(totals, state.finalVotes, `${seed} ${abbr}: district votes add up to statewide votes`);
      for (const cd of cds) {
        const recomputed = cd.cands.map((_, candidate) => sumBy(cd.units.flatMap(unit => unit.batches.map(batch => batch.votes[candidate]))));
        assert.deepEqual(cd.finalVotes, recomputed, `${seed} ${cd.id}: finalVotes come from the units`);
        assert.equal(cd.winner, cd.finalVotes.indexOf(Math.max(...cd.finalVotes)), `${seed} ${cd.id}: winner from finalVotes`);
        const priorState = cd.cands.map((_, candidate) => sumBy(cd.units.map(unit => unit.expected * unit.prior[candidate])) / Math.max(1, sumBy(cd.units.map(unit => unit.expected))));
        cd.priorState.forEach((share, candidate) => assert.ok(Math.abs(share - priorState[candidate]) < 1e-9, `${seed} ${cd.id}: priorState comes from the units`));
        assert.ok(Number.isFinite(cd.forecast?.margin), `${seed} ${cd.id}: forecast margin is a number`);
        const expectedForecast = (state.forecast?.margin ?? 0) + marginOf(cd) - marginOf(state);
        assert.ok(Math.abs((cd.forecast?.margin ?? 0) - expectedForecast) < 1e-9, `${seed} ${cd.id}: forecast moves by the county prior gap`);
        assert.ok(cd.polls.every(poll => poll.shares.length === cd.cands.length), `${seed} ${cd.id}: polls cover every candidate`);
      }
    }
  }
});

check('version 3 keeps the statewide presidential contest and every other race as version 2', () => {
  for (const seed of SEEDS) {
    const older = scenarioFor(seed, 2);
    const current = scenarioFor(seed, 3);
    const olderOther = older.contests.filter(c => c.kind !== 'PRES_CD').map(c => [c.id, contestDigest(c)]);
    const currentOther = current.contests.filter(c => c.kind !== 'PRES_CD').map(c => [c.id, contestDigest(c)]);
    assert.equal(JSON.stringify(currentOther), JSON.stringify(olderOther), `${seed}: non-district races unchanged`);
  }
});

check('the late and photo-finish windows used in the checks really reach Maine or Nebraska', () => {
  const details = (seed: string) => (scenarioFor(seed, 3).lab?.storylineDetails ?? [])
    .filter(detail => ['lateBallotWindow', 'photoFinish'].includes(detail.kind) && detail.states.some(state => state === 'ME' || state === 'NE'))
    .map(detail => detail.kind);
  assert.ok(details('DIST-6').includes('lateBallotWindow'), 'DIST-6 has a late ballot window in ME or NE');
  assert.ok(details('DIST-54').includes('lateBallotWindow'), 'DIST-54 has a late ballot window in ME or NE');
  assert.ok(details('DIST-32').includes('photoFinish'), 'DIST-32 has a photo finish in ME or NE');
});

check('version 2 output is unchanged', () => {
  // Recorded before the district change: these must not move.
  const recorded: Record<string, string> = {
    'DIGEST-0': '15f7ad4547b0aa49cf324771279f4213596fec836fac0c0537dbc05d5d83e763',
    'ME-NE-A': 'cf232ba9583c289ff40c2c3c3176b74bf252dcb146e601c7b8a749cf6742aa1f',
    'ME-NE-B': 'a1fd2e232a8b6d3443a89803fa147c5215deb893feed2057f68771ed9459d22a',
    'CHAOS-SEED-7': '1901057fae2fb15c704f823a0693ecfce260d062efaab00c16bbabfec2e199f8',
    'SHAKEUP-9': '3c455640faf32c6692832ee804812f08d7300e1bba71e7cfc9ef1eba46b123d8',
    'DIST-11': '45c05cbec14d453723595ccfe69403ca00f4f39bcd92bb7b0e39aecdc653f214',
    'DIST-6': 'f478b6ae4950f85e7d5204b1d9494210bf3324c4ce6a3b056d167ea19dd11b20',
    'DIST-54': '595057c52bdb336c3d15df316e7d9bfb67c8149b8c6c7bc6d9ca321abdfca98b',
    'DIST-32': 'e2436278e32d3d80ef47f58ac74873cc4bda89dc916fd9fb5202bdb481ed57d4',
  };
  for (const [seed, digest] of Object.entries(recorded)) {
    assert.equal(scenarioDigest(scenarioFor(seed, 2)), digest, `${seed}: version 2 digest`);
  }
});

check('version 3 saves restore and continue identically, even against an older layout', () => {
  const options = setup('DIST-11', 3);
  const game = new Game(generateScenario(options));
  game.jumpTo(330);
  const snapshot = JSON.parse(JSON.stringify(game.snapshot()));
  assert.equal(snapshot.houseGeographyVersion, 3, 'the snapshot records geography 3');
  const observed = (run: Game) => run.contests.map(race => [race.id, race.votes, race.total, race.pctIn]);
  // The old layout is handed in on purpose: restore must rebuild the geography the snapshot recorded.
  const restored = Game.restore(generateScenario({ ...options, houseGeographyVersion: 2 }), snapshot);
  assert.equal(restored.scenario.houseGeographyVersion, 3);
  game.jumpTo(1440);
  restored.jumpTo(1440);
  assert.equal(JSON.stringify(observed(restored)), JSON.stringify(observed(game)), 'version 3 save continues identically');
});

console.log(`${checks} district presidential checks passed`);
