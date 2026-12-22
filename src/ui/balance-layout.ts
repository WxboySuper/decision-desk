import { useCallback, useEffect, useState } from 'react';

/** How As we stand is laid out on air: a race bar per chamber, or the President first with the other chambers as cards. */
export type BalanceLayout = 'bars' | 'president';

export const BALANCE_LAYOUTS: { value: BalanceLayout; label: string }[] = [
  { value: 'bars', label: 'Race bars' },
  { value: 'president', label: 'President first' },
];

const STORAGE_KEY = 'dd.broadcast.balanceLayout';
/** Fired in this window after a save, so every board on screen follows the setting at once. */
const CHANGED = 'dd-balance-layout';

const storage = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export function loadBalanceLayout(): BalanceLayout {
  return storage()?.getItem(STORAGE_KEY) === 'president' ? 'president' : 'bars';
}

export function saveBalanceLayout(layout: BalanceLayout): void {
  try { storage()?.setItem(STORAGE_KEY, layout); } catch { /* Session only. */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}

/** The saved layout, kept in step with other boards in this window and with the output window (storage events). */
export function useBalanceLayout(): [BalanceLayout, (layout: BalanceLayout) => void] {
  const [layout, setLayout] = useState<BalanceLayout>(loadBalanceLayout);
  useEffect(() => {
    const sync = () => setLayout(loadBalanceLayout());
    const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) sync(); };
    window.addEventListener(CHANGED, sync);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(CHANGED, sync); window.removeEventListener('storage', onStorage); };
  }, []);
  const update = useCallback((next: BalanceLayout) => { saveBalanceLayout(next); setLayout(next); }, []);
  return [layout, update];
}
