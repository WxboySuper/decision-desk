import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { ranked } from './format';

/** Guidance uses only the desk's reported returns and model, never the hidden outcome. */
export function primaryGuidance(game: Game, contest?: Contest) {
  if (!contest) return { label: 'Choose a state', detail: 'Inspect returns, then project a winner when the evidence is strong.', tone: 'wait' };
  const recorded = game.calls.get(contest.id);
  if (recorded && recorded.verdict !== 'retracted') return { label: 'Call recorded', detail: 'Bring in more returns. Delegates are awarded when the count finishes.', tone: 'called' };
  if (game.t < contest.closeT) return { label: 'Polls still open', detail: 'Use Next returns to reach the next contest. You can wait without making a call.', tone: 'wait' };
  if (!contest.total) return { label: 'Awaiting first returns', detail: 'Use Next returns. A state cannot be called before votes arrive.', tone: 'wait' };
  const order = ranked(contest), tied = contest.votes[order[0]] === contest.votes[order[1]];
  if (contest.pctIn === 1) return { label: tied ? 'Count tied' : 'Count complete', detail: tied ? 'The reported leaders are tied. There is no sole winner to project.' : 'Every county has finished. Review the final totals and make your call.', tone: tied ? 'wait' : 'ready' };
  if (game.scenario.assist === 'veteran') return { label: 'Review the returns', detail: 'Compare the lead with outstanding votes. Early leaders can change.', tone: 'review' };
  if (contest.pctIn < .1 || (contest.model?.p ?? 0) < .95) return { label: 'Wait for more evidence', detail: 'The result is still uncertain. Next returns lets you wait without calling.', tone: 'wait' };
  if ((contest.model?.p ?? 0) < .995 || contest.model?.winner !== order[0]) return { label: 'Review before calling', detail: 'Check which counties and vote types remain. A lead alone is not enough.', tone: 'review' };
  return { label: 'Strong evidence', detail: 'The leader and model agree. Check the outstanding vote before making your call.', tone: 'ready' };
}

export function nextPrimaryToWatch(game: Game, staged?: ReadonlyMap<string, number>, party?: 'D' | 'R') {
  const mine = (c: Contest) => !party || !c.primary?.cycle || c.primary.cycle.party === party;
  const open = game.contests.filter(c => mine(c) && c.closeT <= game.t && c.pctIn < 1).sort((a,b) => a.closeT-b.closeT);
  return open.find(c => !game.calls.has(c.id) && !staged?.has(c.id)) ?? open[0]
    ?? [...game.contests].filter(c => mine(c) && c.pctIn < 1).sort((a,b)=>a.closeT-b.closeT)[0];
}

export function delegateRaceSummary(standing: import('../sim/primary').PrimaryStandings, opts: { beforeContest?: boolean } = {}) {
  const ordered=[...standing.rows].sort((a,b)=>b.allocated-a.allocated||a.index-b.index);
  const leader=ordered[0];
  const beforeContest = opts.beforeContest ?? false;
  if (!leader) return { headline:'No delegates awarded yet', detail:'Delegates are awarded as states finish counting; estimates appear once votes are reported.' };
  if (!standing.allocated) {
    const projectedTotal=standing.rows.reduce((total,row)=>total+row.projected,0);
    const reported=!beforeContest&&(projectedTotal>0||standing.rows.some(row=>row.votes>0));
    if (!beforeContest && projectedTotal>0) {
      const estimateLeader=[...standing.rows].sort((a,b)=>b.projected-a.projected||b.allocated-a.allocated||a.index-b.index)[0]!;
      return { headline:`${estimateLeader.candidate.last} leads the early delegate estimate`, detail:`${estimateLeader.projected.toLocaleString()} estimated delegates from states still counting. Delegates become secured when a count finishes.` };
    }
    return { headline:'No delegates awarded yet', detail: reported ? 'State votes are still being counted. Delegates are awarded when a count finishes.' : 'Delegates are awarded as states finish counting; estimates appear once votes are reported.' };
  }
  if (standing.nominee!==null) {const nominee=standing.rows.find(r=>r.index===standing.nominee)!;return {headline:`${nominee.candidate.last} wins the nomination`,detail:`${nominee.allocated.toLocaleString()} delegates secured — the ${standing.needed.toLocaleString()} majority has been reached.`};}
  if (standing.complete) return {headline:'No candidate reached a majority',detail:'The season ends in a contested convention. Having the most delegates alone does not clinch the nomination.'};
  const tied=ordered.filter(r=>r.allocated===leader.allocated);
  return {headline:tied.length>1?'The delegate lead is tied':`${leader.candidate.last} leads the delegate race`,detail:tied.length>1?`${tied.map(r=>r.candidate.last).join(' and ')} have ${leader.allocated.toLocaleString()} each. ${standing.needed.toLocaleString()} are needed to win.`:`${leader.allocated.toLocaleString()} secured · ${(standing.needed-leader.allocated).toLocaleString()} more needed to win · ${standing.remaining.toLocaleString()} still available.`};
}
