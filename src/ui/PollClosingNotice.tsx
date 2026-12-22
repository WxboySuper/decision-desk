import { useEffect, useRef } from 'react';
import type { ElectionBulletin } from './election-bulletins';
import { fmtCloseHour } from './format';

/** A routine closing never pauses play, captures focus, or creates a modal. */
export function PollClosingNotice({ bulletin, onDismiss, onOpen }: { bulletin: ElectionBulletin; onDismiss: () => void; onOpen: () => void }) {
  const region = useRef<HTMLElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // Don't remove an action while a keyboard user is choosing it.
      if (!region.current?.contains(document.activeElement)) onDismiss();
    }, 6_000);
    return () => window.clearTimeout(timer);
  }, [bulletin.id, onDismiss]);
  const states = bulletin.closings;
  const names = states.slice(0, 3).map(state => state.stateName).join(', ') + (states.length > 3 ? ` + ${states.length - 3} more` : '');
  const times = [...new Set(states.map(state => state.closeT))];
  return <aside ref={region} className="poll-closing-notice" aria-label="Poll-closing update">
    <div className="poll-closing-notice-label"><b>POLLS CLOSED</b><small>{times.length === 1 ? `${fmtCloseHour(times[0])} ET` : 'LATEST CLOSINGS'}</small></div>
    <p role="status" title={states.map(state => state.stateName).join(', ')}>{names}</p>
    <div className="poll-closing-notice-actions"><button type="button" onClick={onOpen}>View graphic</button><button type="button" onClick={onDismiss} aria-label="Dismiss poll-closing update">×</button></div>
  </aside>;
}
