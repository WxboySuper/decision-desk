import type { ReactElement } from 'react';
import type { PitchSource } from '../shared/broadcast';

export type Pitch = { id: string; from: string; source: PitchSource; note: string };

export function PitchTray({ pitches, unread, label, onAccept, onDismiss }: {
  pitches: readonly Pitch[];
  unread: ReadonlySet<string>;
  label: (source: PitchSource) => string;
  onAccept: (pitch: Pitch) => void;
  onDismiss: (id: string) => void;
}): ReactElement | null {
  if (!pitches.length) return null;
  const unreadCount = pitches.filter(pitch => unread.has(pitch.id)).length;
  return <div className="bcr-pitches" aria-label="Pitches">
    <b>Pitches{unreadCount > 0 && <span className="bcr-unread-badge is-unread" role="status">{unreadCount} new</span>}</b>
    {pitches.map(pitch => <span key={pitch.id} className="bcr-pitch">
      <span><b>{label(pitch.source)}</b><small>{pitch.from}{pitch.note ? ` · ${pitch.note}` : ''}</small></span>
      <button type="button" onClick={() => onAccept(pitch)}>Ready</button>
      <button type="button" aria-label={`Dismiss pitch: ${label(pitch.source)}`} onClick={() => onDismiss(pitch.id)}>×</button>
    </span>)}
  </div>;
}
