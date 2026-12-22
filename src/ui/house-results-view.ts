import { useSyncExternalStore } from 'react';

export type HouseResultsView = 'map' | 'tiles';
const KEY = 'decision-desk:house-results-view';
const CHANGED = 'decision-desk:house-results-view-changed';
let sessionView: HouseResultsView = 'map';

export function getHouseResultsView(): HouseResultsView {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'map' || saved === 'tiles' ? saved : sessionView;
  } catch { return sessionView; }
}
export function setHouseResultsView(view: HouseResultsView) {
  sessionView = view;
  try { localStorage.setItem(KEY, view); } catch { /* Keep the preference for this session. */ }
  window.dispatchEvent(new Event(CHANGED));
}
function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener('storage', listener);
  return () => { window.removeEventListener(CHANGED, listener); window.removeEventListener('storage', listener); };
}
export function useHouseResultsView() {
  return useSyncExternalStore(subscribe, getHouseResultsView, () => 'map' as const);
}
