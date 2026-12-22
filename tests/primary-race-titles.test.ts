import assert from 'node:assert/strict';
import { generateCycleSeason } from '../src/sim/primary-v5';
import type { SetupOptions } from '../src/sim/types';

// Issue: the broadcast race list showed "Iowa Democratic primary 47 del." for a presidential contest,
// which reads like a down-ballot race. Presidential titles must name the office.
const setup: SetupOptions = {
  seed: 'race-titles-test', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, generationVersion: 5,
  houseGeographyVersion: 2, difficulty: 'normal', network: 'Test Desk', assist: 'analyst', playMode: 'turn', turnMinutes: 10,
  modes: { pres: true, sen: true, hou: true, gov: true },
};

const scenario = generateCycleSeason({ seed: setup.seed, parties: ['D', 'R'], network: setup.network, assist: setup.assist, playMode: setup.playMode, turnMinutes: setup.turnMinutes, setup });
const presidential = scenario.contests.filter(contest => contest.kind === 'PRES' && contest.primary && !contest.primary.downBallot);
assert.ok(presidential.length > 0, 'the cycle has presidential primaries');

for (const contest of presidential) {
  const cycle = contest.primary!.cycle!;
  const party = cycle.party === 'D' ? 'Democratic' : 'Republican';
  const format = cycle.format === 'caucus' ? 'caucus' : 'primary';
  assert.equal(
    contest.title,
    `${contest.stateName} ${party} presidential ${format}`,
    `${contest.id} title names the office (got "${contest.title}")`,
  );
}

const downBallot = scenario.cycleSeason!.downBallot!.contests;
assert.ok(downBallot.length > 0, 'the cycle has down-ballot primaries');
for (const contest of downBallot) {
  const office = contest.kind === 'SEN' ? 'Senate' : contest.kind === 'GOV' ? 'Governor' : 'House';
  assert.ok(contest.title.includes(office), `${contest.id} title names ${office} (got "${contest.title}")`);
  assert.ok(contest.title.includes('Primary'), `${contest.id} title names the primary (got "${contest.title}")`);
}

console.log('primary race titles name the office');
