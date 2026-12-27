import type { Game } from '../sim/engine';
import { RaceNotes } from './RaceNotes';
import type { Contest } from '../sim/types';
import { contestDelegates } from '../sim/primary';
import type { MpCtx } from './store';
import { fmtPct, fmtVotes, ranked } from './format';
import { primaryColor, primaryDate, primaryRule } from './PrimaryBroadcast';
import { primaryGuidance, nextPrimaryToWatch } from './primary-guidance';
import { inParty } from './primary-party';

export function PrimaryToolbar({ game, selected, select, mp, party, raceList, showRaceList }: { game: Game; selected: string | null; select: (id:string|null)=>void; mp:MpCtx|null; party?: 'D' | 'R'; raceList?: boolean; showRaceList?: () => void }) {
  const next = nextPrimaryToWatch(game, mp?.staged, party);
  return <div className="primary-live-toolbar">
    <button className="btn" aria-pressed={!selected} onClick={()=>select(null)}>National map</button>
    {!raceList && <label><span>On the board</span><select value={selected??''} onChange={e=>select(e.target.value||null)}><option value="">All states</option>{[...new Set(game.contests.map(c=>c.primary!.date))].sort().map(day=><optgroup key={day} label={primaryDate(day)}>{game.contests.filter(c=>c.primary!.date===day&&inParty(c,party)).sort((x,y)=>x.closeT-y.closeT||Number(!!x.primary!.downBallot)-Number(!!y.primary!.downBallot)||x.title.localeCompare(y.title)).map(c=><option key={c.id} value={c.id}>{c.title}{c.pctIn===1?' ✓':''}</option>)}</optgroup>)}</select></label>}
    {!raceList && !mp && showRaceList && <button className="btn ghost" onClick={showRaceList}>Race list</button>}
    {next && next.id!==selected && <button className="btn ghost" onClick={()=>select(next.id)}>Follow {next.stateName} →</button>}
    {!!mp?.staged.size && <details className="primary-staged-review"><summary>{mp.staged.size} staged call{mp.staged.size===1?'':'s'}</summary><div><p>Private until everyone locks in.</p>{[...mp.staged].map(([id,index])=><button className="btn" key={id} onClick={()=>select(id)}>{game.byId.get(id)?.stateName} · {game.byId.get(id)?.cands[index].name}</button>)}</div></details>}
    <span>Double-click a state for counties</span>
  </div>;
}

/** Whether a call (or a staged room call) can be made on this race right now. */
export function primaryCanCall(game: Game, contest: Contest | undefined, mp: MpCtx | null, paused: boolean): boolean {
  if (!contest || paused || game.calls.has(contest.id) || game.t < contest.closeT || contest.total === 0) return false;
  const order = ranked(contest);
  if (contest.pctIn === 1 && contest.votes[order[0]] === contest.votes[order[1]]) return false;
  return !mp || !(mp.spectating || mp.locked || !mp.connected || game.isFinished());
}

export function PrimaryDecisionDock({ game, contest, mp, paused, call, analyze, armed, cancelArmed }: { game:Game; contest?:Contest; mp:MpCtx|null; paused:boolean; call:(index:number)=>void; analyze:()=>void; armed?: number; cancelArmed?: ()=>void }) {
  const guidance=primaryGuidance(game,contest), recorded=contest&&game.calls.get(contest.id), staged=contest?mp?.staged.get(contest.id):undefined;
  const blocked=paused||!!mp&&(mp.spectating||mp.locked||!mp.connected||game.isFinished());
  const canCall=primaryCanCall(game,contest,mp,paused);
  if (mp && game.isFinished() && !recorded) { guidance.label='Season complete'; guidance.detail='Review the final delegate standings and your network’s score.'; }
  return <section className="primary-call-controls" aria-label="Make a primary call">
    <div className="primary-decision-state"><small>{recorded?'YOUR CALL':'YOUR DECISION'}</small><b>{contest?.stateName??'National overview'}</b><span>{contest?`${fmtPct(contest.pctIn)} counted`:'Choose a state on the map'}</span></div>
    <div className="primary-decision-guidance"><strong data-tone={guidance.tone}>{guidance.label}</strong><p>{guidance.detail}</p>{contest&&<button className="primary-analysis-link" onClick={analyze}>Analyze returns & delegates →</button>}</div>
    {contest&&<div className="primary-call-buttons">{recorded?<><strong>{contest.cands[recorded.cand].name} · {recorded.verdict}</strong>{recorded.verdict==='pending'&&!mp&&<button className="btn" onClick={()=>game.retract(contest.id)}>Retract call (penalty)</button>}</>:ranked(contest).map((index,place)=><button className={`btn${staged===index||armed===index?' primary':''}`} key={index} style={{borderBottom:`4px solid ${primaryColor(contest.cands[index].color, index)}`}} disabled={!canCall} aria-keyshortcuts={place<9?String(place+1):undefined} onClick={()=>{cancelArmed?.();call(index);}}>{place<9&&<kbd className="bks-badge">{place+1}</kbd>}{' '}{staged===index?'✓ Staged: ':mp?'Stage ':'Call '}{contest.cands[index].last}</button>)}{staged!==undefined&&!recorded&&<button className="btn ghost" disabled={blocked} onClick={()=>mp!.unstage(contest.id)}>Clear staged call</button>}{armed!==undefined&&<span className="primary-call-confirm" role="status">{mp?'Stage':'Call'} {contest.cands[armed].last}? <kbd className="bks-badge">Enter</kbd> confirms, <kbd className="bks-badge">Esc</kbd> cancels</span>}</div>}
  </section>;
}

