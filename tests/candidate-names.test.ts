import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { normalizePresidentialNames, PRESIDENTIAL_NAME_LIMIT } from '../src/sim/candidate-names';
import type { Scenario, SetupOptions } from '../src/sim/types';
import { makeRecord } from '../src/ui/saves';
import { buildMpGame } from '../src/ui/mp/replay';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';

const assert = {
  ok(value: unknown, message = 'expected a truthy value') { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'values must match') { if (!Object.is(actual, expected)) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); },
  deepEqual(actual: unknown, expected: unknown, message = 'structures must match') { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message); },
};

const setup: SetupOptions = { seed: 'CUSTOM-NOMINEES', network: 'Test Desk', assist: 'rookie', modes: { pres: true, sen: true, hou: true }, playMode: 'turn' };
const defaults = generateScenario(setup);
const blank = generateScenario({ ...setup, presidentialCandidates: { D: ' \t ', R: '\n' } });
assert.deepEqual(blank, defaults, 'blank names preserve the exact seeded scenario, including legacy district names');
assert.deepEqual(normalizePresidentialNames({ D: '  María   O’Neill  ', R: ' Alex\nExample Jr. ', I: 'Ignored' }), { D: 'María O’Neill', R: 'Alex Example Jr.' });
assert.equal(normalizePresidentialNames({ D: null, R: 42 }), undefined);
assert.equal(normalizePresidentialNames({ D: 'X'.repeat(100) })!.D!.length, PRESIDENTIAL_NAME_LIMIT);

const custom = generateScenario({ ...setup, presidentialCandidates: { D: '  María   O’Neill ', R: 'Alex Example Jr.' } });
const presRaces = custom.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD');
assert.equal(presRaces.length, 56);
for (const contest of presRaces) {
  assert.equal(contest.cands.find(c => c.party === 'D')!.name, 'María O’Neill', `${contest.id} shares the Democratic nominee`);
  assert.equal(contest.cands.find(c => c.party === 'D')!.last, 'O’Neill');
  assert.equal(contest.cands.find(c => c.party === 'R')!.name, 'Alex Example Jr.', `${contest.id} shares the Republican nominee`);
  assert.equal(contest.cands.find(c => c.party === 'R')!.last, 'Example Jr.');
}
function withoutNames(scenario: Scenario) {
  const copy = structuredClone(scenario);
  delete copy.presidentialCandidates;
  for (const contest of copy.contests) contest.cands = contest.cands.map(({ name: _name, last: _last, ...candidate }) => ({ ...candidate, name: '', last: '' }));
  return copy;
}
assert.deepEqual(withoutNames(custom), withoutNames(defaults), 'renaming never changes random draws, contests, votes, winner, polls, or reporting times');
assert.deepEqual(custom.contests.filter(c => c.kind === 'SEN' || c.kind === 'HOU'), defaults.contests.filter(c => c.kind === 'SEN' || c.kind === 'HOU'), 'congressional races remain entirely unchanged');
const partial = generateScenario({ ...setup, presidentialCandidates: { D: 'Cher' } });
for (const [index, contest] of partial.contests.entries()) {
  if (contest.kind !== 'PRES' && contest.kind !== 'PRES_CD') continue;
  assert.equal(contest.cands[0].last, 'Cher', 'a single-word name remains usable');
  assert.deepEqual(contest.cands.slice(1), defaults.contests[index].cands.slice(1), 'blank Republican and third-party names remain seeded');
}
const congressSetup = { ...setup, modes: { pres: false, sen: true, hou: true } };
assert.deepEqual(generateScenario({ ...congressSetup, presidentialCandidates: { D: 'Ignored' } }), generateScenario(congressSetup), 'turning off President coverage ignores retained input values');

const game = new Game(custom);
game.endTurn();
const first = game.contests.find(contest => contest.kind === 'PRES' && contest.closeT <= game.t)!;
assert.ok(game.call(first.id, 0).ok);
const record = JSON.parse(JSON.stringify(makeRecord(game, 'Custom nominees')));
assert.deepEqual(record.setup.presidentialCandidates, { D: 'María O’Neill', R: 'Alex Example Jr.' });
const restored = Game.restore(generateScenario(record.setup), record.snapshot);
assert.deepEqual(restored.snapshot(), game.snapshot(), 'exported/imported saves retain the complete game state');
assert.deepEqual(restored.contests.map(c => c.cands), game.contests.map(c => c.cands), 'save regeneration restores custom names for statewide and district candidates');
const snapshotOnly = Game.restore(generateScenario(setup), JSON.parse(JSON.stringify(game.snapshot())));
assert.deepEqual(snapshotOnly.contests.map(c => c.cands), game.contests.map(c => c.cands), 'snapshot metadata also retains names when the caller regenerates only from the seed');

const oldCustom = new Game(generateScenario({ ...setup, generationVersion: 1, presidentialCandidates: { D: 'Legacy Name' } }));
const migrated = Game.restore(generateScenario(setup), JSON.parse(JSON.stringify(oldCustom.snapshot())));
assert.equal(migrated.scenario.generationVersion, 1);
assert.equal(migrated.contests.find(c => c.id === 'PRES-OH')!.cands[0].name, 'Legacy Name', 'generation fallback retains custom names');
const oldDefault = new Game(generateScenario({ ...setup, generationVersion: 1 }));
const oldRestored = Game.restore(generateScenario(setup), JSON.parse(JSON.stringify(oldDefault.snapshot())));
assert.deepEqual(oldRestored.contests.map(c => c.cands), oldDefault.contests.map(c => c.cands), 'old saves without name metadata retain their original seeded candidates');

// Existing rooms do not receive local single-player customization. All clients regenerate the same nominees.
const room = DEFAULT_ROOM_OPTIONS('NOMINEE-ROOM');
const a = { id: 'a', name: 'Desk A', host: true, connected: true };
const b = { id: 'b', name: 'Desk B', host: false, connected: true };
const playerA = buildMpGame(room, a, [b]);
const playerB = buildMpGame(JSON.parse(JSON.stringify(room)), b, [a]);
assert.deepEqual(playerA.contests.map(c => c.cands), playerB.contests.map(c => c.cands), 'multiplayer clients and rejoining clients keep identical generated candidates');
assert.equal(playerA.scenario.presidentialCandidates, undefined);

console.log('Custom presidential candidate names passed: deterministic generation, all 56 presidential contests, saves, old saves, and multiplayer compatibility.');
