import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { cyclePartyStandings, defaultPrimaryOptions, primaryStandings } from '../src/sim/primary';
import { CycleGame } from '../src/sim/cycle-game';
import { cyclePartyStandingsCached, primaryStandingsCached } from '../src/ui/primary-standings';
import type { SetupOptions } from '../src/sim/types';

const options: SetupOptions = {
  seed: 'PRIMARY-STANDINGS-CACHE', network: 'Cache Desk', assist: 'analyst',
  modes: { pres: true, sen: false, hou: false }, playMode: 'turn', turnMinutes: 10,
  primary: { ...defaultPrimaryOptions(), version: 3 },
};
const game = new Game(generateScenario(options));
assert.deepEqual(primaryStandingsCached(game), primaryStandings(game), 'unreported primary standings match');
for (let turn = 0; turn < 4; turn++) {
  game.endTurn({ skipQuiet: true });
  assert.deepEqual(primaryStandingsCached(game), primaryStandings(game), `turn ${turn + 1} standings match`);
  assert.deepEqual(primaryStandingsCached(game), primaryStandingsCached(game), 'cached standings are stable between turns');
}
game.finishAll();
assert.deepEqual(primaryStandingsCached(game), primaryStandings(game), 'completed primary standings match');

const cycleSetup: SetupOptions = {
  seed: 'CYCLE-STANDINGS-CACHE', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'minimal' },
  modes: { pres: true, sen: false, hou: false }, network: 'Cache Desk', assist: 'analyst',
  playMode: 'turn', turnMinutes: 10, difficulty: 'normal',
};
const cycle = CycleGame.start(cycleSetup);
const checkCycle = (label: string) => {
  for (const party of ['D', 'R'] as const) {
    assert.deepEqual(primaryStandingsCached(cycle.primary, party), primaryStandings(cycle.primary, party), `${label}: ${party} standings match`);
  }
  assert.deepEqual(cyclePartyStandingsCached(cycle.primary), cyclePartyStandings(cycle.primary), `${label}: both parties match`);
};
checkCycle('start');
cycle.primary.endTurn({ skipQuiet: true });
checkCycle('mid-season');
cycle.primary.finishAll();
checkCycle('complete');
console.log('primary standings cache tests passed');
