import { CycleGame } from '../src/sim/cycle-game';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { airableShot, asWeStand, boardOffered, mostRecentClosing } from '../src/ui/broadcast-graphics';
import { resolveSource } from '../src/ui/broadcaster-autofeed';
import { emptyObserverBoardRotation, pickObserverBoard, type ObserverBoardRotation } from '../src/ui/observer-director';

// As we stand counts seats. During a primary, game.tally() returns delegates, so As we stand
// becomes the primary night board wherever it would air: observer rotation, auto feed, pins and cues.
// The primary night board is never offered on an election night.

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }

function primaryNight(): Game {
  const game = CycleGame.start({
    seed: 'BCR-PRIMARY-SEATS',
    cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    modes: { pres: true, sen: false, hou: false },
    network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {},
  }).primary;
  game.t = Math.min(...game.contests.map(contest => contest.closeT));
  return game;
}

function generalNight(): Game {
  const game = new Game(generateScenario({
    seed: 'BCR-GENERAL-SEATS', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {},
  }));
  game.t = Math.max(...game.contests.map(contest => contest.closeT));
  return game;
}

// Observer rotation: over a full cycle of boards, As we stand must never come up during primaries.
{
  const game = primaryNight();
  let rotation: ObserverBoardRotation = { ...emptyObserverBoardRotation(), lastClosingShown: mostRecentClosing(game) };
  const kinds: (string | null)[] = [];
  for (let i = 0; i < 12; i++) {
    const picked = pickObserverBoard(game, rotation);
    rotation = picked.state;
    kinds.push(picked.kind);
  }
  ok(!kinds.includes('asWeStand'), `observer rotation airs As we stand during a primary: ${kinds.join(',')}`);
  ok(kinds.includes('primaryNight'), `observer rotation never airs the primary night board: ${kinds.join(',')}`);
}

// Autofeed: a saved playlist entry for As we stand airs the primary night board during a primary.
{
  const game = primaryNight();
  const resolved = resolveSource(game, { kind: 'shot', shot: { kind: 'board', board: 'asWeStand' } });
  ok(resolved?.kind === 'board' && resolved.board === 'primaryNight', `autofeed did not resolve As we stand to the primary board: ${JSON.stringify(resolved)}`);
  ok(boardOffered('primaryNight', game) && !boardOffered('asWeStand', game), 'pickers offer the primary board, not As we stand, during a primary');
  ok(!boardOffered('presPath', game) && airableShot({ kind: 'board', board: 'presPath' }, game) === null, 'no path boards during a primary');
}

// General election: As we stand is still offered and airs.
{
  const game = generalNight();
  const rotation: ObserverBoardRotation = { ...emptyObserverBoardRotation(), lastClosingShown: mostRecentClosing(game) };
  ok(pickObserverBoard(game, rotation).kind === 'asWeStand', 'general-election observer rotation still airs As we stand first');
  ok(resolveSource(game, { kind: 'shot', shot: { kind: 'board', board: 'asWeStand' } })?.kind === 'board', 'general-election autofeed keeps As we stand');
  ok(resolveSource(game, { kind: 'shot', shot: { kind: 'board', board: 'primaryNight' } }) === null, 'the primary night board never airs on an election night');
  const { chambers } = asWeStand(game);
  ok(chambers.find(c => c.chamber === 'PRES')?.needed === 270, 'President needs 270 electoral votes');
  ok(chambers.find(c => c.chamber === 'HOU')?.needed === 218, 'House needs 218 seats');
  ok(boardOffered('asWeStand', game) && !boardOffered('primaryNight', game), 'pickers offer As we stand, not the primary board, on an election night');
  ok(boardOffered('presPath', game) && boardOffered('housePath', game), 'path boards are offered on an election night with President and House');
  game.scenario.modes.hou = false;
  ok(!boardOffered('housePath', game) && airableShot({ kind: 'board', board: 'housePath' }, game) === null, 'no House path without House races');
}

console.log(`broadcast primary seats: ${checks} checks passed`);
