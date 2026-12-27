import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { contestDelegates } from '../sim/primary';
import { fmtPct, fmtVotes, ranked } from './format';
import { primaryColor, primaryRule } from './PrimaryBroadcast';

/** What only a primary has, inside the shared race analysis panel: the rule, delegate estimates and what is still out. */
export function PrimaryRaceInfo({ game, contest }: { game: Game; contest: Contest }) {
  const order=ranked(contest);
  const estimates=contest.total?contestDelegates(contest,true):contest.cands.map(()=>0);
  const outstanding=contest.units.filter(u=>u.done<u.batches.length).map(u=>({unit:u,remaining:Math.max(0,u.expected-u.total)})).sort((a,b)=>b.remaining-a.remaining);
  const types=['Early / mail','Election day','Late / provisional'];
  const reported=types.map((_,type)=>contest.units.reduce((n,u)=>n+u.repT[type].reduce((a,b)=>a+b,0),0));
  const expected=types.map((_,type)=>contest.units.reduce((n,u)=>n+Math.max(0,u.expected*u.expShare[type]-u.repT[type].reduce((a,b)=>a+b,0)),0));
  return <div className="primary-analysis">
    {contest.primary!.downBallot?<><h3>{primaryRule(contest)}</h3><p className="muted">Whoever finishes first becomes the party’s nominee for this seat in November. There are no delegates.</p></>:<><h3>{contest.primary!.delegates} delegates · {primaryRule(contest)}</h3><p className="muted">{contest.pctIn===1?'Final delegate allocation.':'Current estimates, not awarded delegates. They include expected outstanding votes and can change as returns arrive.'} Calling a winner does not award them every delegate.</p></>}
    <div className="primary-analysis-table"><table className="tbl"><caption className="call-graphic-sr">Candidate vote totals</caption><thead><tr><th>Candidate</th><th>Votes</th><th>Share</th>{!contest.primary!.downBallot&&<th>{contest.pctIn===1?'Delegates':'Est. delegates'}</th>}</tr></thead><tbody>{order.map(index=><tr key={index}><td><i style={{background:primaryColor(contest.cands[index].color, index)}}/>{contest.cands[index].name}</td><td>{fmtVotes(contest.votes[index])}</td><td>{contest.total?fmtPct(contest.votes[index]/contest.total):'—'}</td>{!contest.primary!.downBallot&&<td>{contest.total?estimates[index]:'—'}</td>}</tr>)}</tbody></table></div>
    <div className="primary-analysis-columns"><section><h3>What’s still out?</h3><p className="muted">Estimates can change. Different vote types may favor different candidates.</p><table className="tbl"><thead><tr><th>Vote type</th><th>Reported</th><th>Est. remaining</th></tr></thead><tbody>{types.map((type,index)=><tr key={type}><td>{type}</td><td>{fmtVotes(reported[index])}</td><td>{contest.pctIn===1?'0':fmtVotes(expected[index])}</td></tr>)}</tbody></table></section><section><h3>Largest outstanding counties</h3>{outstanding.length?<ul>{outstanding.slice(0,5).map(({unit,remaining})=><li key={unit.fips??unit.name}><span>{unit.name}</span><b>~{fmtVotes(remaining)}</b></li>)}</ul>:<p>All counties have finished counting.</p>}</section></div>
  </div>;
}
