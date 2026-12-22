import type { Game } from '../sim/engine';
import { randomSeedString } from '../sim/rng';
import type { DifficultyChoice } from '../sim/types';

/** `reckless` is `random` when the desk is left to the seed. Either Random value stays hidden until the report. */
export type NightSettings = { seed: string; station?: string; color?: string; chambers: { pres: boolean; sen: boolean; gov: boolean; hou: boolean }; reckless?: boolean | 'random'; difficulty?: DifficultyChoice };

/** The `reckless` URL value: `1` is a shaky desk, `random` leaves it to the seed, anything else is careful. */
export function recklessParam(value: string | null): boolean | 'random' {
  return value === 'random' ? 'random' : value === '1';
}

/** The `difficulty` URL value, or undefined when it is missing or not a difficulty. */
export function difficultyParam(value: string | null): DifficultyChoice | undefined {
  return value === 'random' || value === 'calm' || value === 'normal' || value === 'wild' || value === 'chaos' ? value : undefined;
}

export function nightUrl(settings: NightSettings, base = typeof location !== 'undefined' ? location.pathname : '/',
  seed = (settings.seed.trim() || randomSeedString()).toUpperCase()): { url: string; seed: string } {
  const params = new URLSearchParams({ broadcaster: seed });
  if (settings.station?.trim()) params.set('station', settings.station.trim());
  if (settings.color?.trim()) params.set('color', settings.color.trim().replace(/^#/, ''));
  const chambers = (['pres', 'sen', 'gov', 'hou'] as const).filter(key => settings.chambers[key]).map(key => ({ pres: 'p', sen: 's', gov: 'g', hou: 'h' })[key]).join('');
  if (chambers) params.set('chambers', chambers);
  if (settings.reckless === 'random') params.set('reckless', 'random');
  else if (settings.reckless) params.set('reckless', '1');
  if (settings.difficulty && settings.difficulty !== 'normal') params.set('difficulty', settings.difficulty);
  return { url: `${base}?${params}`, seed };
}

export function settingsFromGame(game: Game): NightSettings {
  const station = game.scenario.observer?.station;
  return { seed: game.scenario.seed, ...(station?.name ? { station: station.name } : {}), ...(station?.color ? { color: station.color.replace(/^#/, '') } : {}), chambers: { ...game.scenario.modes, gov: !!game.scenario.modes.gov }, reckless: game.scenario.randomized?.desk ? 'random' : game.scenario.observer?.reckless, difficulty: game.scenario.randomized?.difficulty ? 'random' : game.scenario.difficulty ?? 'normal' };
}

export function parseNightQuery(query: string | URLSearchParams): NightSettings {
  const params = query instanceof URLSearchParams ? query : new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const code = params.get('chambers');
  const chambers = code === null ? { pres: true, sen: true, gov: true, hou: true } : { pres: code.includes('p'), sen: code.includes('s'), gov: code.includes('g'), hou: code.includes('h') };
  const color = params.get('color');
  return { seed: (params.get('broadcaster') ?? '').toUpperCase(), ...(params.get('station') ? { station: params.get('station')! } : {}), ...(color ? { color: color.replace(/^#/, '') } : {}), chambers, reckless: recklessParam(params.get('reckless')), difficulty: difficultyParam(params.get('difficulty')) };
}
