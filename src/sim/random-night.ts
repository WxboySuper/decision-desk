import type { ObserverOptions } from './observer-types';
import { hashSeed, makeRng } from './rng';
import type { Difficulty, Scenario, SetupOptions } from './types';

/** Difficulties a Random night can resolve to. */
export const RANDOM_NIGHT_DIFFICULTIES: readonly Difficulty[] = ['calm', 'normal', 'wild', 'chaos'];

/** Setup options after Random has been resolved: every value is concrete. */
export type ResolvedSetupOptions = Omit<SetupOptions, 'difficulty' | 'observer'> & {
  difficulty?: Difficulty;
  observer?: Omit<ObserverOptions, 'reckless'> & { reckless?: boolean };
};

/**
 * The seed's pick for a difficulty left on Random. It reads its own hash stream, so it consumes no existing rng and
 * choosing Random for one setting never moves another. Any other value is returned unchanged.
 */
export function resolveDifficultyChoice(seed: string, choice: SetupOptions['difficulty']): Difficulty {
  if (choice !== 'random') return choice ?? 'normal';
  return makeRng(hashSeed(`${seed}:random-night:difficulty`)).pick(RANDOM_NIGHT_DIFFICULTIES);
}

/** The seed's pick for a station desk left on Random: careful or reckless, half the time each. */
export function resolveRecklessChoice(seed: string, choice: boolean | 'random' | undefined): boolean {
  if (choice !== 'random') return choice ?? false;
  return makeRng(hashSeed(`${seed}:random-night:desk`)).chance(.5);
}

/**
 * Replaces every Random setting with the value the seed picks, so the resolved night is identical to choosing that
 * value directly. `randomized` records which settings were Random; the UI keeps them hidden until the report.
 */
export function resolveRandomSetup(opts: SetupOptions): { options: ResolvedSetupOptions; randomized?: NonNullable<Scenario['randomized']> } {
  const randomDifficulty = opts.difficulty === 'random';
  const randomDesk = opts.observer?.reckless === 'random';
  if (!randomDifficulty && !randomDesk) return { options: opts as ResolvedSetupOptions };
  const { difficulty, observer, ...rest } = opts;
  const options: ResolvedSetupOptions = {
    ...rest,
    ...(difficulty === undefined ? {} : { difficulty: resolveDifficultyChoice(opts.seed, difficulty) }),
    ...(observer === undefined ? {} : { observer: { ...observer, reckless: resolveRecklessChoice(opts.seed, observer.reckless) } }),
  };
  return {
    options,
    randomized: { ...(randomDifficulty ? { difficulty: true as const } : {}), ...(randomDesk ? { desk: true as const } : {}) },
  };
}
