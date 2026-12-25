import { useState } from 'react';
import type { Game } from '../sim/engine';
import type { BroadcastDeskDecision } from '../shared/broadcast';
import { fmtCloseHour, fmtPct, leaderIdx, leadMargin, partyColor } from './format';
import { broadcasterRaceTag } from './broadcaster-race-tag';
import { confidenceExplanation } from './confidence-explanation';

/** The human decision desk's call card for one race: project a winner, declare it too close, or retract the call.
 *  A decision goes to the room; nothing airs until Graphics takes it. */
export function BroadcastDeskCall({ game, contestId, aired, onDecide, readOnly, status }: {
  game: Game;
  contestId: string | null;
  aired: (contestId: string) => boolean;
  onDecide?: (decision: BroadcastDeskDecision) => void;
  /** The anchor's race card: the numbers, no call controls. */
  readOnly?: boolean;
  /** The desk's label for the race (too early, leaning, called…). */
  status?: string;
}) {
  const [confirm, setConfirm] = useState<number | 'tooClose' | null>(null);
  const contest = contestId ? game.byId.get(contestId) : undefined;
  if (!contest) return <section className="bcr-deskcall is-empty" aria-label={readOnly ? 'Race card' : 'Desk call'}><p>{readOnly ? 'Click a race for its numbers.' : 'Pick a race to work it.'}</p></section>;
  const call = game.deskCallFor(contest.id);
  const open = game.t < contest.closeT;
  const leader = leaderIdx(contest);
  const confidence = contest.model?.pLeader;
  const total = contest.cands.reduce((n, _, i) => n + (contest.votes?.[i] ?? 0), 0);
  const decide = (decision: BroadcastDeskDecision) => { setConfirm(null); onDecide?.(decision); };
  return <section className="bcr-deskcall" aria-label={readOnly ? 'Race card' : 'Desk call'}>
    <header><b>{broadcasterRaceTag(contest)}</b><span>{contest.title}</span></header>
    <dl>
      <div><dt>Counted</dt><dd>{fmtPct(contest.pctIn, 0)}</dd></div>
      <div><dt>Margin</dt><dd>{total ? fmtPct(leadMargin(contest)) : '—'}</dd></div>
      <div><dt>Model</dt><dd>{confidence !== undefined ? fmtPct(confidence, 0) : '—'}</dd></div>
    </dl>
    {confidence !== undefined && <p className="bcr-hint">{confidenceExplanation(contest)}</p>}
    <ul className="bcr-deskcall-cands">{contest.cands.map((cand, i) => <li key={i} className={i === leader ? 'is-leading' : ''}>
      <i style={{ background: partyColor(cand.party) }} aria-hidden="true" /><b>{cand.name}</b>
      <span>{total ? fmtPct((contest.votes?.[i] ?? 0) / total) : '—'}</span>
    </li>)}</ul>
    {readOnly ? <p className="bcr-hint">{status ?? ''}{aired(contest.id) ? ' · called on air' : ''}</p>
    : call ? <div className="bcr-deskcall-state">
      <p>You called it for <b>{contest.cands[call.cand]?.name ?? '—'}</b>. {aired(contest.id) ? 'On air.' : 'Waiting for Graphics to air it.'}</p>
      <button type="button" className="btn ghost" onClick={() => decide({ contestId: contest.id, retractCallId: call.callId })}>Retract this call</button>
    </div> : open ? <p className="bcr-hint">Polls close at {fmtCloseHour(contest.closeT)}. You can call it after that.</p>
    : confirm !== null ? <div className="bcr-deskcall-confirm" role="group" aria-label="Confirm call">
      <p>{confirm === 'tooClose' ? 'Declare this race too close to call?' : `Project ${contest.cands[confirm]?.name} the winner?`}</p>
      <button type="button" className="btn primary" onClick={() => decide(confirm === 'tooClose' ? { contestId: contest.id, tooClose: true as const } : { contestId: contest.id, cand: confirm })}>Confirm</button>
      <button type="button" className="btn ghost" onClick={() => setConfirm(null)}>Cancel</button>
    </div> : <div className="bcr-deskcall-actions">
      {contest.cands.map((cand, i) => <button key={i} type="button" className="btn" onClick={() => setConfirm(i)}>Call for {cand.name}</button>)}
      <button type="button" className="btn ghost" onClick={() => setConfirm('tooClose')}>Too close to call</button>
    </div>}
  </section>;
}
