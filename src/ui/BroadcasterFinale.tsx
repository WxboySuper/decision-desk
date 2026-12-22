import type { CSSProperties } from 'react';
import type { Game } from '../sim/engine';
import type { EvCandidate } from '../sim/contingent';
import type { Candidate } from '../sim/types';
import type { NightOverState } from './broadcaster-finale';
import { Portrait } from './Broadcast';
import { partyColor } from './format';

function portraitCandidate(game: Game, result: EvCandidate): Candidate {
  const found = game.contests.flatMap(contest => contest.cands).find(candidate => candidate.name === result.name && candidate.party === result.party);
  if (found) return found;
  const words = result.name.trim().split(/\s+/);
  return { id: result.id, name: result.name, last: words.at(-1) ?? result.name, party: result.party };
}

/** The on-air picture once the count is complete: the night's result in place of the live program. */
export function BroadcasterFinale({ game, station, result }: {
  game: Game; station: { name: string; color?: string }; result: NightOverState;
}) {
  const year = game.scenario.env.year;
  const winner = result.winner;
  const runner = winner ? result.finalVotes.find(candidate => candidate.id !== winner.id) : undefined;
  const portrait = winner ? portraitCandidate(game, winner) : null;
  const kicker = result.outcome === 'president' ? 'PRESIDENT-ELECT'
    : result.outcome === 'contingent' ? 'ELECTED BY THE HOUSE'
    : result.outcome === 'deadlock' ? 'HOUSE DEADLOCK'
    : 'ELECTION NIGHT COMPLETE';
  return <section className="bcr-night-finale" aria-label={`Election night result: ${result.headline}`} data-outcome={result.outcome}>
    <header className="bcr-night-head">
      <div className="bcr-night-brand"><span className="observer-bug-mark" aria-hidden="true" /><b>{station.name}</b></div>
      <span>ELECTION NIGHT {year} · COUNT COMPLETE</span>
    </header>
    <div className={'bcr-night-body' + (winner ? '' : ' is-empty')}>
      <div className="bcr-night-copy">
        <small>{kicker}</small>
        <h1>{winner ? winner.name : result.outcome === 'deadlock' ? 'No president elected' : 'Election night complete'}</h1>
        <p>{result.headline}</p>
        {winner && <div className="bcr-night-score">
          <div className="bcr-night-win" style={{ borderColor: partyColor(winner.party) }}>
            <span>{winner.party} · {winner.name}</span>
            <b>{winner.ev}</b>
            <small>FINAL ELECTORAL VOTES</small>
          </div>
          {runner && <div className="bcr-night-run" style={{ borderColor: partyColor(runner.party) }}>
            <span>{runner.party} · {runner.name}</span>
            <b>{runner.ev}</b>
            <small>FINAL ELECTORAL VOTES</small>
          </div>}
          <div className="bcr-night-need"><b>{result.needed}</b><span>TO WIN</span></div>
        </div>}
      </div>
      {winner && portrait && <div className="bcr-night-portrait" style={{ '--finale-party': partyColor(winner.party) } as CSSProperties}>
        <Portrait candidate={portrait} editable={false} />
      </div>}
    </div>
    <footer className="bcr-night-foot">
      {result.finalVotes.slice(0, 4).map(candidate => <span key={candidate.id} style={{ '--finale-party': partyColor(candidate.party) } as CSSProperties}>
        <i aria-hidden="true" />{candidate.name} ({candidate.party}) <b>{candidate.ev}</b>
      </span>)}
      <span className="bcr-night-called">ALL {game.contests.length} RACES DECIDED</span>
    </footer>
  </section>;
}
