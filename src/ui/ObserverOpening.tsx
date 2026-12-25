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
      <header className="observer-opening-brand"><img src="/broadcast/decision-desk-mark.svg" alt=""/><b>DECISION DESK</b><span>ELECTION NIGHT {game.scenario.env.year}</span></header>
      <main className={`observer-opening-board board-${beat.id}`}>
        <p className="observer-opening-eyebrow">{beat.eyebrow}</p>
        <h1>{beat.title}</h1>
        {beat.id === 'closings' ? <div className="observer-opening-schedule">{beat.lines.map(line => {
          const [time, states = ''] = line.split(/\s{2,}/);
          return <div className="opening-close-row" key={line}><b>{time}</b><div>{states.split(' · ').map(state => <span key={state}>{state}</span>)}</div></div>;
        })}</div> : <div className="observer-opening-lines">{beat.lines.map((line, i) => <p key={line} className={`opening-line line-${i}`}>{line}</p>)}</div>}
        {beat.id === '270' && <div className="opening-270"><div><i/><i/><i/><i/></div><b>270</b><span>ELECTORAL VOTES TO WIN</span></div>}
        {beat.id === 'balance' && <div className="opening-seat-bars"><div><b>HOUSE</b><span><i className="d"/><i className="r"/></span><strong>218 to control</strong></div><div><b>SENATE</b><span><i className="d"/><i className="r"/></span><strong>50 / 51 seats</strong></div></div>}
      </main>
      <div className="observer-opening-progress" aria-label={`Part ${index + 1} of ${beats.length}`}>
        {beats.map((item, i) => <i key={item.id} className={i <= index ? 'on' : ''} />)}
      </div>
    </div>
    <button className="observer-opening-skip" onClick={onDone}>Skip opening <kbd>Esc</kbd></button>
  </section>;
}
