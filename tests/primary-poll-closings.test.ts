import { CycleGame } from '../src/sim/cycle-game';
import { closingsAt } from '../src/ui/election-bulletins';
import { ElectionBulletinQueue } from '../src/ui/useElectionBulletins';

let checks = 0;
function ok(condition: unknown, message: string) { checks++; if (!condition) throw new Error(message); }

// A solo primary season, as the playing desk runs it (no observer).
const game = CycleGame.start({
  seed: 'PRIMARY-POLL-CLOSE',
  cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
  modes: { pres: true, sen: false, hou: false },
  network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
}).primary;

const firstClose = Math.min(...game.contests.map(contest => contest.closeT));
const queue = new ElectionBulletinQueue(game);

// Crossing the first primary closing must raise the same poll-closing notice a general election raises.
game.runTo(firstClose + 1);
ok(queue.observe(), 'a primary poll closing raises the poll-closing notice on the playing desk');
const bulletin = queue.notice!;
ok(bulletin.closings.length > 0, 'the primary notice names the states that closed');
ok(bulletin.closings.every(state => state.closeT <= game.t), 'the primary notice only includes closings that already happened');

// Primary wording: the party's primary, never a general-election office.
ok(bulletin.closings.every(state => state.offices.length > 0 && state.offices.every(office => /primary$/.test(office))),
  'primary closings name the party primary, not a general-election office');
ok(closingsAt(game, firstClose).every(state => state.offices.every(office => /primary$/.test(office))),
  'the countdown graphic labels primary closings by party primary');

console.log(`Primary poll closings: ${checks} checks passed.`);
