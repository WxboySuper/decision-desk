import { Game, prepareGameDataSteps } from './engine';
import { applyCycleHandoff, applyCycleHandoffInPlaceSteps } from './cycle-handoff';
import { generateCycleSeason } from './primary-v5';
import { generateScenario, generateScenarioSteps } from './generate';
import { pickStation } from './data';
import { hashSeed } from './rng';
import { resolveRecklessChoice } from './random-night';
import type { ConventionResult, VicePresident } from './cycle-convention';
import type { Candidate, GameSnapshot, Scenario, ScoreSummary, SetupOptions } from './types';

export type CycleStage = 'primaries' | 'convention' | 'recap' | 'general' | 'done';

export interface CycleSnapshot {
  version: 1;
  setup: SetupOptions;
  stage: CycleStage;
  primary: GameSnapshot;
  general?: GameSnapshot;
  conventionIndex: number;
  conventionsSeen: ('D' | 'R')[];
}

type CycleScore = Pick<ScoreSummary, 'points' | 'correct' | 'miscalls' | 'pending'>;

function cloneSetup(setup: SetupOptions): SetupOptions {
  return structuredClone(setup);
}

/** The general election scenario for a finished cycle season: the same setup and handoff `startGeneral` uses. */
export function cycleGeneralScenario(setup: SetupOptions, season: Scenario): Scenario {
  return applyCycleHandoff(generateScenario(generalSetup(setup, season)), season.cycleSeason!.handoff);
}

/** The same general-election scenario, yielding between generation and handoff sections so it can be built in
 *  frame-sized slices. Mutates the freshly generated scenario in place instead of cloning it first. */
export function* cycleGeneralScenarioSteps(setup: SetupOptions, season: Scenario): Generator<void, Scenario, void> {
  const scenario = yield* generateScenarioSteps(generalSetup(setup, season));
  yield* applyCycleHandoffInPlaceSteps(scenario, season.cycleSeason!.handoff);
  return scenario;
}

/** A complete general-election Game whose generation, handoff and constructor setup can be sliced across frames. */
export function* cycleGeneralGameSteps(setup: SetupOptions, season: Scenario): Generator<void, Game, void> {
  const scenario = yield* cycleGeneralScenarioSteps(setup, season);
  const prepared = yield* prepareGameDataSteps(scenario);
  return new Game(scenario, prepared);
}

function generalSetup(setup: SetupOptions, season: Scenario): SetupOptions {
  const { cycle: _cycle, primary: _primary, ...rest } = setup;
  return {
    ...rest,
    ...(setup.observer && season.observer ? { observer: { ...setup.observer, station: season.observer.station } } : {}),
    seed: season.cycleSeason!.generalSeed,
    generationVersion: 5,
    // Cycles saved before geography 3 keep the county districts they were built with.
    houseGeographyVersion: setup.houseGeographyVersion === 3 ? 3 : 2,
    modes: { ...setup.modes, pres: true },
  };
}

export class CycleGame {
  readonly setup: SetupOptions;
  readonly season: Scenario;
  /** Replaced only when a produced stage resumes its saved game. */
  primary: Game;
  general: Game | null = null;
  stage: CycleStage = 'primaries';
  conventionIndex = 0;
  conventionsSeen: ('D' | 'R')[] = [];

  private constructor(setup: SetupOptions, season: Scenario, primary: Game) {
    this.setup = cloneSetup(setup);
    this.season = season;
    this.primary = primary;
  }

  static start(setup: SetupOptions): CycleGame {
    if (!setup.cycle) throw new Error('Cycle setup is required');
    const season = generateCycleSeason({
      seed: setup.seed, parties: setup.cycle.parties, newsLevel: setup.cycle.newsLevel,
      network: setup.network, assist: setup.assist, playMode: setup.playMode,
      turnMinutes: setup.turnMinutes, aiRivalCount: setup.aiRivalCount, humanRivals: setup.humanRivals,
      setup,
    });
    if (setup.observer) {
      season.observer = {
        station: pickStation(hashSeed(setup.seed), setup.observer.station),
        reckless: resolveRecklessChoice(setup.seed, setup.observer.reckless),
      };
    }
    return new CycleGame(setup, season, new Game(season));
  }

