import { useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import type { EvCandidate } from '../sim/contingent';
import { AccessibleDialog } from './AccessibleDialog';
import { PARTY_NAME, partyColor } from './format';
import { contingentResult } from './contingent';

const lastName = (name: string) => name.trim().split(/\s+/).slice(-1)[0] ?? name;

/** The House picks the president when nobody reaches 270: one vote per state delegation, 26 to win. */
export function ContingentElection({ game, onClose, onNew }: { game: Game; onClose: () => void; onNew?: () => void }) {
  const outcome = useMemo(() => contingentResult(game), [game]);
  const [shown, setShown] = useState(0);
  if (!outcome) return null;
  const { result, houseSimulated } = outcome;
  if (result.decidedBy !== 'contingent') return null;
  const finalists = result.finalists;
  const byId = new Map<string, EvCandidate>(finalists.map(candidate => [candidate.id, candidate]));
  const colorFor = (id: string) => id === 'split' || !byId.get(id) ? 'var(--muted2, #8892a0)' : partyColor(byId.get(id)!.party);
  const round = result.rounds[Math.min(shown, result.rounds.length - 1)];
  const done = shown >= result.rounds.length - 1;
  const winner = done && result.winnerId ? byId.get(result.winnerId) : undefined;
  return (
    <div className="modal contingent-modal" onClick={onClose}>
      <AccessibleDialog className="modalcard contingent-card" ariaLabel="Contingent election" onClose={onClose} onClick={e => e.stopPropagation()}>
        <div className="mhead">
          <h2>No one reached 270</h2>
          <button type="button" className="btn ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="contingent-lede">Under the 12th Amendment the <b>House of Representatives</b> now chooses the president from the top three electoral-vote winners. Each state delegation casts <b>one vote</b>; a candidate needs <b>{result.needed} states</b>.</p>
        <div className="contingent-finalists">
          {finalists.map(candidate => (
            <div key={candidate.id} className="contingent-finalist" data-party={candidate.party} style={{ borderColor: partyColor(candidate.party) }}>
              <span className="contingent-party" data-party={candidate.party} style={{ background: partyColor(candidate.party) }}>{candidate.party}</span>
              <b title={candidate.name}>{candidate.name}</b>
              <small>{PARTY_NAME[candidate.party]} · {candidate.ev} electoral votes</small>
              <strong>{round.tally[candidate.id] ?? 0}<small> states</small></strong>
            </div>
          ))}
        </div>
        <h4 className="contingent-round">Ballot {round.round} of {result.rounds.length}</h4>
        <div className="contingent-grid" role="img" aria-label={`Ballot ${round.round}: ${finalists.map(c => `${c.name} ${round.tally[c.id] ?? 0}`).join(', ')}`}>
          {round.delegations.map(d => (
            <span key={d.state} className={`contingent-tile ${d.vote === 'split' ? 'is-split' : ''}`} data-party={d.vote === 'split' ? undefined : d.vote} style={{ background: colorFor(d.vote) }} title={`${d.state}: ${d.vote === 'split' ? 'split delegation' : lastName(byId.get(d.vote)?.name ?? '')} (${d.d} D, ${d.r} R${d.other ? `, ${d.other} other` : ''}). ${d.reason}`}>
              {d.state}
            </span>
          ))}
        </div>
        <p className="muted small">Gray tiles are split or tied delegations, which abstain that ballot.</p>
        {done ? (
          <p className="contingent-result">
            {winner ? <><b data-party={winner.party} style={{ color: partyColor(winner.party) }}>{winner.name}</b> is elected President by the House.</> : <b>The House deadlocks. The Vice President-elect acts as President.</b>}
          </p>
        ) : (
          <button className="btn primary" onClick={() => setShown(shown + 1)}>Next ballot</button>
        )}
        <ul className="contingent-notes">{result.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
        {!houseSimulated && <p className="muted small">The House isn't on tonight's board, so each state's delegation follows its presidential result.</p>}
        <div className="mfoot">
          <button type="button" className="btn" onClick={onClose}>Back to the desk</button>
          {onNew && <button type="button" className="btn primary" onClick={onNew}>New scenario</button>}
        </div>
      </AccessibleDialog>
    </div>
  );
}
