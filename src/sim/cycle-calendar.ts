import { STATES } from './data';
import { hashSeed, makeRng } from './rng';

export type ContestFormat = 'primary' | 'caucus';
export interface CalendarSlot {
  state: string;
  territory: boolean;
  date: string;
  format: { D: ContestFormat; R: ContestFormat };
  cluster: number;
  superTuesday: boolean;
}
export interface CycleCalendar { cycleYear: number; slots: CalendarSlot[]; dates: string[]; }

const TERRITORIES = ['PR', 'GU', 'VI', 'AS', 'MP', 'DA'];
const SMALL_EARLY = ['IA', 'NH', 'SC', 'NV'];
const EARLY_POOL = [...SMALL_EARLY, 'MI', 'ME', 'VT', 'ID', 'AK'];
const utc = (date: string) => new Date(`${date}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);
const weekday = (date: Date) => date.getUTCDay();
const stream = (seed: string, label: string) => makeRng(hashSeed(`cycle:calendar:${seed}:${label}`));

export function generateCycleCalendar(seed: string, opts: { cycleYear?: number; startDate?: string } = {}): CycleCalendar {
  const cycleYear = opts.cycleYear ?? 2028;
  const start = utc(opts.startDate ?? `${cycleYear}-01-15`);
  if (!Number.isFinite(start.getTime()) || iso(start) !== (opts.startDate ?? `${cycleYear}-01-15`)) throw new Error('startDate must be a valid YYYY-MM-DD date');
  if (start > utc(`${cycleYear}-06-15`)) throw new Error('startDate must be on or before June 15 of the cycle year');

  const earlyRng = stream(seed, 'early');
  const earlyCount = earlyRng.int(4, 5);
  const smallPool = earlyRng.shuffle([...SMALL_EARLY]);
  const otherPool = earlyRng.shuffle(EARLY_POOL.filter(state => !SMALL_EARLY.includes(state)));
  const smallCount = Math.max(3, earlyCount - earlyRng.int(0, 2));
  const chosenEarly = earlyRng.shuffle([...smallPool.slice(0, smallCount), ...otherPool].slice(0, earlyCount));
  const early: { state: string; date: Date }[] = [];
  let day = addDays(start, earlyRng.int(0, 7));
  for (let i = 0; i < earlyCount; i++) {
    if (i) day = addDays(day, earlyRng.int(5, 9));
    early.push({ state: chosenEarly[i], date: day });
  }

  const megaRng = stream(seed, 'super-tuesday');
  const tuesdayOptions: Date[] = [];
  for (let d = utc(`${cycleYear}-02-01`); d <= utc(`${cycleYear}-03-31`); d = addDays(d, 1)) if (weekday(d) === 2 && d >= addDays(early.at(-1)!.date, 7)) tuesdayOptions.push(d);
  if (tuesdayOptions.length === 0) throw new Error('startDate leaves no room for an early window and Super Tuesday');
  const megaDate = megaRng.weighted(tuesdayOptions, tuesdayOptions.map(date => date >= utc(`${cycleYear}-02-22`) && date <= utc(`${cycleYear}-03-14`) ? 5 : 1));
  const jurisdictions = [...STATES.map(s => ({ state: s.abbr, territory: false, ev: s.ev, small: s.ev <= 6 })), ...TERRITORIES.map(state => ({ state, territory: true, ev: 0, small: true }))];
  const earlySet = new Set(chosenEarly);
  const left = jurisdictions.filter(item => !earlySet.has(item.state));
  const megaCount = megaRng.int(12, 18);
  const noisy = (items: typeof left, r: ReturnType<typeof stream>, sd: number) => items.map(item => ({ item, key: (item.ev + 1) * Math.exp(r.normal(0, sd)) })).sort((a, b) => b.key - a.key || a.item.state.localeCompare(b.item.state)).map(entry => entry.item);
  const megaSorted = noisy(left, megaRng, .55);
  const mega = megaSorted.slice(0, Math.min(megaCount, megaSorted.length));
  const megaSet = new Set(mega.map(item => item.state));
  const remaining = left.filter(item => !megaSet.has(item.state));

  const laterRng = stream(seed, 'later-clusters');
  const laterCount = laterRng.int(8, 11);
  const laterDates: Date[] = [];
  let laterDay = addDays(megaDate, 7);
  for (let i = 0; i < laterCount; i++) {
    laterDates.push(laterDay);
    if (i < laterCount - 1) {
      const canWaitTwoWeeks = addDays(laterDay, 14 + (laterCount - i - 2) * 7) <= utc(`${cycleYear}-06-15`);
      laterDay = addDays(laterDay, canWaitTwoWeeks && laterRng.chance(.35) ? 14 : 7);
    }
  }
  // Distribute smaller states earlier and larger states later in the cycle.
  const orderedRemaining = noisy(remaining, laterRng, .7).reverse();
  const later: { state: string; territory: boolean; date: Date }[] = [];
  let cursor = 0;
  for (let i = 0; i < laterCount; i++) {
    const leftDates = laterCount - i;
    const maxForDate = Math.min(8, remaining.length - cursor - (leftDates - 1));
    const minForDate = Math.max(1, remaining.length - cursor - (leftDates - 1) * 8);
    const count = i === laterCount - 1 ? remaining.length - cursor : laterRng.int(minForDate, maxForDate);
    for (const item of orderedRemaining.slice(cursor, cursor + count)) later.push({ state: item.state, territory: item.territory, date: laterDates[i] });
    cursor += count;
  }

  const entries = [
    ...early.map(item => ({ ...item, territory: false, group: 'early' as const })),
    ...mega.map(item => ({ state: item.state, territory: item.territory, date: megaDate, group: 'mega' as const })),
    ...later.map(item => ({ ...item, group: 'later' as const })),
  ];
  const dates = [...new Set(entries.map(item => iso(item.date)))].sort();
  const dateCluster = new Map(dates.map((date, index) => [date, index]));
  const forcedCaucus: Record<'D' | 'R', Set<string>> = { D: new Set(), R: new Set() };
  for (const party of ['D', 'R'] as const) {
    const count = stream(seed, `caucus-count:${party}`).int(3, 8);
    const rng = stream(seed, `caucus-picks:${party}`);
    const preferred = rng.shuffle(entries.filter(item => item.territory || SMALL_EARLY.includes(item.state) || (STATES.find(s => s.abbr === item.state)?.ev ?? 99) <= 5).map(item => item.state));
    const others = rng.shuffle(entries.map(item => item.state).filter(state => !preferred.includes(state)));
    for (const state of [...preferred, ...others].slice(0, count)) forcedCaucus[party].add(state);
  }
  return {
    cycleYear,
    dates,
    slots: entries.map(item => ({ state: item.state, territory: item.territory, date: iso(item.date), format: {
      D: (forcedCaucus.D.has(item.state) ? 'caucus' : 'primary') as ContestFormat,
      R: (forcedCaucus.R.has(item.state) ? 'caucus' : 'primary') as ContestFormat,
    }, cluster: dateCluster.get(iso(item.date))!, superTuesday: iso(item.date) === iso(megaDate) }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.state.localeCompare(b.state)),
  };
}

