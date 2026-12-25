import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { RANDOM_NIGHT_DIFFICULTIES, resolveDifficultyChoice, resolveRecklessChoice } from '../src/sim/random-night';
import type { Scenario, SetupOptions } from '../src/sim/types';
import { setupOf } from '../src/ui/saves';
import { DEFAULT_ROOM_OPTIONS, canJoinRoom, MP_PROTOCOL_VERSION } from '../src/shared/protocol';
import { readBroadcastOptions } from '../src/shared/broadcast';

const base = (seed: string, extra: Partial<SetupOptions> = {}): SetupOptions => ({
  seed, generationVersion: 4, houseGeographyVersion: 2, modes: { pres: true, sen: false, hou: false, gov: false },
  network: 'Random Night', assist: 'analyst', playMode: 'live', turnMinutes: 2, ...extra,
});
/** Everything the night is, minus the bookkeeping that says which settings were Random. */
const nightOf = (scenario: Scenario) => JSON.stringify({ ...scenario, randomized: undefined });
const station = { name: 'Test Desk' };

// The resolver is cheap, so check it across many seeds: every difficulty and both desks must come up.
const seeds = Array.from({ length: 400 }, (_, i) => `SEED${i.toString(36).toUpperCase()}`);
const difficulties = new Set(seeds.map(seed => resolveDifficultyChoice(seed, 'random')));
assert.deepEqual([...difficulties].sort(), [...RANDOM_NIGHT_DIFFICULTIES].sort(), 'every difficulty can be picked at random');
const deskValues = new Set(seeds.map(seed => resolveRecklessChoice(seed, 'random')));
assert.deepEqual([...deskValues].sort(), [false, true], 'both desks can be picked at random');

// Explicit values pass through unchanged, and the seed alone decides the pick.
for (const seed of seeds.slice(0, 20)) {
  assert.equal(resolveDifficultyChoice(seed, 'wild'), 'wild');
  assert.equal(resolveDifficultyChoice(seed, undefined), 'normal');
  assert.equal(resolveRecklessChoice(seed, true), true);
  assert.equal(resolveRecklessChoice(seed, false), false);
  assert.equal(resolveRecklessChoice(seed, undefined), false);
  assert.equal(resolveDifficultyChoice(seed, 'random'), resolveDifficultyChoice(seed, 'random'));
}

// Same seed + Random gives the same night twice, and that night is the explicit resolved one.
for (const seed of ['RANDOM1', 'SHAKEUP219', 'SHAKEUP70']) {
  const randomOptions = () => base(seed, { difficulty: 'random', observer: { reckless: 'random', station } });
  const first = generateScenario(randomOptions());
  const second = generateScenario(randomOptions());
  assert.equal(nightOf(first), nightOf(second), `${seed}: Random replays the same night`);
  const explicit = generateScenario(base(seed, {
    difficulty: resolveDifficultyChoice(seed, 'random'),
    observer: { reckless: resolveRecklessChoice(seed, 'random'), station },
  }));
  assert.equal(nightOf(first), nightOf(explicit), `${seed}: Random equals the explicit resolved night`);
  assert.deepEqual(first.randomized, { difficulty: true, desk: true });
  assert.equal(explicit.randomized, undefined, `${seed}: explicit options are not marked random`);
  assert.equal(first.observer?.reckless, resolveRecklessChoice(seed, 'random'));
  const picked = resolveDifficultyChoice(seed, 'random');
  assert.equal(first.difficulty, picked === 'normal' ? undefined : picked, `${seed}: scenario records the resolved difficulty`);
}

// Explicit choices keep their existing scenario and carry no random marker.
const explicitWild = generateScenario(base('RANDOM1', { difficulty: 'wild', observer: { reckless: true, station } }));
assert.equal(explicitWild.randomized, undefined);
assert.equal(explicitWild.difficulty, 'wild');
assert.equal(explicitWild.observer?.reckless, true);
assert.equal(nightOf(explicitWild), nightOf(generateScenario(base('RANDOM1', { difficulty: 'wild', observer: { reckless: true, station } }))));

// A save keeps Random, so it reloads the same night and still hides it.
const randomOptions = base('SHAKEUP70', { difficulty: 'random', observer: { reckless: 'random', station } });
const saved = setupOf(new Game(generateScenario(randomOptions)));
assert.equal(saved.difficulty, 'random');
assert.equal(saved.observer?.reckless, 'random');
assert.equal(nightOf(generateScenario(saved)), nightOf(generateScenario(randomOptions)), 'a saved Random night reloads identically');

// Rooms: an older client must not be sent a Random room.
assert.equal(MP_PROTOCOL_VERSION, 21);
const randomRoom = { ...DEFAULT_ROOM_OPTIONS('RANDOM1'), generationVersion: 5 as const, difficulty: 'random' as const };
assert.equal(canJoinRoom(randomRoom, 18), false, 'protocol 18 clients cannot join a Random room');
assert.equal(canJoinRoom(randomRoom, 19), true);
assert.equal(canJoinRoom({ ...DEFAULT_ROOM_OPTIONS('RANDOM1'), generationVersion: 4, difficulty: 'wild', houseGeographyVersion: 2 }, 17), true, 'existing difficulties still join on protocol 17');
const randomWatch = { ...DEFAULT_ROOM_OPTIONS('RANDOM1'), generationVersion: 5 as const, watch: { observer: { reckless: 'random' as const } } };
assert.equal(canJoinRoom(randomWatch, 18), false, 'protocol 18 clients cannot join a Random desk room');
assert.equal(canJoinRoom(randomWatch, 19), true);
assert.equal(readBroadcastOptions({ broadcast: { version: 1, deskMode: 'ai', observer: { reckless: 'random' } } } as never) !== null, true);
assert.equal(readBroadcastOptions({ broadcast: { version: 1, deskMode: 'ai', observer: { reckless: 'sometimes' } } } as never), null);

console.log('random night: passed');