export function PrimaryRaceAnalysis({ game, contest, onClose }: {game:Game;contest:Contest;onClose:()=>void}) {
  const order=ranked(contest), guidance=primaryGuidance(game,contest);
  const estimates=contest.total?contestDelegates(contest,true):contest.cands.map(()=>0);
  const outstanding=contest.units.filter(u=>u.done<u.batches.length).map(u=>({unit:u,remaining:Math.max(0,u.expected-u.total)})).sort((a,b)=>b.remaining-a.remaining);
  const types=['Early / mail','Election day','Late / provisional'];
  const reported=types.map((_,type)=>contest.units.reduce((n,u)=>n+u.repT[type].reduce((a,b)=>a+b,0),0));
  const expected=types.map((_,type)=>contest.units.reduce((n,u)=>n+Math.max(0,u.expected*u.expShare[type]-u.repT[type].reduce((a,b)=>a+b,0)),0));
  const lead=contest.votes[order[0]]-contest.votes[order[1]];
  return <section className="modalcard wide primary-analysis"><header className="mhead"><div><small>YOUR PRIMARY DESK</small><h2>{contest.stateName} · Race analysis</h2></div><button className="btn" onClick={onClose}>Back to results</button></header>
    <div className="primary-analysis-summary"><strong>{guidance.label}</strong><p>{guidance.detail}</p><span>{fmtPct(contest.pctIn)} counted · {fmtVotes(contest.total)} votes · {contest.unitsDone}/{contest.units.length} counties complete</span>{contest.total>0&&<p>{lead===0?'Reported leaders are tied.':`${contest.cands[order[0]].last} leads by ${fmtVotes(lead)} votes.`} {game.scenario.assist!=='veteran'&&contest.model&&`${game.scenario.assist==='rookie'?`${fmtPct(contest.model.p)} model confidence · `:''}Model favors ${contest.cands[contest.model.winner].last}.`}</p>}</div>
    <RaceNotes game={game} c={contest}/>
    {contest.primary!.downBallot?<><h3>{primaryRule(contest)}</h3><p className="muted">Whoever finishes first becomes the party’s nominee for this seat in November. There are no delegates.</p></>:<><h3>{contest.primary!.delegates} delegates · {primaryRule(contest)}</h3><p className="muted">{contest.pctIn===1?'Final delegate allocation.':'Current estimates, not awarded delegates. They include expected outstanding votes and can change as returns arrive.'} Calling a winner does not award them every delegate.</p></>}
    <div className="primary-analysis-table"><table className="tbl"><caption className="call-graphic-sr">Candidate vote totals and delegate estimates</caption><thead><tr><th>Candidate</th><th>Votes</th><th>Share</th><th>{contest.pctIn===1?'Delegates':'Est. delegates'}</th></tr></thead><tbody>{order.map(index=><tr key={index}><td><i style={{background:primaryColor(contest.cands[index].color, index)}}/>{contest.cands[index].name}</td><td>{fmtVotes(contest.votes[index])}</td><td>{contest.total?fmtPct(contest.votes[index]/contest.total):'—'}</td><td>{contest.total?estimates[index]:'—'}</td></tr>)}</tbody></table></div>
    <div className="primary-analysis-columns"><section><h3>What’s still out?</h3><p className="muted">Estimates can change. Different vote types may favor different candidates.</p><table className="tbl"><thead><tr><th>Vote type</th><th>Reported</th><th>Est. remaining</th></tr></thead><tbody>{types.map((type,index)=><tr key={type}><td>{type}</td><td>{fmtVotes(reported[index])}</td><td>{contest.pctIn===1?'0':fmtVotes(expected[index])}</td></tr>)}</tbody></table></section><section><h3>Largest outstanding counties</h3>{outstanding.length?<ul>{outstanding.slice(0,5).map(({unit,remaining})=><li key={unit.fips??unit.name}><span>{unit.name}</span><b>~{fmtVotes(remaining)}</b></li>)}</ul>:<p>All counties have finished counting.</p>}</section></div>
  </section>;
}
