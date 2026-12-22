import type { CSSProperties } from 'react';
import type { Candidate, Contest } from '../sim/types';
import { Portrait } from './Broadcast';
import { captureStateCallResults, type StateCallResults } from './state-call-results';
import { fitNameCqw } from './name-fit';

const COLORS: Record<string, string> = { D: '#0099dc', R: '#e12427', I: '#a77619', L: '#8060b0', G: '#19844d', O: '#566575' };
const DARK: Record<string, string> = { D: '#00638c', R: '#920d18' };
const number = (value: number) => Math.round(value).toLocaleString('en-US');
const sidebarNumberStyle = (value: number): CSSProperties => ({ fontSize: `${number(value).length > 9 ? 31 / number(value).length : 3.5}cqw` });

export function presidentialStateResultFacts(contest: Contest, winner: number, results = captureStateCallResults(contest)) {
  const democrat = contest.cands.findIndex(candidate => candidate.party === 'D');
  const republican = contest.cands.findIndex(candidate => candidate.party === 'R');
  const majorPartyCall = winner === democrat || winner === republican;
  const opponent = majorPartyCall && democrat >= 0 && republican >= 0 ? winner === democrat ? republican : democrat
    : contest.cands.map((_, index) => index).filter(index => index !== winner)
      .sort((a, b) => (results.votes[b] ?? 0) - (results.votes[a] ?? 0) || a - b)[0];
  // Party positions never depend on the winner, vote lead, or the scenario's array order.
  const position = (index: number) => contest.cands[index]?.party === 'R' ? 0 : contest.cands[index]?.party === 'D' ? 2 : 1;
  const order = [winner, opponent].filter(index => index !== undefined).sort((a, b) => position(a) - position(b) || a - b);
  return { winner, opponent, order, reported: results.total, expected: results.expected, remaining: results.remaining,
    difference: Math.abs((results.votes[winner] ?? 0) - (results.votes[opponent] ?? 0)),
    others: contest.cands.map((_, index) => index).filter(index => !order.includes(index)) };
}

/** The two-candidate state call board: all totals come from reported returns and desk estimates. */
export function PresidentialStateResults({ contest, candidates, winner, results = captureStateCallResults(contest) }: { contest: Contest; candidates: Candidate[]; winner: number; results?: StateCallResults }) {
  const facts = presidentialStateResultFacts(contest, winner, results);
  const called = candidates[winner];
  const percentage = (index: number) => facts.reported ? ((results.votes[index] ?? 0) / facts.reported * 100).toFixed(1) : '0.0';
  const counted = Math.min(100, Math.max(0, results.pctIn * 100));
  return <div className="pres-state-results state-call-winner" data-presidential-state-results data-party={called.party} style={{ '--result-winner': COLORS[called.party] ?? COLORS.O } as CSSProperties}>
    <header className="pres-state-heading">
      <span className="pres-state-tick" aria-label="Projected winner"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M9 50 38 79 90 8"/></svg></span>
      <h3 style={{ '--result-title-size': `${Math.min(6.5, 66 / Math.max(7, contest.stateName.length))}cqw` } as CSSProperties}>{contest.kind === 'PRES_CD' ? contest.label : contest.stateName}</h3>
      <div className="pres-state-ev"><b>{contest.ev}</b><span>ELECTORAL<br/>{contest.ev === 1 ? 'VOTE' : 'VOTES'}</span></div>
      <div className="pres-state-counted"><div><b>{counted.toFixed(1)}</b><span>% IN</span></div><i><em style={{ width: `${counted}%` }}/></i></div>
    </header>
    <div className="pres-state-body">
      {facts.order.map(index => {
        const person = candidates[index];
        if (!person) return null;
        return <section key={index} className={`pres-state-person${index === winner ? ' is-winner' : ''}`} aria-label={`${person.name}, ${percentage(index)} percent, ${number(results.votes[index] ?? 0)} votes${index === winner ? ', projected winner' : ''}`} data-party={person.party} style={{ '--result-color': COLORS[person.party] ?? COLORS.O, '--result-dark': DARK[person.party] ?? COLORS[person.party] ?? COLORS.O } as CSSProperties}>
          <div className="pres-state-photo"><Portrait candidate={person} editable={false}/></div>
          {index === winner && <div className="pres-state-winner-label">PROJECTED WINNER</div>}
          <div className="pres-state-stat"><div className="pres-state-percent"><svg viewBox="0 0 150 118" aria-hidden="true"><text className="pres-state-percent-value" x="3" y="103" textLength="112" lengthAdjust="spacingAndGlyphs">{percentage(index)}</text><text className="pres-state-percent-mark" x="121" y="59">%</text></svg></div><div className="pres-state-name"><strong style={{ fontSize: `${fitNameCqw(person.last, 3.9, 32)}cqw` }}>{person.last}</strong><span>{number(results.votes[index] ?? 0)}</span></div></div>
        </section>;
      })}
      <aside className="pres-state-expected" aria-label="Expected vote">
        <h4>EXPECTED VOTE</h4>
        <div className="pres-state-total"><b>{number(facts.expected)}</b><span>ESTIMATED</span></div>
        <div className="pres-state-meter"><div className="pres-state-meter-fill" style={{ height: `${counted}%` }}/><i style={{ bottom: `${counted}%` }}/></div>
        <div className="pres-state-remaining"><small>ESTIMATED</small><b style={sidebarNumberStyle(facts.remaining)}>{number(facts.remaining)}</b><span>REMAINING</span></div>
        <div className="pres-state-reported"><b style={sidebarNumberStyle(facts.reported)}>{number(facts.reported)}</b><span>REPORTED</span></div>
      </aside>
    </div>
    <footer className="pres-state-difference"><span>DIFFERENCE: <b>{number(facts.difference)}</b></span>{facts.others.length > 0 && <small>{facts.others.map(index => `${candidates[index].last} ${percentage(index)}%`).join(' · ')}</small>}</footer>
  </div>;
}
