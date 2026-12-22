import type { CSSProperties } from 'react';
import { Portrait } from './Broadcast';
import type { CloseRaceSnapshot } from './election-bulletins';
import { fmtVotes, kindLabel } from './format';
import { fitNameCqw } from './name-fit';

export const TOO_CLOSE_DURATION_MS = 9_000;

const PARTY_COLORS: Record<string, [string, string]> = {
  R: ['#ce102c', '#8e0c22'], D: ['#0797d4', '#075983'],
  I: ['#b18a24', '#6d5418'], L: ['#8463a6', '#4b3268'],
  G: ['#2b955f', '#185c39'], O: ['#657486', '#394958'],
};
const partyPosition = (party: string) => party === 'R' ? 0 : party === 'D' ? 2 : 1;

/** One frozen race per frame. Party positions remain fixed regardless of the leader. */
export function TooCloseGraphic({ race, year, ready }: {
  race: CloseRaceSnapshot; year: number; ready: boolean;
}) {
  const candidates = [...race.candidates].sort((a, b) => partyPosition(a.candidate.party) - partyPosition(b.candidate.party)).slice(0, 2);
  const difference = Math.abs((candidates[0]?.votes ?? 0) - (candidates[1]?.votes ?? 0));
  const counted = Math.min(100, Math.max(0, race.pctIn * 100));
  const electoral = race.kind === 'PRES' || race.kind === 'PRES_CD';
  const yearText = String(year);
  const renderCandidate = (index: number) => {
    const result = candidates[index];
    if (!result) return <div className="tcc-candidate tcc-candidate-empty" aria-hidden="true"/>;
    const person = result.candidate;
    const colors = PARTY_COLORS[person.party] ?? PARTY_COLORS.O;
    const percent = (race.total > 0 ? result.votes / race.total * 100 : 0).toFixed(1);
    return <section className={`tcc-candidate tcc-candidate-${index === 0 ? 'left' : 'right'}`} data-party={person.party}
      aria-label={`${person.name}, ${percent} percent, ${fmtVotes(result.votes)} votes`}
      style={{ '--tcc-party': colors[0], '--tcc-party-dark': colors[1], '--tcc-name-size': `${fitNameCqw(person.last, 4, 35)}cqw` } as CSSProperties}>
      <div className="tcc-photo"><Portrait candidate={person} editable={false}/></div>
      <div className="tcc-result-strip">
        <div className="tcc-percentage" aria-hidden="true"><svg viewBox="0 0 150 118"><text className="tcc-percentage-value" x="3" y="103" textLength="112" lengthAdjust="spacingAndGlyphs">{percent}</text><text className="tcc-percentage-mark" x="121" y="59">%</text></svg></div>
        <div className="tcc-candidate-name"><strong>{person.last}</strong><span>{fmtVotes(result.votes)}</span></div>
      </div>
    </section>;
  };
  return <section className="tcc-reference-art" data-ready={ready} aria-label={`${race.stateName} ${kindLabel(race.kind)} — too close to call`}>
    <header className="tcc-header">
      <div className="tcc-election-mark" aria-label={`Election ${year}`}>
        <img className="tcc-mark" src="/broadcast/decision-desk-mark.svg" alt=""/>
        <span>{yearText.slice(0, 2)}<b>{yearText.slice(2)}</b></span>
      </div>
      <h3 style={{ '--tcc-state-size': `${Math.min(7.6, 79 / Math.max(7, race.stateName.length))}cqw` } as CSSProperties}>{race.stateName}</h3>
      {electoral && race.electoralVotes !== undefined ? <div className="tcc-electoral"><b>{race.electoralVotes}</b><span>ELECTORAL<br/>{race.electoralVotes === 1 ? 'VOTE' : 'VOTES'}</span></div>
        : <div className="tcc-office">{kindLabel(race.kind)}</div>}
      <div className="tcc-counted" aria-label={`${counted.toFixed(1)} percent of expected votes counted`}>
        <div><b>{Math.round(counted)}</b><span>% IN</span></div><i><em style={{ width: `${counted}%` }}/></i>
      </div>
    </header>
    <div className="tcc-comparison">
      {renderCandidate(0)}
      <aside className="tcc-center">
        <h2 id="election-bulletin-title">TOO<br/>CLOSE<br/>TO CALL</h2>
        <div className="tcc-difference"><span>DIFFERENCE</span><strong style={{ fontSize: `${Math.min(4.2, 27 / Math.max(6, fmtVotes(difference).length))}cqw` }}>{fmtVotes(difference)}</strong></div>
      </aside>
      {renderCandidate(1)}
    </div>
    <div className="tcc-bottom" aria-hidden="true"/>
  </section>;
}
