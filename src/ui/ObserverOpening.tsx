import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import { electionOpeningBeats, OPENING_BEAT_MS } from './observer-opening';

/** Full-picture opening for a newly created viewer night. */
export function ObserverOpening({ game, onDone }: { game: Game; onDone: () => void }) {
  const beats = useMemo(() => electionOpeningBeats(game), [game]);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { onDone(); return; }
    const timer = window.setTimeout(() => {
      if (index + 1 >= beats.length) onDone();
      else setIndex(value => value + 1);
    }, OPENING_BEAT_MS);
    return () => window.clearTimeout(timer);
  }, [beats.length, index, onDone]);
  useEffect(() => {
    const skip = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onDone(); }
    };
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, [onDone]);
  const beat = beats[index];
  return <section className="observer-opening" aria-label="Election night opening" aria-live="polite" data-beat={beat.id}>
    <div className="observer-opening-grid" aria-hidden="true" />
    <div className="observer-opening-content" key={beat.id}>
      <div className="observer-opening-brand"><span>DD</span><b>DECISION DESK</b></div>
      <p className="observer-opening-eyebrow">{beat.eyebrow}</p>
      <h1>{beat.title}</h1>
      <div className={`observer-opening-lines${beat.id === 'closings' ? ' is-schedule' : ''}`}>
        {beat.lines.map(line => <p key={line}>{line}</p>)}
      </div>
      <div className="observer-opening-progress" aria-label={`Part ${index + 1} of ${beats.length}`}>
        {beats.map((item, i) => <i key={item.id} className={i <= index ? 'on' : ''} />)}
      </div>
    </div>
    <button className="observer-opening-skip" onClick={onDone}>Skip opening <kbd>Esc</kbd></button>
  </section>;
}
