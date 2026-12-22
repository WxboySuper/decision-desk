import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { hashSeed, makeRng } from '../src/sim/rng';
import type { Contest, SetupOptions } from '../src/sim/types';

function ok(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function equal(actual: unknown, expected: unknown, message: string) { if (!Object.is(actual, expected)) throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`); }
function options(seed: string, version: 4 | 5, all = false, difficulty: SetupOptions['difficulty'] = 'chaos'): SetupOptions {
  return { seed, generationVersion: version, difficulty, modes: all ? { pres: true, sen: true, hou: true, gov: true } : { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst' };
}
function evByWinner(contests: Contest[]): Map<number, number> {
  const result = new Map<number, number>();
  for (const contest of contests.filter(contest => contest.kind === 'PRES' || contest.kind === 'PRES_CD')) result.set(contest.winner, (result.get(contest.winner) ?? 0) + contest.ev);
  return result;
}

const found = new Map<string, { seed: string; scenario: ReturnType<typeof generateScenario> }>();
let ordinary: { seed: string; v4: ReturnType<typeof generateScenario>; v5: ReturnType<typeof generateScenario> } | undefined;
for (let index = 0; index < 1800 && (found.size < 4 || !ordinary); index++) {
  const seed = `shakeup-v5-${index}`;
  const scenario = generateScenario(options(seed, 5));
  if (scenario.shakeup && !found.has(scenario.shakeup.flavor)) found.set(scenario.shakeup.flavor, { seed, scenario });
  if (!scenario.shakeup && !ordinary) ordinary = { seed, v4: generateScenario(options(seed, 4)), v5: scenario };
}
for (const flavor of ['spoiler', 'deadlock', 'plurality', 'majority']) ok(found.has(flavor), `failed to find ${flavor} seed`);
ok(ordinary, 'failed to find an ordinary v5 night');
for (const [flavor, value] of found) found.set(flavor, { ...value, scenario: generateScenario(options(value.seed, 5, true)) });
const normalizeVersion = (scenario: ReturnType<typeof generateScenario>) => ({ ...scenario, generationVersion: undefined });
equal(JSON.stringify(normalizeVersion(ordinary.v5)), JSON.stringify(normalizeVersion(ordinary.v4)), 'v5 without shake-up must match v4 output');
const repeated = generateScenario(options(ordinary.seed, 5));
equal(JSON.stringify(repeated), JSON.stringify(ordinary.v5), 'v5 generation is deterministic');

const spoiler = found.get('spoiler')!.scenario;
const spoilerCandidate = spoiler.shakeup!.candidates[0];
const presidential = spoiler.contests.filter(contest => contest.kind === 'PRES');
ok(presidential.some(contest => (contest.pollAvg?.[spoilerCandidate.index] ?? 0) > .015 && (contest.pollAvg?.[spoilerCandidate.index] ?? 0) < .08), 'forecast polls hint at the candidate without revealing the truth share');
const totalVotes = presidential.reduce((sum, contest) => sum + contest.finalVotes.reduce((a, b) => a + b, 0), 0);
const minorVotes = presidential.reduce((sum, contest) => sum + (contest.finalVotes[spoilerCandidate.index] ?? 0), 0);
ok(minorVotes / totalVotes >= .05 && minorVotes / totalVotes <= .12, 'spoiler should poll 5% to 12% nationally');
ok(presidential.filter(contest => contest.winner === spoilerCandidate.index).length >= 1, 'spoiler should carry one or more states');
const deadlock = found.get('deadlock')!.scenario;
const deadlockEngine = new Game(deadlock);
deadlockEngine.finishAll();
const deadlockEv = evByWinner(deadlock.contests);
ok((deadlockEv.get(0) ?? 0) < 270 && (deadlockEv.get(1) ?? 0) < 270, `deadlock must leave D and R below 270 after all batches (D=${deadlockEv.get(0) ?? 0}, R=${deadlockEv.get(1) ?? 0})`);
const deadlockIndex = deadlock.shakeup!.candidates[0].index;
ok((deadlockEv.get(deadlockIndex) ?? 0) >= 20 && (deadlockEv.get(deadlockIndex) ?? 0) <= 60, 'deadlock candidate carries 20 to 60 EV');
ok(deadlock.shakeup!.candidates[0].strongholds.length <= 4, 'deadlock candidate uses at most four stronghold states');
ok((deadlockEv.get(deadlockIndex) ?? 0) < 270, 'deadlock candidate also stays below 270');
const plurality = found.get('plurality')!.scenario;
const pluralityIndex = plurality.shakeup!.candidates[0].index;
const pluralityEv = evByWinner(plurality.contests);
ok((pluralityEv.get(pluralityIndex) ?? 0) > Math.max(pluralityEv.get(0) ?? 0, pluralityEv.get(1) ?? 0), 'plurality candidate must lead in electoral votes');
ok((pluralityEv.get(pluralityIndex) ?? 0) < 270, 'plurality candidate must stay below 270');
const majority = found.get('majority')!.scenario;
const majorityIndex = majority.shakeup!.candidates[0].index;
ok((evByWinner(majority.contests).get(majorityIndex) ?? 0) >= 270, 'majority candidate must win at least 270 EV');
for (const { scenario } of found.values()) ok(scenario.shakeup!.candidates[0].strongholds.includes(scenario.shakeup!.candidates[0].homeState), 'candidate home state is a stronghold');
ok(Object.keys(majority.shakeup!).includes('summary') && majority.lab!.storylines.some(storyline => storyline.startsWith('shakeup:')), 'shake-up summary must be available to the lab reveal');
const downBallot = majority.contests.filter(contest => majority.shakeup!.downBallot.includes(contest.id));
ok(downBallot.length <= 9, 'down-ballot shake-up count must stay in the requested range');
ok(downBallot.filter(contest => contest.kind === 'HOU').length <= 6, 'at most six House races get a shake-up');
ok(downBallot.filter(contest => contest.kind === 'SEN').length <= 2, 'at most two Senate races get a shake-up');
for (const race of downBallot) ok(race.finalVotes.reduce((sum, votes) => sum + votes, 0) > 0, `${race.id} retains countable batch votes`);

const deadlockSeeds: string[] = [];
for (let index = 0; index < 10000 && deadlockSeeds.length < 30; index++) {
  const seed = `shakeup-deadlock-regression-${index}`;
  const shakeRng = makeRng(hashSeed(`${seed}:shakeup:5`));
  if (!shakeRng.chance(.09)) continue;
  const flavor = shakeRng.pick(['spoiler', 'spoiler', 'spoiler', 'deadlock', 'deadlock', 'deadlock', 'plurality', 'plurality', 'majority', 'majority'] as const);
  if (flavor === 'deadlock') deadlockSeeds.push(seed);
}
equal(deadlockSeeds.length, 30, 'find 30 deterministic deadlock seeds from the shake-up RNG stream');
let leaderTotal = 0;
for (const seed of deadlockSeeds) for (const difficulty of ['normal', 'chaos'] as const) {
  const scenario = generateScenario(options(seed, 5, false, difficulty));
  equal(scenario.shakeup?.flavor, 'deadlock', `${seed} remains a deadlock at ${difficulty}`);
  const ev = evByWinner(scenario.contests);
  const dEv = ev.get(0) ?? 0, rEv = ev.get(1) ?? 0;
  const minorIndex = scenario.shakeup!.candidates[0].index;
  const minorEv = ev.get(minorIndex) ?? 0;
  ok(dEv < 270 && rEv < 270, `${seed} ${difficulty} leaves both major parties below 270`);
  ok(Math.min(dEv, rEv) >= 190, `${seed} ${difficulty} keeps both major parties plausible`);
  ok(minorEv >= 20 && minorEv <= 60, `${seed} ${difficulty} keeps minor-party EV between 20 and 60`);
  leaderTotal += Math.max(dEv, rEv);
}
console.log(`deadlock sweep: ${deadlockSeeds.length * 2}/${deadlockSeeds.length * 2} pass; mean major-party leader=${(leaderTotal / (deadlockSeeds.length * 2)).toFixed(1)} EV`);
const allDifficultySeeds: string[] = [];
for (let index = 0; index < 30000 && allDifficultySeeds.length < 3; index++) {
  const seed = `shakeup-deadlock-all-difficulties-${index}`;
  const shakeRng = makeRng(hashSeed(`${seed}:shakeup:5`));
  if (!shakeRng.chance(.04)) continue;
  if (shakeRng.pick(['spoiler', 'spoiler', 'spoiler', 'deadlock', 'deadlock', 'deadlock', 'plurality', 'plurality', 'majority', 'majority'] as const) === 'deadlock') allDifficultySeeds.push(seed);
}
equal(allDifficultySeeds.length, 3, 'find deadlock seeds that trigger at Calm difficulty');
for (const seed of allDifficultySeeds) for (const difficulty of ['calm', 'normal', 'wild', 'chaos'] as const) for (const allModes of [false, true]) {
  const scenario = generateScenario(options(seed, 5, allModes, difficulty));
  equal(scenario.shakeup?.flavor, 'deadlock', `${seed} remains a deadlock at ${difficulty}`);
  const ev = evByWinner(scenario.contests);
  const dEv = ev.get(0) ?? 0, rEv = ev.get(1) ?? 0;
  const minorEv = ev.get(scenario.shakeup!.candidates[0].index) ?? 0;
  ok(dEv < 270 && rEv < 270, `${seed} ${difficulty} ${allModes ? 'all modes' : 'presidential only'} leaves both majors below 270`);
  ok(Math.min(dEv, rEv) >= 190, `${seed} ${difficulty} ${allModes ? 'all modes' : 'presidential only'} keeps both majors plausible`);
  ok(minorEv >= 20 && minorEv <= 60, `${seed} ${difficulty} ${allModes ? 'all modes' : 'presidential only'} keeps minor EV between 20 and 60`);
}
console.log(`all-mode/all-difficulty deadlock sweep: ${allDifficultySeeds.length * 8}/${allDifficultySeeds.length * 8} pass`);
console.log(`v5 shake-up flavors: ${[...found].map(([flavor, value]) => `${flavor}=${value.seed}`).join(', ')}; ordinary=${ordinary.seed}`);
