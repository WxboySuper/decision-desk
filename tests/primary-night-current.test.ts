import assert from 'node:assert/strict';
import { CycleGame } from '../src/sim/cycle-game';
import { currentPrimaryNight, primaryNights } from '../src/shared/primary-schedule';

// A finished primary night stays on the board until the next night opens.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const game = CycleGame.start({
  seed: 'BCR-NIGHT-CURRENT', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
  modes: { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
}).primary;
const nights = primaryNights(game);
const [first, second] = nights;

// Right after the first night's counts finish, and well before the second night opens: the first night stays.
const advance = (t: number) => (game as unknown as { advance(t: number): void }).advance(t);
let t = first.closeT;
while (primaryNights(game)[0].done === false && t < second.closeT) { t += 30; advance(t); game.t = t; }
const afterFirst = primaryNights(game);
ok(afterFirst[0].done, 'the first night is finished in the test setup');
ok(currentPrimaryNight(afterFirst)?.date === afterFirst[0].date, 'a finished night stays on the board until the next night opens');

// Once the second night is open (its opening lead has started), the board moves to it.
game.t = second.closeT - 10;
const opened = primaryNights(game);
ok(currentPrimaryNight(opened)?.date === second.date, 'the board moves to the next night once it opens');

console.log(`primary night current: ${checks} checks passed`);
