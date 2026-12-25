import { CycleGame, cycleGeneralScenario } from '../sim/cycle-game';
import { POLLS_COUNTDOWN_MINUTES } from '../sim/engine';
import { generateScenario } from '../sim/generate';
import type { Scenario, SetupOptions } from '../sim/types';
import type { BroadcastStage } from './broadcast';
import { primaryNightStops } from './primary-schedule';
import type { RoomOptions } from './protocol';

export { primaryNightStops };

/** Every closing the room clock stops at in primaries: each primary poll close, plus one per night opening
 *  (the opening minute plus the countdown, so the clock's `closing - countdown` stop lands on the opening card).
 *  These are the same stops the solo control room holds at. */
export function primaryNightClosings(scenario: Scenario): number[] {
  const openings = primaryNightStops(scenario.contests).map(stop => stop + POLLS_COUNTDOWN_MINUTES);
  const closes = scenario.contests.filter(contest => contest.primary).map(contest => contest.closeT);
  return [...new Set([...openings, ...closes])].sort((a, b) => a - b);
}

function broadcastObserver(options: RoomOptions): SetupOptions['observer'] {
  const broadcast = options.broadcast!;
  return { ...broadcast.observer, ...(broadcast.deskMode === 'human' ? { stationMode: 'human' as const } : {}) };
}

/** The setup a cycle broadcast room describes. Mirrors the live cycle setups in the app: president always on,
 *  the room's other chambers, generation 5, and an observer so the station exists. */
export function cycleBroadcastSetup(options: RoomOptions): SetupOptions {
  return {
    seed: options.seed,
    network: 'Decision Desk',
    assist: 'analyst',
    playMode: 'live',
    modes: { ...options.modes, pres: true },
    observer: broadcastObserver(options),
    cycle: options.cycle!,
    generationVersion: 5,
    houseGeographyVersion: options.houseGeographyVersion ?? 2,
    ...(options.difficulty ? { difficulty: options.difficulty } : {}),
  };
}

/** The one scenario a broadcast room's options describe for a stage. The Worker (clock oracle) and every crew
 *  and viewer browser build the stage from this, so it must stay a pure function of the frozen room options.
 *  A cycle room uses the primary season scenario for conventions and recap; 'night' is the general election built
 *  from that season's handoff, exactly as a solo cycle builds it. Other rooms only have 'night'.
 *  Pass a private cache to keep one cycle season between calls so night reuses the primaries season. */
export interface BroadcastScenarioCache {
  cycleSetupKey?: string;
  cycleSeason?: Scenario;
}
export function broadcastScenario(options: RoomOptions, stage: BroadcastStage = 'night', cache?: BroadcastScenarioCache): Scenario {
  const broadcast = options.broadcast;
  if (!broadcast) throw new Error('Not a broadcast room.');
  if (options.cycle) {
    const setup = cycleBroadcastSetup(options);
    const key = JSON.stringify(setup);
    const season = (): Scenario => {
      if (cache?.cycleSetupKey === key && cache.cycleSeason) return cache.cycleSeason;
      const built = CycleGame.start(setup).season;
      if (cache) {
        cache.cycleSetupKey = key;
        cache.cycleSeason = built;
      }
      return built;
    };
    return stage === 'primaries' || stage === 'convention' || stage === 'recap' ? season() : cycleGeneralScenario(setup, season());
  }
  if (stage === 'primaries' || stage === 'convention' || stage === 'recap') throw new Error('Not a cycle broadcast room.');
  return generateScenario({
    seed: options.seed,
    network: 'Decision Desk',
    assist: 'analyst',
    playMode: 'live',
    modes: { pres: options.modes.pres, sen: options.modes.sen, hou: options.modes.hou, gov: options.modes.gov ?? false },
    observer: { ...broadcast.observer, ...(broadcast.deskMode === 'human' ? { stationMode: 'human' } : {}) } as typeof broadcast.observer,
    generationVersion: options.generationVersion ?? 5,
    houseGeographyVersion: options.houseGeographyVersion ?? 2,
    ...(options.difficulty ? { difficulty: options.difficulty } : {}),
  } as Parameters<typeof generateScenario>[0]);
}
