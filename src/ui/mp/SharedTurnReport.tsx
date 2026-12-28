import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../../sim/engine';
import { CallGraphic } from '../CallGraphic';
import { PresidentialProjection } from '../PresidentialProjection';
import { fmtClock, partyColor } from '../format';
import type { MpCtx } from '../store';
import { sharedPollClosingReplay, sharedReportReel, type SharedTurnReport } from './shared-report';
import { fmtCountdown } from './TurnStatus';
import './shared-report.css';
import { ElectionBulletinGraphic } from '../ElectionBulletinGraphic';

const recapRaceNames = (races: { title: string }[]) => races.slice(0, 4).map(race => race.title).join(', ') + (races.length > 4 ? ` and ${races.length - 4} more races` : '');

/** The public report is independent of the viewer's own call ledger. Ready only
 * acknowledges the server barrier; it never advances the simulation locally. */
export function SharedTurnReportModal({ game, report, mp, onReady }: { game: Game; report: SharedTurnReport; mp: MpCtx; onReady: () => void }) {
  const reel = useMemo(() => sharedReportReel(game, report), [game, report]);
  const pollClosingReplay = useMemo(() => sharedPollClosingReplay(report), [report]);
  const [showPollClosings, setShowPollClosings] = useState(false);
  const [step, setStep] = useState(() => mp.sharedReportAutoplay ? 0 : reel.length);
  const next = useCallback(() => setStep(value => value + 1), []);
  const [now, setNow] = useState(Date.now);
  const summary = step >= reel.length;
  const summaryVisible = summary && !showPollClosings;
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pollReplayButton = useRef<HTMLButtonElement>(null);
  const restorePollReplayFocus = useRef(false);
  const barrier = !!mp.report;
  const ready = mp.report?.ready.includes(mp.you) ?? false;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!summaryVisible) return;
    const previous = document.activeElement as HTMLElement | null;
    const siblings = Array.from(panel.current?.parentElement?.children ?? []).filter(el => el !== panel.current) as HTMLElement[];
    const inert = siblings.map(el => el.inert);
    siblings.forEach(el => { el.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (restorePollReplayFocus.current ? pollReplayButton.current : button.current)?.focus({ preventScroll: true });
    restorePollReplayFocus.current = false;
    return () => {
      siblings.forEach((el, index) => { el.inert = inert[index]; });
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [summaryVisible]);
  const current = reel[step];
  const continueLabel = step + 1 < reel.length ? `Next update (${reel.length - step - 1}) →` : 'View turn recap →';
  if (showPollClosings && pollClosingReplay) return <ElectionBulletinGraphic key={`${report.turn}:poll-closings`} bulletin={pollClosingReplay} year={game.scenario.env.year} network="ALL NETWORKS" autoAdvance continueLabel="Return to turn recap →" onContinue={() => { restorePollReplayFocus.current = true; setShowPollClosings(false); }}/>;
  if (current?.kind === 'race') return <CallGraphic key={`${report.turn}:${step}`} game={game} contestId={current.call.contestId} results={current.call.results} displayCall={{ candidateIndex: current.call.candidateIndex, network: current.call.networks.map(n => n.name).join(' + '), artworkNetwork: current.call.networks.length > 1 ? `${current.call.networks.length} NETWORKS` : current.call.networks[0].name }} autoAdvance continueLabel={continueLabel} onContinue={next}/>;
  if (current?.kind === 'president') return <PresidentialProjection key={`${report.turn}:${step}`} game={game} announcement={current.call.announcement} network={current.call.networks.map(n => n.name).join(' + ')} artworkNetwork={current.call.networks.length > 1 ? `${current.call.networks.length} NETWORKS` : current.call.networks[0].name} autoAdvance continueLabel={continueLabel} onContinue={next}/>;
  if (current?.kind === 'bulletin') return <ElectionBulletinGraphic key={`${report.turn}:${step}`} bulletin={current.bulletin} year={game.scenario.env.year} network="ALL NETWORKS" autoAdvance continueLabel="View turn recap →" onContinue={next}/>;
  const countdown = mp.deadline ? fmtCountdown(mp.deadline - now) : null;
  return <div className="modal turnmodal shared-turn-report mp-standard" ref={panel} role="dialog" aria-modal="true" aria-labelledby="shared-report-title" onKeyDown={event => {
    if (event.key === 'Tab') {
      const focusable = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      if (!focusable.length) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0].focus(); }
    }
  }}><div className="modalcard wide">
    <header className="mhead"><div><span className="kindtag">ALL NETWORKS · TURN RECAP</span><h2 id="shared-report-title">Turn {report.turn} recap</h2><p>{fmtClock(report.fromT, game.scenario.env.year)} → {fmtClock(report.toT, game.scenario.env.year)} · {report.batches} new vote batches</p></div></header>
    <div className="shared-report-status" role="status"><b>What happened this turn</b><p>{report.recap ? `${report.recap.votesAdded.toLocaleString('en-US')} votes were reported in ${report.batches} new ${report.batches === 1 ? 'batch' : 'batches'}.` : `${report.batches} new ${report.batches === 1 ? 'batch was' : 'batches were'} reported.`}</p>{report.recap && <><p>{report.recap.firstVotes.length ? `First returns arrived in ${recapRaceNames(report.recap.firstVotes)}.` : 'No races reported their first votes this turn.'}</p><p>{report.recap.completed.length ? `Counting finished in ${recapRaceNames(report.recap.completed)}.` : 'No counts finished this turn.'}</p></>}<p>The projections below were made during the completed turn. Each network keeps its own calls and score.</p></div>
    {report.bulletin && <section className="shared-report-status"><b>Election-night updates</b>{report.bulletin.closings.length > 0 && <p>Polls closed in {report.bulletin.closings.map(state => state.stateName).join(', ')}.</p>}{pollClosingReplay && <button type="button" className="btn" ref={pollReplayButton} onClick={() => setShowPollClosings(true)}>View poll-closing graphic</button>}{report.bulletin.tooClose.length > 0 && <ul>{report.bulletin.tooClose.map(race => <li key={race.id}><b>{race.title}</b> · Too close to call — {race.networks?.join(' + ') ?? 'Decision desk'}</li>)}</ul>}</section>}
    <section className="shared-report-calls"><h3>{report.networkCallCount} network call{report.networkCallCount === 1 ? '' : 's'} made this turn</h3>{!report.calls.length && !report.bulletin?.tooClose.length && <p>No new accepted calls this turn.</p>}<ul>{report.calls.map(call => <li key={call.key}><div><b>{game.byId.get(call.contestId)?.title}</b><span data-party={call.candidate.party} style={{ color: partyColor(call.candidate.party) }}>{call.candidate.name} · {call.candidate.party}</span></div><div><strong>{call.networks.map(network => network.name).join(' + ')}</strong><small>{call.incorrect ? 'Incorrect call · final count confirmed another winner' : game.byId.get(call.contestId)?.kind === 'HOU' ? 'House projection' : 'Projection'}</small></div></li>)}</ul></section>
    {barrier && <section className="shared-report-readiness" aria-label="Ready for next turn">{mp.players.map(player => <span key={player.id} className={mp.report!.ready.includes(player.id) ? 'is-ready' : ''}><b>{mp.report!.ready.includes(player.id) ? '✓ Ready' : player.connected ? 'Reviewing' : 'Reconnecting'}</b> {player.name}{player.id === mp.you ? ' (you)' : ''}</span>)}{mp.graceUntil && <p>Waiting briefly for disconnected players: {fmtCountdown(mp.graceUntil - now)}.</p>}</section>}
    <footer className="mfoot"><span className="muted small" role="status">{!mp.connected ? 'Reconnecting. Your report is saved.' : ready ? 'You’re ready. Waiting for the other networks…' : barrier ? 'Clock paused while everyone reviews this turn.' : `Next turn timer ${countdown ? `running: ${countdown}` : 'already open'}.`}</span>{reel.length > 0 && <button className="btn" onClick={() => setStep(0)}>Replay turn updates</button>}<button className="btn primary" ref={button} disabled={ready || !mp.connected} onClick={onReady}>{ready ? '✓ Ready — waiting' : barrier ? 'Ready for next turn →' : 'Return to next turn →'}</button></footer>
  </div></div>;
}
