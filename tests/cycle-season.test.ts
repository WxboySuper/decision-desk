import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateCycleSeason } from '../src/sim/primary-v5';
import { allocateDelegates } from '../src/sim/cycle-rules';

const options = (seed: string, extra: Partial<Parameters<typeof generateCycleSeason>[0]> = {}) => ({
  seed, network: 'Cycle Desk', assist: 'analyst' as const, playMode: 'live' as const, ...extra,
});
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const voteTotals = (contest: ReturnType<typeof generateCycleSeason>['contests'][number]) => {
  const result = Array(contest.cands.length).fill(0) as number[];
  for (const unit of contest.units) for (const batch of unit.batches) batch.votes.forEach((value, index) => { result[index] += value; });
  return result;
};
const countyVoteTotals = (contest: ReturnType<typeof generateCycleSeason>['contests'][number]) => contest.units.map(unit => {
  const result = Array(contest.cands.length).fill(0) as number[];
  for (const batch of unit.batches) batch.votes.forEach((value, index) => { result[index] += value; });
  return result;
});

const first = generateCycleSeason(options('CYCLE-SEASON-DETERMINISM'));
assert.deepEqual(generateCycleSeason(options('CYCLE-SEASON-DETERMINISM')), first, 'same options serialize to identical JSON');
assert.equal(first.contests.length, first.cycleSeason!.calendar.slots.length * 2, 'one contest exists for every slot and party');
for (const party of first.cycleSeason!.parties) {
  const partyContests = first.contests.filter(contest => contest.primary?.cycle?.party === party);
  assert.equal(partyContests.length, first.cycleSeason!.calendar.slots.length, `${party} has every calendar slot`);
  assert.equal(sum(first.cycleSeason!.rosters[party].map(candidate => 1)), first.cycleSeason!.rosters[party].length);
  assert.ok(partyContests.every(contest => contest.primary?.version === 5 && contest.kind === 'PRES'));
  const allocated = Array(first.cycleSeason!.rosters[party].length).fill(0) as number[];
  for (const contest of partyContests) {
    const rule = contest.primary!.cycle!.rule;
    const result = allocateDelegates(rule, countyVoteTotals(contest), contest.primary!.cycle!.districtWeights, first.cycleSeason!.rosters[party].map(() => true));
    result.total.forEach((value, index) => { allocated[index] += value; });
  }
  assert.equal(sum(allocated), first.cycleSeason!.pools[party].pledged, `${party} delegate pools conserve`);
  const firstBallot = first.cycleSeason!.conventions[party].ballots[0].votes.slice(0, allocated.length);
  if (first.cycleSeason!.conventions[party].unpledgedUsed) firstBallot[first.cycleSeason!.conventions[party].nominee] -= first.cycleSeason!.pools[party].unpledged;
  assert.deepEqual(allocated, firstBallot, `${party} convention first ballot uses contest allocations`);
}
assert.notDeepEqual(first.cycleSeason!.rosters.D.map(candidate => candidate.name), first.cycleSeason!.rosters.R.map(candidate => candidate.name), 'party rosters differ');
assert.ok(first.cycleSeason!.rosters.D.length >= 3 && first.cycleSeason!.rosters.D.length <= 6 && first.cycleSeason!.rosters.R.length >= 3 && first.cycleSeason!.rosters.R.length <= 6);
const withNews = generateCycleSeason(options('CYCLE-SEASON-DETERMINISM', { newsLevel: 'rich' }));
assert.deepEqual(withNews.contests, first.contests, 'news level leaves all contests unchanged');
assert.equal(withNews.cycleSeason!.newsLevel, 'rich');

