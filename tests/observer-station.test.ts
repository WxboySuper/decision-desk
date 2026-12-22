import { createHash } from 'node:crypto';
import { generateScenario } from '../src/sim/generate';
import { pickStation, STATIONS } from '../src/sim/data';

function equal(actual: unknown, expected: unknown, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function ok(value: unknown, message: string) { if (!value) throw new Error(message); }

for (const seed of [1, 7, 123456]) equal(pickStation(seed), pickStation(seed), `station selection repeats for ${seed}`);
equal(pickStation(5, { name: 'Custom Desk', color: '#123456', accent: '#ABCDEF' }), { ...pickStation(5), name: 'Custom Desk', color: '#123456', accent: '#ABCDEF' }, 'station overrides win');
ok(new Set(STATIONS.map(station => station.name)).size === STATIONS.length, 'station names must be unique');
for (const station of STATIONS) {
  ok(/^#[0-9A-Fa-f]{6}$/.test(station.color), `${station.name} needs a valid color`);
  ok(!station.accent || /^#[0-9A-Fa-f]{6}$/.test(station.accent), `${station.name} needs a valid accent`);
}

const options = { modes: { pres: true, sen: false, hou: false }, network: 'Beacon News', assist: 'analyst' as const };
// Golden hashes captured from the generator before observer metadata was added.
const golden: Record<string, string> = {
  'OBSERVER-BASE-1': '000f6207dd798959f89da66db127273d16af2c7647e7e026864e40764d3d8ce6',
  'OBSERVER-BASE-2': '881f14c8d070c46481448ed983abc828b07f3d6eed09163189d70c128501496e',
  'OBSERVER-BASE-3': 'e66dc0c8637f71e4e434e9977b9d729c30d030a78bd3fba09f0e0dd142fc27f9',
};
for (const seed of ['OBSERVER-BASE-1', 'OBSERVER-BASE-2', 'OBSERVER-BASE-3']) {
  const scenario = generateScenario({ ...options, seed });
  const hash = createHash('sha256').update(JSON.stringify(scenario)).digest('hex');
  if (golden[seed]) equal(hash, golden[seed], `${seed} retains its pre-observer scenario`);
}

const base = generateScenario({ ...options, seed: 'OBSERVER-STREAM-CHECK' });
const observed = generateScenario({ ...options, seed: 'OBSERVER-STREAM-CHECK', observer: { reckless: true } });
equal(observed.contests, base.contests, 'observer does not change contests or votes');
equal(observed.observer?.reckless, true, 'reckless setting is included');
ok(!!observed.observer?.station.name, 'observer station is resolved');
ok(!Object.hasOwn(base, 'observer'), 'default scenario has no observer field');

console.log('observer station tests passed');
