import type { Game } from '../sim/engine';
import { randomSeedString } from '../sim/rng';

export type NightSettings = { seed: string; station?: string; color?: string; chambers: { pres: boolean; sen: boolean; gov: boolean; hou: boolean }; reckless?: boolean };

export function nightUrl(settings: NightSettings, base = typeof location !== 'undefined' ? location.pathname : '/',
  seed = (settings.seed.trim() || randomSeedString()).toUpperCase()): { url: string; seed: string } {
  const params = new URLSearchParams({ broadcaster: seed });
  if (settings.station?.trim()) params.set('station', settings.station.trim());
  if (settings.color?.trim()) params.set('color', settings.color.trim().replace(/^#/, ''));
  const chambers = (['pres', 'sen', 'gov', 'hou'] as const).filter(key => settings.chambers[key]).map(key => ({ pres: 'p', sen: 's', gov: 'g', hou: 'h' })[key]).join('');
  if (chambers) params.set('chambers', chambers);
  if (settings.reckless) params.set('reckless', '1');
  return { url: `${base}?${params}`, seed };
}

export function settingsFromGame(game: Game): NightSettings {
  const station = game.scenario.observer?.station;
  return { seed: game.scenario.seed, ...(station?.name ? { station: station.name } : {}), ...(station?.color ? { color: station.color.replace(/^#/, '') } : {}), chambers: { ...game.scenario.modes, gov: !!game.scenario.modes.gov }, reckless: game.scenario.observer?.reckless };
}

export function parseNightQuery(query: string | URLSearchParams): NightSettings {
  const params = query instanceof URLSearchParams ? query : new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const code = params.get('chambers');
  const chambers = code === null ? { pres: true, sen: true, gov: true, hou: true } : { pres: code.includes('p'), sen: code.includes('s'), gov: code.includes('g'), hou: code.includes('h') };
  const color = params.get('color');
  return { seed: (params.get('broadcaster') ?? '').toUpperCase(), ...(params.get('station') ? { station: params.get('station')! } : {}), ...(color ? { color: color.replace(/^#/, '') } : {}), chambers, reckless: params.get('reckless') === '1' };
}
