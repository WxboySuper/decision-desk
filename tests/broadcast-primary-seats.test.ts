import { CycleGame } from '../src/sim/cycle-game';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { mostRecentClosing } from '../src/ui/broadcast-graphics';
import { resolveSource } from '../src/ui/broadcaster-autofeed';
import { emptyObserverBoardRotation, pickObserverBoard, type ObserverBoardRotation } from '../src/ui/observer-director';

// As we stand counts seats. During a primary, game.tally() returns delegates, so the board
// must never be offered, auto-aired or picked by the observer rotation.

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
}

// Autofeed: a saved playlist entry for As we stand resolves to nothing during a primary.
{
  const game = primaryNight();
  const resolved = resolveSource(game, { kind: 'shot', shot: { kind: 'board', board: 'asWeStand' } });
  ok(resolved === null, `autofeed resolved As we stand during a primary: ${JSON.stringify(resolved)}`);
}

// General election: As we stand is still offered and airs.
{
  const game = generalNight();
  const rotation: ObserverBoardRotation = { ...emptyObserverBoardRotation(), lastClosingShown: mostRecentClosing(game) };
  ok(pickObserverBoard(game, rotation).kind === 'asWeStand', 'general-election observer rotation still airs As we stand first');
  ok(resolveSource(game, { kind: 'shot', shot: { kind: 'board', board: 'asWeStand' } })?.kind === 'board', 'general-election autofeed keeps As we stand');
}

console.log(`broadcast primary seats: ${checks} checks passed`);
