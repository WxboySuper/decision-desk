import { useSyncExternalStore } from 'react';

export type ViewPreferences = { houseBroadcast: 'chamber' | 'map'; senateBroadcast: 'chamber' | 'map'; presidential: 'map' | 'totals'; houseResults: 'map' | 'tiles' };
export const DEFAULT_VIEW_PREFERENCES: ViewPreferences = { houseBroadcast: 'map', senateBroadcast: 'map', presidential: 'map', houseResults: 'map' };
const keys = {
  houseBroadcast: 'decision-desk:house-broadcast',
  senateBroadcast: 'decision-desk:senate-broadcast',
  presidential: 'decision-desk:presidential-view',
  houseResults: 'decision-desk:house-results-view',
};
const alternatives = { houseBroadcast: 'chamber', senateBroadcast: 'chamber', presidential: 'totals', houseResults: 'tiles' } as const;
const listeners = new Set<() => void>();
let current = { ...DEFAULT_VIEW_PREFERENCES };
type Field = keyof ViewPreferences;

export function readViewPreference(key: Field, storage: Pick<Storage, 'getItem'>) {
  const value = storage.getItem(keys[key]);
  return value === alternatives[key] ? value : 'map';
}

function load(key: Field) {
  try {
    current = { ...current, [key]: readViewPreference(key, localStorage) };
  } catch { /* Keep the session value. */ }
}
const fields = Object.keys(keys) as Field[];
fields.forEach(load);
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  const changed = fields.filter(key => event.key === null || keys[key] === event.key);
  if (!changed.length) return;
  changed.forEach(load);
  listeners.forEach(listener => listener());
});

export function getViewPreferences() { return current; }
export function setViewPreference<K extends Field>(key: K, value: ViewPreferences[K]) {
  current = { ...current, [key]: value };
  try { localStorage.setItem(keys[key], value); } catch { /* Keep the session value. */ }
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useViewPreferences() {
  return useSyncExternalStore(subscribe, getViewPreferences, getViewPreferences);
}
