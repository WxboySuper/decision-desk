import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const STORAGE_KEY = 'decision-desk:theme';
const listeners = new Set<() => void>();

const currentTheme = (): Theme => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
const serverTheme = (): Theme => 'light';

function applyTheme(theme: Theme, persist: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  // Color scheme is scoped in CSS to the site's controls and panels, never the broadcast canvas.
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* The toggle still works when storage is unavailable. */ }
  }
  for (const listener of listeners) listener();
}

/** Call before the first React render so a saved preference does not flash the other theme. */
export function initTheme(): Theme {
  let theme: Theme = 'light';
  try { if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'dark') theme = 'dark'; } catch { /* Default to light. */ }
  applyTheme(theme, false);
  return theme;
}

function storageChanged(event: StorageEvent) {
  if (event.key === STORAGE_KEY || event.key === null) applyTheme(event.newValue === 'dark' ? 'dark' : 'light', false);
}

function subscribe(listener: () => void) {
  if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', storageChanged);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', storageChanged);
  };
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, serverTheme);
  const dark = theme === 'dark';
  const label = dark ? 'Light mode' : 'Dark mode';
  return <button
    type="button"
    className={`btn theme-toggle ${className}`.trim()}
    aria-label={label}
    title={`Switch the site to ${dark ? 'light' : 'dark'} mode`}
    onClick={() => applyTheme(dark ? 'light' : 'dark', true)}
  >
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> : <path d="M20.7 13.4A9 9 0 0 1 10.6 3.3a9 9 0 1 0 10.1 10.1Z" />}
    </svg>
    <span>{label}</span>
  </button>;
}
