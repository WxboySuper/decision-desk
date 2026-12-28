import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { contestDelegates } from '../sim/primary';
import type { MpCtx } from './store';
import { fmtPct, fmtVotes, ranked } from './format';
import { primaryColor, primaryDate, primaryRule } from './PrimaryBroadcast';
import { primaryGuidance, nextPrimaryToWatch } from './primary-guidance';
import { inParty } from './primary-party';
import { KitButton } from './kit/components';

export function PrimaryToolbar({ game, selected, select, mp, party, raceList, showRaceList }: { game: Game; selected: string | null; select: (id:string|null)=>void; mp:MpCtx|null; party?: 'D' | 'R'; raceList?: boolean; showRaceList?: () => void }) {
  const next = nextPrimaryToWatch(game, mp?.staged, party);
  return <div className="kit-tabbar primary-toolbar">
    <KitButton aria-pressed={!selected} onClick={()=>select(null)}>National map</KitButton>
    {!raceList && <label><span>On the board</span><select value={selected??''} onChange={e=>select(e.target.value||null)}><option value="">All states</option>{[...new Set(game.contests.map(c=>c.primary!.date))].sort().map(day=><optgroup key={day} label={primaryDate(day)}>{game.contests.filter(c=>c.primary!.date===day&&inParty(c,party)).sort((x,y)=>x.closeT-y.closeT||Number(!!x.primary!.downBallot)-Number(!!y.primary!.downBallot)||x.title.localeCompare(y.title)).map(c=><option key={c.id} value={c.id}>{c.title}{c.pctIn===1?' ✓':''}</option>)}</optgroup>)}</select></label>}
    {!raceList && !mp && showRaceList && <KitButton variant="ghost" onClick={showRaceList}>Race list</KitButton>}
    {next && next.id!==selected && <KitButton variant="ghost" onClick={()=>select(next.id)}>Follow {next.stateName} →</KitButton>}
    {!!mp?.staged.size && <details className="primary-staged-review"><summary>{mp.staged.size} staged call{mp.staged.size===1?'':'s'}</summary><div><p>Private until everyone locks in.</p>{[...mp.staged].map(([id,index])=><KitButton key={id} onClick={()=>select(id)}>{game.byId.get(id)?.stateName} · {game.byId.get(id)?.cands[index].name}</KitButton>)}</div></details>}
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
  return <section className="kit-call-dock primary-call-dock" aria-label="Make a primary call"><div className="kit-call-dock-body">
    <div className="primary-decision-state"><small>{recorded?'YOUR CALL':'YOUR DECISION'}</small><b>{contest?.stateName??'National overview'}</b><span>{contest?`${fmtPct(contest.pctIn)} counted`:'Choose a state on the map'}</span></div>
    <div className="primary-decision-guidance"><strong data-tone={guidance.tone}>{guidance.label}</strong><p>{guidance.detail}</p>{contest&&<button className="primary-analysis-link" onClick={analyze}>Analyze returns & delegates →</button>}</div>
    {contest&&<div className="primary-call-buttons">{recorded?<><strong>{contest.cands[recorded.cand].name} · {recorded.verdict}</strong>{recorded.verdict==='pending'&&!mp&&<KitButton onClick={()=>game.retract(contest.id)}>Retract call (penalty)</KitButton>}</>:ranked(contest).map((index,place)=><KitButton variant={staged===index||armed===index?'primary':'default'} key={index} style={{borderBottom:`4px solid ${primaryColor(contest.cands[index].color, index)}`}} disabled={!canCall} aria-keyshortcuts={place<9?String(place+1):undefined} onClick={()=>{cancelArmed?.();call(index);}}>{place<9&&<kbd className="bks-badge">{place+1}</kbd>}{' '}{staged===index?'✓ Staged: ':mp?'Stage ':'Call '}{contest.cands[index].last}</KitButton>)}{staged!==undefined&&!recorded&&<KitButton variant="ghost" disabled={blocked} onClick={()=>mp!.unstage(contest.id)}>Clear staged call</KitButton>}{armed!==undefined&&<span className="primary-call-confirm" role="status">{mp?'Stage':'Call'} {contest.cands[armed].last}? <kbd className="bks-badge">Enter</kbd> confirms, <kbd className="bks-badge">Esc</kbd> cancels</span>}</div>}
  </div></section>;
}
