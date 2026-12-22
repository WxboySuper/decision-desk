import type { ReactNode } from 'react';
import type { Game } from '../sim/engine';
import { closingsAt } from './election-bulletins';
import { fmtCloseHour } from './format';
import type { CueAction } from './broadcaster-types';
import { pollClosingCue, pollClosingReadyLabel } from './broadcaster-cue';

export function PollClosingsPanel({ game, heldCloseT, onCue, cuedCloseTs, matches, renderPin }: {
  game: Game;
  /** closeT the clock is holding at for a live countdown, if any */
  heldCloseT: number | null;
  onCue: (action: CueAction) => void;
  /** closings already in the cue */
  cuedCloseTs?: number[];
  matches?: (closeT: number, description: string) => boolean;
  renderPin?: (closeT: number) => ReactNode;
}) {
  const closeTs = [...new Set(game.contests.filter(contest => !contest.primary).map(contest => contest.closeT))].sort((a, b) => a - b);
  const nextCloseT = closeTs.find(closeT => closeT > game.t);
  const cued = new Set(cuedCloseTs ?? []);

  const rows = closeTs.map(closeT => ({ closeT, states: closingsAt(game, closeT) }))
    .filter(({ closeT, states }) => !matches || matches(closeT, `Poll closings ${fmtCloseHour(closeT)} ${states.map(state => state.stateName).join(' ')}`));

  return <section className="bpc-panel" aria-label="Poll closings">
    <header className="bpc-head">
      <h3>Poll closings</h3>
    </header>
    {rows.length === 0 ? <p className="bpc-empty">{closeTs.length ? 'No poll closings match.' : 'No poll closings in this night.'}</p> :
      <ol className="bpc-list">
        {rows.map(({ closeT, states }) => {
          const cue = pollClosingCue(closeT, game.t, heldCloseT);
          const mode = cue.overlay.mode;
          const isHeld = closeT === heldCloseT;
          const isNext = closeT === nextCloseT;
          const hasCued = cued.has(closeT);
          const names = states.slice(0, 3).map(state => state.stateName);
          const extra = states.length - names.length;
          const stateNames = `${names.join(', ')}${extra > 0 ? ` +${extra}` : ''}`;
          const presidentialContests = game.contests.filter(contest => !contest.primary && contest.closeT === closeT && (contest.kind === 'PRES' || contest.kind === 'PRES_CD'));
          const statewideByState = new Map<string, number>();
          const districtByState = new Map<string, number>();
          for (const contest of presidentialContests) {
            const target = contest.kind === 'PRES' ? statewideByState : districtByState;
            target.set(contest.state, (target.get(contest.state) ?? 0) + contest.ev);
          }
          const evs = [...new Set([...statewideByState.keys(), ...districtByState.keys()])]
            .reduce((total, state) => total + (statewideByState.get(state) ?? districtByState.get(state) ?? 0), 0);
          const modeLabel = pollClosingReadyLabel(mode);
          return <li key={closeT} className={`bpc-row${isHeld ? ' bpc-held' : ''}${isNext ? ' bpc-next' : ''}`} data-close-t={closeT} data-mode={mode}>
            <div className="bpc-row-main">
              <div className="bpc-time-line">
                <time>{fmtCloseHour(closeT)}</time>
                {isHeld && <span className="bpc-flag">HELD</span>}
                {!isHeld && isNext && <span className="bpc-flag">NEXT</span>}
                {hasCued && <span className="bpc-cued">Ready</span>}
              </div>
              <div className="bpc-summary"><strong>{states.length} {states.length === 1 ? 'state' : 'states'}</strong><span>{stateNames}</span></div>
              {game.scenario.modes.pres && <div className="bpc-ev">{evs} EV at stake</div>}
            </div>
            <button type="button" className="bpc-cue" onClick={() => onCue(cue)} aria-label={`${modeLabel} for ${fmtCloseHour(closeT)}`}>
              {modeLabel}
            </button>
            {renderPin?.(closeT)}
          </li>;
        })}
      </ol>}
  </section>;
}
