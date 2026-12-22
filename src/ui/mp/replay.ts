// Deterministic replay of a multiplayer night. Shared by the live client and by tests, so a rejoining player
// reconstructs exactly the state everyone else has.
import { MP_AI_RIVALS, generationForRoom, type PlayerInfo, type RoomOptions, type TurnResolution } from '../../shared/protocol';
import { Game } from '../../sim/engine';
import { TOO_CLOSE_CALL } from '../../sim/types';
import { generateScenario } from '../../sim/generate';
import { CycleGame } from '../../sim/cycle-game';

/** The scenario every player in a room builds from the same options (seed and settings), so all clients agree. */
export function buildMpGame(o: RoomOptions, me: PlayerInfo, others: PlayerInfo[]): Game {
  return new Game(
    generateScenario({
      generationVersion: generationForRoom(o),
      difficulty: o.difficulty ?? 'normal',
      houseGeographyVersion: o.houseGeographyVersion ?? 1,
      ...(o.primary ? { primary: o.primary } : {}),
      seed: o.seed,
      modes: o.modes,
      network: me.name,
      assist: o.assist,
      playMode: 'turn',
      turnMinutes: o.turnMinutes,
      humanRivals: others.map((p) => p.name),
      aiRivalCount: MP_AI_RIVALS,
    }),
  );
}

export function buildMpCycle(o: RoomOptions, me: PlayerInfo, others: PlayerInfo[]): CycleGame {
  if (!o.cycle) throw new Error('Cycle room options are required');
  return CycleGame.start({ cycle: o.cycle, seed: o.seed, modes: { ...o.modes, pres: true }, network: me.name, assist: o.assist, playMode: 'turn', turnMinutes: o.turnMinutes, difficulty: o.difficulty ?? 'normal', humanRivals: others.map(p => p.name), aiRivalCount: MP_AI_RIVALS, houseGeographyVersion: o.houseGeographyVersion === 3 ? 3 : 2, generationVersion: 5 });
}

export function currentCycleGame(cycle: CycleGame): Game {
  return cycle.stage === 'general' && cycle.general ? cycle.general : cycle.primary;
}

/** Apply one resolved turn: my own calls, then everyone else's, then advance the clock. */
export function applyResolution(game: Game, entry: TurnResolution, you: string | null, others: PlayerInfo[], onOwnCall?: (contestId: string) => void): void {
  if (game.isFinished()) return;
  for (const c of entry.submissions[you ?? ''] ?? []) {
    if (game.call(c.contestId, c.cand).ok && c.cand !== TOO_CLOSE_CALL) onOwnCall?.(c.contestId);
  }
  others.forEach((p, idx) => {
    const calls = entry.submissions[p.id];
    if (calls?.length) game.applyRemoteCalls(idx, calls);
  });
  game.endTurn({ skipQuiet: entry.skipToNextVote === true, skipCalledRaces: entry.skipCalledRaces === true });
}

/**
 * Apply every not-yet-applied turn in order. `applied` is the last turn already applied.
 * Stops at a gap (the missing turn must arrive first). Returns the new `applied`.
 */
export function replayLog(game: Game, log: TurnResolution[], applied: number, you: string | null, others: PlayerInfo[], onOwnCall?: (contestId: string, turn: number) => void, onResolution?: (entry: TurnResolution, fromT: number) => void, onBeforeResolution?: (entry: TurnResolution, fromT: number) => void): number {
  for (const entry of [...log].sort((a, b) => a.turn - b.turn)) {
    if (entry.turn <= applied) continue;
    if (entry.turn !== applied + 1) break;
    const fromT = game.t;
    const finished = game.isFinished();
    if (!finished) onBeforeResolution?.(entry, fromT);
    applyResolution(game, entry, you, others, id => onOwnCall?.(id, entry.turn));
    if (!finished) onResolution?.(entry, fromT);
    applied = entry.turn;
  }
  return applied;
}

export function applyCycleResolution(cycle: CycleGame, entry: TurnResolution, you: string | null, others: PlayerInfo[], onOwnCall?: (contestId: string) => void): void {
  if (cycle.stage !== 'general' && cycle.primaryFinished()) {
    cycle.beginConventions();
    while (cycle.stage === 'convention') cycle.nextConvention();
    cycle.startGeneral();
  }
  applyResolution(currentCycleGame(cycle), entry, you, others, onOwnCall);
}

export function replayCycleLog(cycle: CycleGame, log: TurnResolution[], applied: number, you: string | null, others: PlayerInfo[], onOwnCall?: (contestId: string, turn: number) => void, onResolution?: (entry: TurnResolution, fromT: number) => void, onBeforeResolution?: (entry: TurnResolution, fromT: number) => void): number {
  for (const entry of [...log].sort((a, b) => a.turn - b.turn)) {
    if (entry.turn <= applied) continue;
    if (entry.turn !== applied + 1) break;
    if (cycle.stage !== 'general' && cycle.primaryFinished()) {
      cycle.beginConventions();
      while (cycle.stage === 'convention') cycle.nextConvention();
      cycle.startGeneral();
    }
    const game = currentCycleGame(cycle), fromT = game.t, finished = game.isFinished();
    if (!finished) onBeforeResolution?.(entry, fromT);
    applyResolution(game, entry, you, others, id => onOwnCall?.(id, entry.turn));
    if (!finished) onResolution?.(entry, fromT);
    applied = entry.turn;
  }
  return applied;
}