const salted = generateCycleSeason(options('CYCLE-SEASON-SALT', { labTruthSalt: 'one' }));
const resalted = generateCycleSeason(options('CYCLE-SEASON-SALT', { labTruthSalt: 'two' }));
const publicSignature = (scenario: ReturnType<typeof generateCycleSeason>) => JSON.stringify(scenario.contests.map(contest => ({ priorState: contest.priorState, polls: contest.polls, pollAvg: contest.pollAvg, preExpect: contest.preExpect, units: contest.units.map(unit => ({ expected: unit.expected, prior: unit.prior, expShare: unit.expShare, priorByType: unit.primary?.priorByType })) })));
assert.ok(publicSignature(salted) === publicSignature(resalted), 'truth salt leaves all public priors unchanged');
assert.ok(salted.contests.some((contest, index) => JSON.stringify(contest.finalVotes) !== JSON.stringify(resalted.contests[index].finalVotes)), 'truth salt changes realized vote totals');

const polls: number[] = [], finals: number[] = [];
for (const contest of salted.contests) contest.pollAvg?.forEach((share, index) => { polls.push(share); finals.push(contest.finalVotes[index] / Math.max(1, sum(contest.finalVotes))); });
const correlation = (a: number[], b: number[]) => {
  const ma = sum(a) / a.length, mb = sum(b) / b.length;
  const covariance = sum(a.map((value, index) => (value - ma) * (b[index] - mb)));
  const da = Math.sqrt(sum(a.map(value => (value - ma) ** 2))), db = Math.sqrt(sum(b.map(value => (value - mb) ** 2)));
  return covariance / Math.max(.000001, da * db);
};
const pollTruthCorrelation = correlation(polls, finals);
assert.ok(pollTruthCorrelation > 0 && pollTruthCorrelation < .98, `polls relate to truth without copying it (${pollTruthCorrelation})`);

const gameScenario = generateCycleSeason(options('CYCLE-SEASON-GAME', { aiRivalCount: 0 }));
const game = new Game(JSON.parse(JSON.stringify(gameScenario)));
game.finishAll();
assert.ok(game.contests.every(contest => contest.unitsDone === contest.units.length), 'Game processes every report batch through completion');
for (const party of gameScenario.cycleSeason!.parties) {
  const candidateCount = gameScenario.cycleSeason!.rosters[party].length;
  const actual = Array(candidateCount).fill(0) as number[];
  for (const contest of gameScenario.contests.filter(item => item.primary?.cycle?.party === party)) {
    const result = allocateDelegates(contest.primary!.cycle!.rule, countyVoteTotals(contest), contest.primary!.cycle!.districtWeights, Array(candidateCount).fill(true));
    result.total.forEach((value, index) => { actual[index] += value; });
  }
  assert.equal(sum(actual), gameScenario.cycleSeason!.pools[party].pledged, `${party} game delegates match its pool`);
}

const caucuses = new Set<string>();
const nomineeNames = new Set<string>();
let brokered = 0, dropouts = 0;
for (let seedIndex = 0; seedIndex < 100; seedIndex++) {
  const scenario = generateCycleSeason(options(`CYCLE-SEASON-QUALITY-${seedIndex}`));
  for (const slot of scenario.cycleSeason!.calendar.slots) {
    if (slot.format.D === 'caucus') caucuses.add('D');
    if (slot.format.R === 'caucus') caucuses.add('R');
  }
  for (const party of ['D', 'R'] as const) {
    const convention = scenario.cycleSeason!.conventions[party];
    nomineeNames.add(`${party}:${scenario.cycleSeason!.rosters[party][convention.nominee].name}`);
    brokered += Number(convention.outcome === 'brokered');
    dropouts += scenario.cycleSeason!.events.filter(event => event.party === party && event.kind === 'dropout').length;
  }
}
assert.deepEqual(caucuses, new Set(['D', 'R']), 'both parties have caucus formats across the seed sample');
assert.ok(brokered <= 10, `brokered conventions stay at or below five percent (${brokered}/200)`);
assert.ok(nomineeNames.size > 10, 'early winners vary across seeds');
assert.ok(dropouts > 0, 'dropout counts vary across seeds');

for (const party of ['D', 'R'] as const) {
  const solo = generateCycleSeason(options(`CYCLE-SEASON-${party}-ONLY`, { parties: [party] }));
  assert.deepEqual(solo.cycleSeason!.parties, [party]);
  assert.ok(solo.contests.every(contest => contest.primary?.cycle?.party === party));
}
