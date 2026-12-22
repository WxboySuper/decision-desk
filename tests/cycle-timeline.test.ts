import assert from 'node:assert/strict';
import { CycleGame } from '../src/sim/cycle-game';
import { buildCycleTimeline } from '../src/sim/cycle-timeline';
import type { SetupOptions } from '../src/sim/types';

const setup: SetupOptions = { seed: 'TIMELINE-TEST', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'minimal' }, modes: { pres: true, sen: false, hou: false }, network: 'Desk', assist: 'analyst', playMode: 'live' };
const oneParty = CycleGame.start({ ...setup, cycle: { ...setup.cycle!, parties: ['D'] } });
const twoParties = CycleGame.start(setup);
const timeline = buildCycleTimeline(oneParty.season);
const repeated = buildCycleTimeline(CycleGame.start({ ...setup, cycle: { ...setup.cycle!, parties: ['D'] } }).season);
assert.equal(timeline.totalMinutes, repeated.totalMinutes, 'same seed has the same timeline');
assert.deepEqual(oneParty.season.contests, CycleGame.start({ ...setup, cycle: { ...setup.cycle!, parties: ['D'] } }).season.contests, 'same seed repeats contests');

let previous = -Infinity;
for (const contest of oneParty.season.contests) {
  const mapped = timeline.primaryToTimeline(contest.closeT);
  assert.ok(mapped >= previous, 'primary mapping is monotone');
  previous = mapped;
  const place = timeline.locate(mapped);
  assert.equal(place.stage, 'primaries');
  if (place.stage === 'primaries') assert.ok(Math.abs(place.simT - contest.closeT) < 1e-8, 'primary close time round trips');
}
assert.equal(timeline.locate(-50).stage, 'primaries', 'negative time clamps to beginning');
assert.deepEqual(timeline.locate(timeline.primaryMinutes), { stage: 'convention', index: 0, progress: 0 });
assert.deepEqual(timeline.locate(timeline.recapStart), { stage: 'recap', progress: 0 });
assert.deepEqual(timeline.locate(timeline.generalStart), { stage: 'general', simT: 0 });
assert.deepEqual(timeline.locate(timeline.totalMinutes), { stage: 'done' });
assert.equal(buildCycleTimeline(twoParties.season).locate(buildCycleTimeline(twoParties.season).recapStart).stage, 'recap');

const templateContest = oneParty.season.contests[0];
const synthetic = { ...oneParty.season, contests: [
  { ...templateContest, closeT: 100 },
  { ...templateContest, id: `${templateContest.id}-later`, closeT: 2_000 },
] };
const gapAware = buildCycleTimeline(synthetic);
assert.equal(gapAware.primaryToTimeline(1_000), 620, 'dead time maps to the next window start');
const afterGap = gapAware.locate(620);
assert.equal(afterGap.stage, 'primaries');
if (afterGap.stage === 'primaries') assert.equal(afterGap.simT, 1_980, 'timeline skips the dead-time gap');
assert.equal(gapAware.primaryToTimeline(2_600), gapAware.primaryMinutes, 'after the last window maps to its end');
console.log('Cycle timeline stages, clamping, deterministic generation, and primary mapping passed.');
