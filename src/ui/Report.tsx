import type { Game } from '../sim/engine';
import { useId, useState } from 'react';
import { shakeupSummary } from '../sim/shakeup-v5';
import { fmtPct, kindLabel, partyColor } from './format';
import { AccessibleDialog } from './AccessibleDialog';
import { IconButton } from './common';
import { ContingentElection } from './ContingentElection';
import { contingentResult } from './contingent';
import { useUi } from './store';

export function Report({ game, onClose, onNew }: { game: Game; onClose: () => void; onNew: () => void }) {
  const { mp } = useUi();
  const s = game.score();
  const sc = game.scenario;
  const fin = game.isFinished();
  const total = game.contests.length;
  const [houseShow, setHouseShow] = useState(false);
  const titleId = useId();
  const shake = shakeupSummary(sc);
  const house = fin ? contingentResult(game) : null;
  const acc = s.correct + s.miscalls > 0 ? s.correct / (s.correct + s.miscalls) : 0;
  const grade =
    s.miscalls === 0 && s.correct >= total * 0.8
      ? 'A+'
      : s.points > total * 25
        ? 'A'
        : s.points > total * 10
          ? 'B'
          : s.points > 0
            ? 'C'
            : 'D';
  const kinds: ('PRES' | 'SEN' | 'HOU' | 'GOV')[] = [];
  if (sc.modes.pres) kinds.push('PRES');
  if (sc.modes.sen) kinds.push('SEN');
  if (sc.modes.hou) kinds.push('HOU');
  if (sc.modes.gov) kinds.push('GOV');
  return (
    <AccessibleDialog className={'modal' + (mp ? ' mp-standard' : '')} ariaLabelledBy={titleId} onClose={onClose} onClick={onClose}>
      <div className="modalcard" onClick={(e) => e.stopPropagation()}>
        <div className="mhead">
          <h2 id={titleId}>Night report</h2>
          <IconButton className="btn ghost" label="Close" icon="✕" onClick={onClose} />
        </div>
        <div className="reportgrid">
          <div className="grade">{fin || s.correct + s.miscalls > 0 ? grade : '—'}</div>
          <div>
            <p className="big">{Math.round(s.points)} pts</p>
            <p className="muted">
              {s.correct} correct · {s.miscalls} miscalls · {s.retracted} retracted · {s.pending} pending · {s.scoops} scoops · accuracy {fmtPct(acc, 0)}
            </p>
            <p className="muted">
              {s.uncalled} of {total} races left uncalled{fin ? '' : ' (count still in progress)'}.
            </p>
          </div>
        </div>

        {kinds.map((k) => {
          const t = game.tally(k);
          return (
            <p key={k}>
              <b>{kindLabel(k)}:</b>{' '}
              <span data-party="D" style={{ color: partyColor('D') }}>D {t.called[0] + t.leading[0]}</span> ·{' '}
              <span data-party="R" style={{ color: partyColor('R') }}>R {t.called[1] + t.leading[1]}</span>
              {t.called[2] + t.leading[2] > 0 ? (
                <>
                  {' '}
                  · <span data-party="I" style={{ color: partyColor('I') }}>Other {t.called[2] + t.leading[2]}</span>
                </>
              ) : null}{' '}
              <span className="muted">{k === 'GOV' ? `(${t.total} races this election)` : `(need ${t.needed})`}</span>
            </p>
          );
        })}

        <div className="reveal">
          <h4>Standings</h4>
          {game.standings().map((x, i) => (
            <p key={x.name}>
              {i + 1}. <b>{x.name}</b>
              {x.you ? ' (you)' : ''} — {Math.round(x.points)} pts · {x.correct}✓ {x.miscalls}✗
            </p>
          ))}
        </div>

        {fin ? (
          <div className="reveal">
            <h4>What was really going on</h4>
            <p>
              Scenario type: <b>{sc.env.archetype}</b>. National environment: {sc.env.nat >= 0 ? 'D' : 'R'}+{Math.abs(sc.env.nat).toFixed(1)}.
              Polls were {Math.abs(sc.env.pollBias) < 1 ? 'about right' : `biased ${sc.env.pollBias > 0 ? 'toward Democrats' : 'toward Republicans'} by ${Math.abs(sc.env.pollBias).toFixed(1)} pts`}. Early votes leaned{' '}
              {sc.env.earlyShift >= 0 ? 'Democratic' : 'Republican'} by about {Math.abs(sc.env.earlyShift).toFixed(0)} pts.
              {sc.env.indep?.on ? ` ${sc.env.indep.name} ran as an independent.` : ''}
            </p>
            {shake ? (
              <>
                <h4>Shake-up night</h4>
                <p>{shake}{sc.shakeup && sc.shakeup.downBallot.length > 0 ? ` Minor-party and independent candidates also upset ${sc.shakeup.downBallot.length} down-ballot race${sc.shakeup.downBallot.length === 1 ? '' : 's'}.` : ''}</p>
              </>
            ) : null}
            {house && house.result.decidedBy === 'contingent' ? (
              <p>
                No candidate reached 270, so the House decided: <b>{house.result.winnerId ? house.result.finalists.find(c => c.id === house.result.winnerId)?.name : 'a deadlock'}</b>.{' '}
                <button className="btn" onClick={() => setHouseShow(true)}>See the House vote</button>
              </p>
            ) : null}
            {sc.modifiers && sc.modifiers.length > 0 ? (
              <>
                <h4>Awkward races tonight ({sc.difficulty})</h4>
                <ul className="modifier-list">
                  {sc.modifiers.map((m, i) => (
                    <li key={i}>
                      <b>{m.label}</b> — {m.detail}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        ) : (
          <p className="muted small">The full reveal of the scenario (polling bias, early-vote tilt, archetype) unlocks when the count finishes.</p>
        )}
        {houseShow && <ContingentElection game={game} onClose={() => setHouseShow(false)}/>}
        <div className="mfoot">
          <button className="btn" onClick={onClose}>
            Back to the desk
          </button>
          <button className="btn primary" onClick={onNew}>
            New scenario
          </button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
