import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Game } from '../sim/engine';
import type { Candidate, Party } from '../sim/types';
import { PRESIDENTIAL_MAJORITY, presidentialCalledVotes, presidentialCandidateKey } from './presidential-projection';
import { useGameVersion } from './store';
import { presidentialStatus } from './contingent';
import { fitNameCqw } from './name-fit';

const COLORS: Record<Party, string> = { D: '#269fed', R: '#eb3037', I: '#ac821b', L: '#8760b7', G: '#2c9659', O: '#737b85' };
interface NomineeTotal { candidate: Candidate; electoralVotes: number }

/** Use the same valid candidate-level calls as the presidential projection announcement. */
export function presidentialOverview(game: Game) {
  const races = game.contests.filter(contest => contest.kind === 'PRES' || contest.kind === 'PRES_CD');
  const total = races.reduce((sum, race) => sum + race.ev, 0);
  const called = presidentialCalledVotes(game);
  const nationalCandidates = races.find(contest => contest.kind === 'PRES')?.cands ?? [];
  const nominees = new Map<string, NomineeTotal>();
  for (const candidate of nationalCandidates) {
    const key = presidentialCandidateKey(candidate);
    nominees.set(key, called.get(key) ?? { candidate, electoralVotes: 0 });
  }
  for (const [key, entry] of called) nominees.set(key, entry);
  const entries = [...nominees.values()];
  const major = (party: 'D' | 'R') => entries.filter(entry => entry.candidate.party === party).sort((a, b) => b.electoralVotes - a.electoralVotes)[0];
  const dem = major('D'), rep = major('R');
  const others = entries.filter(entry => entry !== dem && entry !== rep && entry.electoralVotes > 0).sort((a, b) => b.electoralVotes - a.electoralVotes);
  const calledTotal = [...called.values()].reduce((sum, entry) => sum + entry.electoralVotes, 0);
  return { total, dem, rep, others, undecided: Math.max(0, total - calledTotal), winner: entries.find(entry => entry.electoralVotes >= PRESIDENTIAL_MAJORITY) };
}

function CandidateTotal({ entry, party }: { entry?: NomineeTotal; party: 'D' | 'R' }) {
  const count = entry?.electoralVotes ?? 0;
  const candidate = entry?.candidate;
  const last = candidate?.last ?? (party === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN');
  const first = candidate ? candidate.name.toLocaleLowerCase().endsWith(last.toLocaleLowerCase()) ? candidate.name.slice(0, -last.length).trim() : candidate.name : 'NOMINEE';
  const remaining = Math.max(0, PRESIDENTIAL_MAJORITY - count);
  return <article className={`pres-totals-candidate pres-totals-${party.toLowerCase()}`} aria-label={`${candidate?.name ?? last}: ${count} electoral votes`} style={{ '--pres-totals-party': COLORS[party], '--pres-totals-name-size': `${fitNameCqw(last, 4.7, 30)}cqw` } as CSSProperties}>
    <div className="pres-totals-name"><span>{first}</span><strong>{last}</strong></div>
    <div className="pres-totals-count"><span className="pres-totals-party-badge">{party}</span><b>{count}</b></div>
    <p className="pres-totals-vote-label">ELECTORAL VOTES</p>
    <div className="pres-totals-progress" role="progressbar" aria-label={`${candidate?.name ?? last}: progress to 270`} aria-valuemin={0} aria-valuemax={PRESIDENTIAL_MAJORITY} aria-valuenow={Math.min(PRESIDENTIAL_MAJORITY, count)} aria-valuetext={`${count} electoral votes; ${remaining ? `${remaining} needed to win` : '270 threshold reached'}`}><i style={{ width: `${Math.min(100, count / PRESIDENTIAL_MAJORITY * 100)}%` }}/></div>
    <p className="pres-totals-needed">{remaining ? <><b>{remaining}</b> MORE TO WIN</> : <>✓ PROJECTED WINNER</>}</p>
  </article>;
}

/** A national electoral-vote board; its companion Map view remains in Broadcast. */
export function PresidentialTotals({ game, clean = false, viewSwitch }: { game: Game; clean?: boolean; viewSwitch?: ReactNode }) {
  const version = useGameVersion(game);
  const { total, dem, rep, others, undecided, winner } = useMemo(() => presidentialOverview(game), [game, version]);
  const status = useMemo(() => presidentialStatus(game), [game, version]);
  const otherTotal = others.reduce((sum, entry) => sum + entry.electoralVotes, 0);
  const parts = [
    { key: 'D', name: dem?.candidate.name ?? 'Democratic nominee', count: dem?.electoralVotes ?? 0, color: COLORS.D },
    { key: 'O', name: 'Other candidates', count: otherTotal, color: '#ac821b' },
    { key: 'U', name: 'Undecided', count: undecided, color: '#c9ced1' },
    { key: 'R', name: rep?.candidate.name ?? 'Republican nominee', count: rep?.electoralVotes ?? 0, color: COLORS.R },
  ];
  return <section className={`pres-totals ${clean ? 'pres-totals-clean' : ''}`} aria-label="Presidential electoral vote totals">
    <header className="pres-totals-title"><h2>ROAD TO 270</h2>{viewSwitch}<div><b>{undecided}</b><span>ELECTORAL VOTES<br/>UNDECIDED</span></div></header>
    <div className="pres-totals-scoreboard">
      <CandidateTotal entry={dem} party="D"/>
      <div className="pres-totals-target"><span>NEEDED TO WIN</span><strong>{PRESIDENTIAL_MAJORITY}</strong><i aria-hidden="true"/><p>{winner ? <><b>{winner.candidate.last}</b><br/>PRESIDENT-ELECT</> : status === 'contingent' ? <><b>NO ONE AT 270</b><br/>THE HOUSE DECIDES</> : status === 'no-path' ? <><b>NO PATH TO 270</b><br/>FOR ANY CANDIDATE</> : <>THE PRESIDENCY</>}</p></div>
      <CandidateTotal entry={rep} party="R"/>
    </div>
    <div className="pres-totals-college"><div className="pres-totals-college-title"><span>THE ELECTORAL COLLEGE</span><b>{total} ELECTORAL VOTES</b></div><div className="pres-totals-bar" role="img" aria-label={parts.map(part => `${part.name}: ${part.count}`).join(', ')}>{parts.filter(part => part.count > 0).map(part => <span key={part.key} style={{ flex: part.count, background: part.color }} title={`${part.name}: ${part.count} electoral votes`}>{part.count / Math.max(1, total) > .055 ? part.count : ''}</span>)}</div><div className="pres-totals-legend"><span><i style={{ background: COLORS.D }}/>Democratic</span><span><i style={{ background: COLORS.R }}/>Republican</span>{otherTotal > 0 && <span><i style={{ background: '#ac821b' }}/>Other candidates · {otherTotal}</span>}<span><i style={{ background: '#c9ced1' }}/>Undecided</span></div></div>
    <footer className="pres-totals-footer">{others.length > 0 ? <div className="pres-totals-others" aria-label="Other candidate electoral totals">{others.map(entry => <span key={presidentialCandidateKey(entry.candidate)}><i style={{ background: COLORS[entry.candidate.party] }}/>{entry.candidate.name} <small>({entry.candidate.party})</small><b>{entry.electoralVotes}</b></span>)}</div> : <p>Electoral votes from your projections. Maine and Nebraska districts are counted separately.</p>}<small>{game.scenario.network} · PRESIDENTIAL PROJECTIONS</small></footer>
  </section>;
}