  static restore(setup: SetupOptions, snap: CycleSnapshot): CycleGame {
    if (!setup.cycle || snap.version !== 1 || JSON.stringify(snap.setup) !== JSON.stringify(setup)) throw new Error('Save does not match this cycle setup');
    const cycle = CycleGame.start(setup);
    cycle.stage = snap.stage;
    cycle.conventionIndex = snap.conventionIndex;
    cycle.conventionsSeen = [...snap.conventionsSeen];
    const primary = Game.restore(cycle.season, snap.primary);
    const restored = new CycleGame(setup, cycle.season, primary);
    restored.stage = cycle.stage;
    restored.conventionIndex = cycle.conventionIndex;
    restored.conventionsSeen = cycle.conventionsSeen;
    if (snap.general) {
      const scenario = cycleGeneralScenario(setup, restored.season);
      restored.general = Game.restore(scenario, snap.general);
    } else if (snap.stage === 'general' || snap.stage === 'done') {
      throw new Error('Cycle save is missing its general game');
    }
    return restored;
  }

  snapshot(): CycleSnapshot {
    return structuredClone({
      version: 1, setup: cloneSetup(this.setup), stage: this.stage,
      primary: this.primary.snapshot(), ...(this.general ? { general: this.general.snapshot() } : {}),
      conventionIndex: this.conventionIndex, conventionsSeen: [...this.conventionsSeen],
    });
  }

  get conventions(): ConventionResult[] {
    const cycle = this.season.cycleSeason!;
    return (['D', 'R'] as const).filter(party => cycle.parties.includes(party)).map(party => cycle.conventions[party]);
  }

  primaryFinished(): boolean { return this.primary.isFinished(); }

  beginConventions(): void {
    if (this.stage !== 'primaries' || !this.primaryFinished()) throw new Error('Primaries must finish before conventions begin');
    this.stage = 'convention';
    this.conventionIndex = 0;
  }

  nextConvention(): void {
    if (this.stage !== 'convention') throw new Error('Not in the convention stage');
    const parties = this.conventions.map(convention => convention.party);
    const currentParty = parties[this.conventionIndex];
    if (!currentParty) throw new Error('No convention is available');
    if (!this.conventionsSeen.includes(currentParty)) this.conventionsSeen.push(currentParty);
    if (this.conventionIndex + 1 < parties.length) this.conventionIndex++;
    else this.stage = 'recap';
  }

  startGeneral(): Game {
    if (this.stage !== 'recap') throw new Error('The general can only start after the convention recap');
    const scenario = cycleGeneralScenario(this.setup, this.season);
    this.general = new Game(scenario);
    this.stage = 'general';
    return this.general;
  }

  finish(): void {
    if (this.stage !== 'general' || !this.general?.isFinished()) throw new Error('The general must finish before the cycle ends');
    this.stage = 'done';
  }

  score(): { primary: CycleScore; general: CycleScore | null; total: number; correct: number; miscalls: number; pending: number; observer: boolean } {
    const primary = this.primary.score();
    const general = this.general?.score() ?? null;
    return {
      primary, general,
      total: primary.points + (general?.points ?? 0),
      correct: primary.correct + (general?.correct ?? 0),
      miscalls: primary.miscalls + (general?.miscalls ?? 0),
      pending: primary.pending + (general?.pending ?? 0),
      observer: !!this.setup.observer,
    };
  }

  nominees(): Partial<Record<'D' | 'R', { candidate: Candidate; vp: VicePresident }>> {
    const cycle = this.season.cycleSeason!;
    const result: Partial<Record<'D' | 'R', { candidate: Candidate; vp: VicePresident }>> = {};
    for (const party of ['D', 'R'] as const) {
      const convention = cycle.conventions[party];
      const source = cycle.rosters[party][convention.nominee];
      const handoff = cycle.handoff.nominees[party];
      result[party] = {
        candidate: { ...source, name: handoff.name, last: handoff.name.trim().split(/\s+/).at(-1) ?? handoff.name },
        vp: convention.vp,
      };
    }
    return result;
  }
}
