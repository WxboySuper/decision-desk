import { useEffect, useState } from 'react';
import { ShortcutCheatSheet, type ShortcutRows } from './BroadcasterShortcuts';
import { isTypingTarget } from './broadcaster-keys';

const SAVE = { label: 'Quick save', key: 'Ctrl/⌘ + S' };
const HELP = { label: 'Show keyboard shortcuts', key: '?' };
const CLOSE = { label: 'Close this list', key: 'Esc' };

/** The keys each play mode really handles. Keep in step with the mode's key handler. `room` also means no quick save. */
export function modeShortcuts(mode: 'live' | 'turn' | 'viewer' | 'primary', room = false): ShortcutRows {
  const rows = mode === 'turn' ? [{ label: room ? 'Lock in your turn' : 'End the turn', key: 'Space / Enter' }]
    : mode === 'live' ? [{ label: 'Play or pause', key: 'Space' }, { label: 'Next returns', key: '→' }, { label: 'Playback speed', key: '1–9' }, { label: 'Skip to next poll closing', key: 'N' }]
    : mode === 'viewer' ? [{ label: 'Play or pause', key: 'Space' }, { label: 'Playback speed', key: '1–9' }]
    : [];
  return [{ title: 'Keys on this screen', rows: [...rows, ...(room ? [] : [SAVE]), mode === 'live' || mode === 'turn' ? { label: 'Close a panel or leave the clean view', key: 'Esc' } : CLOSE, HELP] }];
}

/** A header button, also opened with "?", listing the current mode's keys. */
export function ShortcutHelp({ rows }: { rows: ShortcutRows }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.defaultPrevented || isTypingTarget(event.target)) return;
      event.preventDefault();
      setOpen(value => !value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return <>
    <button type="button" className="btn ghost" title="Keyboard shortcuts (?)" onClick={() => setOpen(true)}>Keyboard shortcuts</button>
    <ShortcutCheatSheet open={open} onClose={() => setOpen(false)} rows={rows} />
  </>;
}
