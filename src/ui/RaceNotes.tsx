import { useEffect, useState } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { fmtClock, fmtPct } from './format';
import { pLabel } from './common';
import { addNote, deleteNote, hasMark, MARKS, toggleMark, useRaceNotes } from './race-notes';
import { markSeen } from './race-seen';
import { useGameVersion } from './store';

/** One toggle per label. The race list and the race panels share these, so they always agree. */
export function MarkChips({ game, c }: { game: Game; c: Contest }) {
  const notes = useRaceNotes(game);
  return <>{MARKS.map(mark => {
    const on = hasMark(notes, c.id, mark.kind);
    return <button key={mark.kind} type="button" className={`mark-chip ${mark.kind}` + (on ? ' on' : '')} aria-pressed={on} title={mark.hint} onClick={() => toggleMark(game, c, mark.kind)}>{mark.label}</button>;
  })}</>;
}

/** Labels and timestamped notes for one race, shown in the race analysis panels. */
export function RaceNotes({ game, c }: { game: Game; c: Contest }) {
  const version = useGameVersion(game);
  // The race analysis drawer is open on this race, so it counts as looked at.
  useEffect(() => { markSeen(game, c); }, [game, c, version]);
  const notes = useRaceNotes(game);
  const [draft, setDraft] = useState('');
  const mine = notes.notes.filter(n => n.contestId === c.id).sort((a, b) => b.t - a.t);
  const year = game.scenario.env.year;
  const starred = game.starred.has(c.id);
  const submit = () => { if (addNote(game, c, draft)) setDraft(''); };
  return (
    <section className="race-notes" aria-label="My marks and notes">
      <div className="race-notes-marks" role="group" aria-label="Mark this race">
        <button type="button" className={'mark-chip watch' + (starred ? ' on' : '')} aria-pressed={starred} title="Watching" onClick={() => game.toggleStar(c.id)}>★ Watching</button>
        <MarkChips game={game} c={c} />
      </div>
      <div className="race-notes-add">
        <textarea aria-label="Add a note" rows={2} maxLength={600} placeholder={`Note at ${fmtClock(game.t, year)} · ${fmtPct(c.pctIn, 0)} in…`} value={draft}
          onChange={e => setDraft(e.target.value)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submit(); } e.stopPropagation(); }} />
        <button type="button" className="btn" disabled={!draft.trim()} onClick={submit}>Add note</button>
      </div>
      {mine.length > 0 && <ul className="race-notes-list">
        {mine.map(n => (
          <li key={n.id}>
            <div className="race-notes-meta">
              <b>{fmtClock(n.t, year)}</b>
              <span>{fmtPct(n.pctIn, 0)} in{n.confidence !== null ? ` · model ${pLabel(n.confidence)}` : ''}{n.leader ? ` · ${n.leader}` : ''}</span>
              <button type="button" aria-label="Delete note" onClick={() => deleteNote(game, n.id)}>×</button>
            </div>
            <p>{n.text}</p>
          </li>
        ))}
      </ul>}
    </section>
  );
}
