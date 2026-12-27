import type { ShortcutRows } from './BroadcasterShortcuts';

export type PrimaryKeyAction = 'next' | 'play' | 'closing' | 'previousRace' | 'nextRace' | 'party'
  | 'live' | 'delegates' | 'calendar' | 'news' | 'score'
  | 'national' | 'follow' | 'counties' | 'sidebar' | 'search' | 'star' | 'candidate';

/** What the current game offers: a live clock, a two-party cycle, and solo play (not a multiplayer room). */
export interface PrimaryKeyModes { live: boolean; cycle: boolean; solo: boolean }

const KEYS: Record<string, PrimaryKeyAction> = {
  arrowright: 'next', ' ': 'play', n: 'closing', '[': 'previousRace', ']': 'nextRace', p: 'party',
  l: 'live', d: 'delegates', c: 'calendar', w: 'news', s: 'score',
  m: 'national', f: 'follow', z: 'counties', r: 'sidebar', '/': 'search', b: 'star',
};

/** The primary desk action for a key press, if any. V, Esc, Enter, ? and Ctrl+S have their own handlers. */
export function primaryKeyAction(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): { action: PrimaryKeyAction; index?: number } | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (/^[1-9]$/.test(event.key)) return { action: 'candidate', index: Number(event.key) - 1 };
  const action = KEYS[event.key.toLowerCase()];
  return action && { action };
}

/** The shortcuts list for the primary desk. Keep in step with KEYS above. */
export function primaryKeyRows({ live, cycle, solo }: PrimaryKeyModes): ShortcutRows {
  const row = (label: string, key: string, shown = true) => shown ? [{ label, key }] : [];
  return [
    { title: 'Run the night', rows: [
      ...row('Next returns', live ? '→' : '→ or Space'),
      ...row('Play or pause', 'Space', live),
      ...row('Skip to next poll closing', 'N', live && solo),
    ] },
    { title: 'Call a race', rows: [
      ...row('Pick a candidate (number on the button)', '1–9'),
      ...row('Confirm the call', 'Enter'),
      ...row('Cancel the pick, or close this list', 'Esc'),
      ...row('Open or close race review', 'V'),
    ] },
    { title: 'Races and map', rows: [
      ...row('Previous race', '['),
      ...row('Next race', ']'),
      ...row('Follow the suggested state', 'F'),
      ...row('National map', 'M'),
      ...row('Switch counties and national map', 'Z'),
      ...row('Show or hide the race list', 'R', solo),
      ...row('Search races', '/', solo),
      ...row('Star this race', 'B'),
      ...row('Change party filter', 'P', cycle),
    ] },
    { title: 'Tabs and more', rows: [
      ...row('Live results', 'L'),
      ...row('Delegates', 'D'),
      ...row('Calendar', 'C'),
      ...row('Campaign news', 'W', cycle),
      ...row('Calls & score', 'S'),
      ...row('Quick save', 'Ctrl/⌘ + S', solo),
      ...row('Show keyboard shortcuts', '?'),
    ] },
  ];
}
