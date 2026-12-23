import { useSyncExternalStore } from 'react';

export type HouseResultsView = 'map' | 'tiles';
const KEY = 'decision-desk:house-results-view';
const CHANGED = 'decision-desk:house-results-view-changed';
/** Map at every start. localStorage only carries a switch to other open windows (the output window). */
let sessionView: HouseResultsView = 'map';

export function getHouseResultsView(): HouseResultsView {
  return sessionView;
}
export function setHouseResultsView(view: HouseResultsView) {
  sessionView = view;
  try { localStorage.removeItem?.(KEY); localStorage.setItem(KEY, view); } catch { /* Only this window follows. */ }
  window.dispatchEvent(new Event(CHANGED));
}
function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  const fromOtherWindow = (event: StorageEvent) => {
    if (event.key !== KEY || (event.newValue !== 'map' && event.newValue !== 'tiles')) return;
    sessionView = event.newValue;
    listener();
  };
  window.addEventListener('storage', fromOtherWindow);
  return () => { window.removeEventListener(CHANGED, listener); window.removeEventListener('storage', fromOtherWindow); };
}
export function useHouseResultsView() {
  return useSyncExternalStore(subscribe, getHouseResultsView, () => 'map' as const);
}
