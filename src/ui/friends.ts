import type { RoomOptions } from '../shared/protocol';
import type { CycleOptions, SetupOptions } from '../sim/types';

/** The three ways to play together that the start screen offers. */
export type FriendsWay = 'crew' | 'watch' | 'rivals';

/** Rooms take seeds of up to 16 capital letters and digits; a blank seed lets the server pick one. */
export const roomSeed = (seed: string | undefined) => (seed ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);

/** What `POST /api/rooms` needs for a watch party or a rival-networks game. */
export function roomOptionsFor(way: Exclude<FriendsWay, 'crew'>, o: SetupOptions): Partial<RoomOptions> {
  const seed = roomSeed(o.seed);
  return {
    ...(seed ? { seed } : {}),
    modes: o.modes,
    difficulty: o.difficulty ?? 'normal',
    ...(o.cycle ? { cycle: o.cycle, generationVersion: 5 as const, turnMinutes: 10 } : { turnMinutes: o.turnMinutes }),
    ...(way === 'watch' ? { watch: { observer: { ...o.observer } } } : { assist: o.assist }),
  };
}

/** The address that creates a crew broadcast room (read by `CreateRoom`). */
export function crewUrl(o: SetupOptions, base = typeof location !== 'undefined' ? location.pathname : '/'): string {
  const params = new URLSearchParams({ bcast: 'new' });
  const seed = roomSeed(o.seed);
  if (seed) params.set('seed', seed);
  params.set('chambers', `${o.modes.pres ? 'p' : ''}${o.modes.sen ? 's' : ''}${o.modes.gov ? 'g' : ''}${o.modes.hou ? 'h' : ''}`);
  const station = o.observer?.station;
  if (station?.name) params.set('station', station.name);
  if (station?.color) params.set('color', station.color.replace(/^#/, ''));
  if (o.observer?.reckless === 'random') params.set('reckless', 'random');
  else if (o.observer?.reckless) params.set('reckless', '1');
  if (o.difficulty && o.difficulty !== 'normal') params.set('difficulty', o.difficulty);
  if (o.cycle) {
    params.set('cycle', '1');
    params.set('parties', o.cycle.parties.join(''));
    params.set('news', o.cycle.newsLevel);
  }
  return `${base}?${params}`;
}

/** The cycle a `?bcast=new` link asks for, or undefined when the link carries no cycle flag.
 *  `parties` is the party letters run together (`DR`, `D` or `R`); `news` is the campaign news level. */
export function cycleOptionsFromParams(params: URLSearchParams): CycleOptions | undefined {
  if (params.get('cycle') !== '1') return undefined;
  const parties: ('D' | 'R')[] = [];
  for (const ch of (params.get('parties') ?? '').toUpperCase()) {
    if ((ch === 'D' || ch === 'R') && !parties.includes(ch)) parties.push(ch);
  }
  const news = params.get('news') ?? params.get('newsLevel');
  return {
    version: 1,
    parties: parties.length ? parties : ['D', 'R'],
    newsLevel: news === 'minimal' || news === 'rich' ? news : 'normal',
  };
}

/** What a friend pasted into the join box: a room code, or an invite link of either kind. A broadcast link keeps only
 *  its query and fragment, so it always opens on this site. */
export function parseInvite(text: string): { kind: 'room'; code: string } | { kind: 'broadcast'; suffix: string } | null {
  const value = text.trim();
  if (/^[a-z0-9]{4,6}$/i.test(value)) return { kind: 'room', code: value.toUpperCase() };
  if (!value.includes('?')) return null;
  try {
    const url = new URL(value, 'https://invite.invalid/');
    if (url.searchParams.get('bcast') && url.searchParams.get('bcast') !== 'new') return { kind: 'broadcast', suffix: `${url.search}${url.hash}` };
    const room = url.searchParams.get('room');
    return room && /^[a-z0-9]{4,6}$/i.test(room) ? { kind: 'room', code: room.toUpperCase() } : null;
  } catch { return null; }
}
