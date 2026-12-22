import { useCallback, useState } from 'react';

/** Remembered UI state (filters, sorts, searches) that should survive a component unmounting, e.g. when the control
 *  room switches views. Kept for the browser session. With no key it is plain `useState`. */
const memory = new Map<string, unknown>();
const read = <T,>(key: string, initial: T): T => {
  if (memory.has(key)) return memory.get(key) as T;
  try { const raw = sessionStorage.getItem(key); if (raw != null) return JSON.parse(raw) as T; } catch { /* unavailable */ }
  return initial;
};

export function usePersistedState<T>(key: string | undefined, initial: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (key ? read(key, initial) : initial));
  const set = useCallback((next: T | ((prev: T) => T)) => setValue(prev => {
    const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
    if (key) { memory.set(key, v); try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* session only */ } }
    return v;
  }), [key]);
  return [value, set];
}
