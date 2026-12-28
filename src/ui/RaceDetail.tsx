import { useEffect, useState } from 'react';
import type { Game } from '../sim/engine';
import type { Candidate, Contest } from '../sim/types';
import { TOO_CLOSE_CALL } from '../sim/types';
import { canModelProjectTooClose } from '../sim/desk-status';
import { activeCall, CandRows, pLabel, PctBar } from './common';
import { useUi } from './store';
import { RaceNotes } from './RaceNotes';
import { PrimaryRaceInfo } from './PrimaryRaceInfo';
import { primaryGuidance } from './primary-guidance';
import { gameRaceDeskStatus } from './election-bulletins';
import { pollRecency, summarizePolls, type PollSummary } from './poll-presentation';
import { confidenceExplanation } from './confidence-explanation';
import { LatestDrops, VoteTypes } from './VoteFlow';
import {
  fmtClock,
  fmtCloseHour,
  fmtCompact,
  fmtCounted,
  fmtPct,
  fmtMargin,
  fmtSwing,
  fmtVotes,
  kindLabel,
  marginColor,
  marginParty,
  unitSwing,
  leaderIdx,
  leadMargin,
  candColor,
  candParty,
  ratingLabel,
} from './format';

function marginText(shares: number[], cands: Candidate[]): string {
  const idx = shares.map((_, i) => i).sort((a, b) => shares[b] - shares[a]);
  const m = (shares[idx[0]] - shares[idx[1]]) * 100;
  return `${cands[idx[0]].last} (${cands[idx[0]].party}) +${m.toFixed(1)}`;
}

function MarginChart({ c }: { c: Contest }) {
  const h = c.hist;
  if (h.length < 2) return <p className="muted small">The margin chart appears once votes start coming in.</p>;
  const W = 340;
  const H = 110;
  const pad = 22;
  const t0 = c.closeT;
  const t1 = Math.max(h[h.length - 1].t, t0 + 30);
  const ms = h.map((p) => p.m); // vote margin, first candidate minus second
  const lim = Math.max(1000, ...ms.map(Math.abs)) * 1.1;
  const x = (t: number) => pad + ((t - t0) / (t1 - t0)) * (W - pad - 4);
  const y = (m: number) => H / 2 - (m / lim) * (H / 2 - 8);
  const pts = h.map((p) => `${x(p.t).toFixed(1)},${y(p.m).toFixed(1)}`).join(' ');
  const a = c.cands[0];
  const b = c.cands[1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Margin over time">
      <rect x={pad} y={0} width={W - pad - 4} height={H / 2} fill={candColor(c, 0)} opacity={0.07} />
      <rect x={pad} y={H / 2} width={W - pad - 4} height={H / 2} fill={candColor(c, 1)} opacity={0.07} />
      <line x1={pad} x2={W - 4} y1={H / 2} y2={H / 2} stroke="var(--line2)" />
      <text x={2} y={12} fontSize="9" fill={candColor(c, 0)}>
        +{fmtCompact(lim)}
      </text>
      <text x={2} y={H - 4} fontSize="9" fill={candColor(c, 1)}>
        −{fmtCompact(lim)}
      </text>
      <text x={W - 6} y={12} fontSize="9" textAnchor="end" fill="var(--muted)">
        {a.last} ↑
      </text>
      <text x={W - 6} y={H - 4} fontSize="9" textAnchor="end" fill="var(--muted)">
        {b.last} ↓
      </text>
      <polyline fill="none" stroke="var(--fg)" strokeWidth="1.6" points={pts} />
    </svg>
  );
}

function PollBlock({ game, c }: { game: Game; c: Contest }) {
  const closed = game.t >= c.closeT;
  const top = c.cands.map((_, i) => i).slice(0, 3);
  const summary = summarizePolls(c.polls, c.cands);
  return (
    <div className="pollblock">
      <h5>Pre-election polling{!c.primary && ` · ${ratingLabel(c)}`}</h5>
      {c.polls.length === 0 ? (
        <p className="muted small">No public polling in this race.{!c.primary && ' Ratings come from fundamentals only.'}</p>
      ) : (
        <>
          {summary && <PollSummaryLine summary={summary} />}
          {summary && <PollDotPlot summary={summary} />}
          <table className="mini">
            <tbody>
              {c.polls.slice(0, 8).map((p, i) => (
                <tr key={i}>
                  <td>{p.pollster}{p.sponsor && <small className="muted"> · {p.sponsor}-sponsored</small>}</td>
                  <td className="muted">
                    {p.daysOut}d · {p.n} {p.pop}
                  </td>
                  <td className="r">
                    {top.map((k) => (
                      <span key={k} style={{ color: candColor(c, k), marginLeft: 6 }}>
                        {(p.shares[k] * 100).toFixed(0)}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {c.exit ? (
        closed ? (
          <p className="exit">
            <b>Exit poll</b> (n={c.exit.n}): {marginText(c.exit.shares, c.cands)} — early exit data is noisy; never call a close race on it alone.
          </p>
        ) : (
          <p className="muted small">Exit poll results arrive at {fmtCloseHour(c.closeT)} ET.</p>
        )
      ) : null}
    </div>
  );
}

function signedMargin(value: number): string {
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)} pts`;
}

function PollSummaryLine({ summary }: { summary: PollSummary }) {
  return <p className="poll-summary" aria-label={`${summary.leader.last} leads the poll average by ${Math.abs(summary.margin).toFixed(1)} points, from ${summary.count} polls; ${pollRecency(summary.newestDaysOut)}`}>
    <b>{summary.leader.last}</b> leads the average by <b>{Math.abs(summary.margin).toFixed(1)} points</b> across {summary.count} public poll{summary.count === 1 ? '' : 's'}.
    <span>{pollRecency(summary.newestDaysOut).replace(/^l/, 'L')}.</span>
  </p>;
}

function PollDotPlot({ summary }: { summary: PollSummary }) {
  const width = 360;
  const left = 88;
  const right = 12;
  const rowHeight = 30;
  const height = 46 + summary.points.length * rowHeight + 8;
  const extent = Math.max(5, ...summary.points.map(point => Math.abs(point.low)), ...summary.points.map(point => Math.abs(point.high)), Math.abs(summary.low), Math.abs(summary.high));
  const bound = Math.ceil(extent / 5) * 5;
  const x = (value: number) => left + (value + bound) / (bound * 2) * (width - left - right);
  const zero = x(0);
  const averageY = 20;
  return <div className="poll-plot-wrap">
    <p className="poll-plot-title">Poll margin and 95% sampling range <span>{summary.leader.last} over {summary.runnerUp.last}</span></p>
    <svg className="poll-dot-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Poll margin dot plot. Zero is even. Positive values favor ${summary.leader.last}. The average is ${signedMargin(summary.margin)} with a 95 percent sampling range from ${signedMargin(summary.low)} to ${signedMargin(summary.high)}.`}>
      <line x1={zero} x2={zero} y1="9" y2={height - 14} className="poll-plot-zero" />
      <text x={zero} y={height - 2} textAnchor="middle" className="poll-plot-days">Even</text>
      <text x={width - right} y={height - 2} textAnchor="end" className="poll-plot-days">+{bound} pts</text>
      <text x={left} y={height - 2} className="poll-plot-days">−{bound} pts</text>
      {summary.points.map((point, index) => {
        const y = 46 + index * rowHeight;
        return <g key={`${point.poll.pollster}-${index}`}>
          <text x="0" y={y + 4} className="poll-plot-label">{point.poll.pollster}</text>
          <line x1={x(point.low)} x2={x(point.high)} y1={y} y2={y} className="poll-plot-range" />
          <circle cx={x(point.margin)} cy={y} r="4" className="poll-plot-dot" />
        </g>;
      })}
      <line x1={x(summary.low)} x2={x(summary.high)} y1={averageY} y2={averageY} className="poll-plot-average-range" />
      <path d={`M ${x(summary.margin)} ${averageY - 6} L ${x(summary.margin) + 6} ${averageY} L ${x(summary.margin)} ${averageY + 6} L ${x(summary.margin) - 6} ${averageY} Z`} className="poll-plot-average" />
      <text x="0" y={averageY + 4} className="poll-plot-label">Average</text>
    </svg>
    <p className="poll-plot-footnote">Positive values favor {summary.leader.last}. Ranges show sampling error only.</p>
  </div>;
}

import { RacePanel, CollapsibleSection, type RacePanelSection } from './kit/RacePanel';


/** Call, retract, hold and too close for one race. Shared by the analysis panel and the live board dock. */
export function CallPanel({ game, c }: { game: Game; c: Contest }) {
  const { mp, onCall } = useUi();
  const [armed, setArmed] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setArmed(null);
    setMsg('');
  }, [c.id]);
  useEffect(() => {
    if (armed == null) return;
    const h = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(h);
  }, [armed]);

  if (game.scenario.observer || mp?.spectating) return null;

  const call = activeCall(game, c);
  const closed = game.t >= c.closeT;
  const assist = game.scenario.assist;
  const order = c.cands.map((_, i) => i).sort((a, b) => (c.votes[b] || 0) - (c.votes[a] || 0) || (c.preExpect[b] ?? 0) - (c.preExpect[a] ?? 0));
  // A primary field can be bigger than three, and any of them can be the winner.
  const callable = c.primary ? order : order.slice(0, 3);
  const settled = call && call.verdict !== 'pending';
  const closeProjection = game.tooCloseCalls.get(c.id);
  const canProjectClose = !c.primary && closed && c.total > 0 && c.unitsDone < c.units.length && !call && !closeProjection;
  const modelSuggestsClose = assist !== 'veteran' && canModelProjectTooClose(c, game.t);
  const doCall = (i: number) => {
    if (mp) {
      mp.stage(c.id, i);
      return;
    }
    if (armed !== i) {
      setArmed(i);
      return;
    }
    const r = game.call(c.id, i);
    if (r.ok && i !== TOO_CLOSE_CALL) onCall?.(c.id);
    setMsg(r.ok ? '' : r.reason ?? 'Call rejected');
    setArmed(null);
  };

  return (
      <div className={'callbox' + (call ? ' done' : '')}>
        {call ? (
          <>
            <p>
              <b>Your call:</b>{' '}
              <span data-party={candParty(c, call.cand)} style={{ color: candColor(c, call.cand) }}>
                {c.cands[call.cand].name}{!c.primary && ` (${c.cands[call.cand].party})`}
              </span>{' '}
              <span className="muted small">
                at {fmtClock(call.t, game.scenario.env.year)}, {fmtCounted(call.pctIn)} in
              </span>
            </p>
            {settled ? (
              <>
              <p className={call.verdict === 'confirmed' ? 'good' : 'bad'}>
                {call.verdict === 'confirmed' ? '✓ Confirmed' : '✗ MISCALL'} · {call.points >= 0 ? '+' : ''}
                {Math.round(call.points)} pts
              </p>
              {call.confidenceModel !== undefined && <p className="muted small">Model {Math.round(call.confidenceModel * 100)}% at your call, race {Math.round((call.confidencePrior ?? 0) * 100)}% decided before votes: {game.callScoreBreakdown(call).uncertainty.toFixed(2)}× for uncertainty.</p>}
              </>
            ) : mp ? (
              <p className="muted small">Calls are final in multiplayer.</p>
            ) : (
              <button className="btn ghost" onClick={() => game.retract(c.id)}>
                Retract call (−{Math.round(30 + c.weight / 2)} pts)
              </button>
            )}
          </>
        ) : !closed ? (
          <p className="muted">Polls haven't closed. No calls before {fmtCloseHour(c.closeT)} ET.</p>
        ) : (
          <>
            {mp && mp.staged.has(c.id) && (
              <p className="staged">
                ⏳ Queued: <b data-party={mp.staged.get(c.id) === TOO_CLOSE_CALL ? undefined : candParty(c, mp.staged.get(c.id)!)} style={{ color: mp.staged.get(c.id) === TOO_CLOSE_CALL ? 'var(--fg)' : candColor(c, mp.staged.get(c.id)!) }}>{mp.staged.get(c.id) === TOO_CLOSE_CALL ? 'Too close to call' : c.cands[mp.staged.get(c.id)!].name}</b> — revealed when everyone locks in.{' '}
                {!mp.locked && (
                  <button className="btn ghost" onClick={() => mp.unstage(c.id)}>
                    Undo
                  </button>
                )}
              </p>
            )}
            <p className="calllabel">{mp ? 'Stage a call (hidden from other players until the turn ends)' : 'Call this race'}</p>
            {closeProjection && c.unitsDone < c.units.length && <p className="race-close-recorded"><b>Your projection: Too close to call</b><span>Recorded at {fmtClock(closeProjection.t, game.scenario.env.year)}. You can still project a winner below.</span></p>}
            {modelSuggestsClose && !closeProjection && <p className="race-close-guidance"><b>Model assessment: Too close to call</b><span>The reported margin is within 2 points and the model remains uncertain. You decide whether to announce it.</span></p>}
            <div className="callbtns">
              {callable.map((i) => (
                <button
                  key={i}
                  data-party={candParty(c, i)}
                  disabled={!!mp?.locked}
                  className={'callbtn' + (armed === i || mp?.staged.get(c.id) === i ? ' armed' : '')}
                  style={{ borderColor: candColor(c, i), background: armed === i || mp?.staged.get(c.id) === i ? candColor(c, i) : 'transparent' }}
                  onClick={() => doCall(i)}
                >
                  {armed === i && !mp ? `Confirm: ${c.cands[i].last}` : c.primary ? c.cands[i].last : `${c.cands[i].last} (${c.cands[i].party})`}
                </button>
              ))}
              {!c.primary && (!mp || mp.tooCloseProjections) && <button
                type="button"
                disabled={!canProjectClose || !!mp?.locked}
                className={'callbtn callbtn-close' + (armed === TOO_CLOSE_CALL || mp?.staged.get(c.id) === TOO_CLOSE_CALL ? ' armed' : '')}
                onClick={() => doCall(TOO_CLOSE_CALL)}
              >{closeProjection ? 'Too close to call recorded' : armed === TOO_CLOSE_CALL && !mp ? 'Confirm: Too close to call' : mp?.staged.get(c.id) === TOO_CLOSE_CALL ? 'Staged: Too close to call' : 'Project too close to call'}</button>}
              {armed !== null && !mp && <button type="button" className="btn ghost callhold" onClick={() => setArmed(null)}>Hold</button>}
            </div>
            {!c.primary && <p className="muted small">“Too close to call” records a status, not a winner. It awards no points or electoral votes and keeps the race open.{mp && !mp.tooCloseProjections ? ' Start a new room to use this option in multiplayer.' : ''}</p>}
            <p className="muted small">
              A wrong call costs about {Math.round(150 + 3 * c.weight)} pts. Correct-call points depend on timing; beating the networks earns more.{(game.scenario.generationVersion ?? 1) >= 4 && ' On new nights, calling a race that is still uncertain earns more than calling an obvious one.'}
            </p>
            {msg && <p className="bad small">{msg}</p>}
          </>
        )}
      </div>
  );
}


/** Everything the race panel sections read, computed once per race. */
export function buildRaceCtx(game: Game, c: Contest) {
  const call = activeCall(game, c);
  const closed = game.t >= c.closeT;
  const assist = game.scenario.assist;
  const order = c.cands.map((_, i) => i).sort((a, b) => (c.votes[b] || 0) - (c.votes[a] || 0) || (c.preExpect[b] ?? 0) - (c.preExpect[a] ?? 0));
  const units = [...c.units].sort((a, b) => b.expected - a.expected);
  // vote-weighted swing of everything reported so far vs the same places last time
  let swNum = 0;
  let swDen = 0;
  for (const u of c.units) {
    const sw = unitSwing(u);
    if (sw != null) {
      swNum += sw * u.total;
      swDen += u.total;
    }
  }
  const incumbentParty = c.cands.find(candidate => candidate.incumbent)?.party ?? c.incumbentParty;
  return {
    game,
    c,
    call,
    closed,
    assist,
    modelSuggestsClose: assist !== 'veteran' && canModelProjectTooClose(c, game.t),
    m: c.model,
    li: leaderIdx(c),
    order,
    units,
    stateSwing: swDen > 0 ? swNum / swDen : null,
    priorMargin: (c.priorState[0] - c.priorState[1]) * 100,
    incumbentParty,
    rivals: game.scenario.rivals,
  };
}

export type RaceCtx = ReturnType<typeof buildRaceCtx>;

function RaceSummaryStats({ ctx }: { ctx: RaceCtx }) {
  const { c, closed, li } = ctx;
  return (

      <div className="stats race-summary">
        <div>
          <small className="stat-label" tabIndex={0} title="Share of expected votes reported so far. This appears after polls close.">Vote counted</small>
          <b>{closed ? fmtPct(c.pctIn, 0) : '—'}</b>
          <PctBar pct={c.pctIn} />
        </div>
        <div>
          <small className="stat-label" tabIndex={0} title="Total votes counted so far across this race's reporting areas.">Votes reported</small>
          <b>{fmtCompact(c.total)}</b>
        </div>
        <div>
          <small className="stat-label" tabIndex={0} title="Current vote margin between the leader and the runner-up. It is not a projection.">Lead</small>
          <b>{c.total > 0 && li >= 0 ? leadMargin(c) === 0 ? 'Tied' : `${c.cands[li].last} +${(leadMargin(c) * 100).toFixed(1)}` : '—'}</b>
        </div>
      </div>
  );
}

function CountyReturns({ ctx }: { ctx: RaceCtx }) {
  const { c, units } = ctx;
  return (
    <>
      <div className="units">
          <div className="tablewrap small">
            <table className="tbl dense">
              <thead>
                <tr>
                  <th>{c.unitWord || 'Area'}</th>
                  <th>Leader</th>
                  {!c.primary && <th className="r" title="Previous election margin (2024)">2024</th>}
                  {!c.primary && <th className="r" title="Swing of the reported vote vs the previous election">Swing</th>}
                  <th className="r">Votes</th>
                  <th>In</th>
                  <th className="r">Out (est.)</th>
                </tr>
              </thead>
              <tbody>
                {units.slice(0, 80).map((u, i) => {
                  const complete = u.done >= u.batches.length;
                  const pct = complete ? 1 : Math.min(0.99, u.total / Math.max(1, u.expected));
                  let lead = -1;
                  let lv = 0;
                  u.rep.forEach((v, k) => {
                    if (v > lv) {
                      lv = v;
                      lead = k;
                    }
                  });
                  const margin = lead >= 0 && u.total > 0 ? (() => {
                    const s = [...u.rep].sort((a, b) => b - a);
                    return (s[0] - s[1]) / u.total;
                  })() : 0;
                  return (
                    <tr key={i}>
                      <td>{u.name}</td>
                      <td>
                        {lead >= 0 ? (
                          <span data-party={candParty(c, lead)} style={{ color: candColor(c, lead) }}>
                            {c.cands[lead].last} +{(margin * 100).toFixed(0)}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      {!c.primary && <td className="r" data-party={marginParty(u.history ? u.history[2] : (u.prior[0] - u.prior[1]) * 100)} style={{ color: marginColor(u.history ? u.history[2] : (u.prior[0] - u.prior[1]) * 100) }} title={u.history ? `2020 ${fmtMargin(u.history[1])} · 2016 ${fmtMargin(u.history[0])}` : 'Modeled baseline'}>
                        {fmtMargin(u.history ? u.history[2] : (u.prior[0] - u.prior[1]) * 100)}
                      </td>}
                      {!c.primary && <td className="r" data-party={marginParty(unitSwing(u))} style={{ color: marginColor(unitSwing(u)) }}>
                        {fmtSwing(unitSwing(u))}
                      </td>}
                      <td className="r">{u.total > 0 ? fmtVotes(u.total) : '—'}</td>
                      <td>
                        <PctBar pct={u.total > 0 ? pct : 0} />
                      </td>
                      <td className="r muted">{complete ? '0' : fmtCompact(Math.max(0, u.expected - u.total))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {units.length > 80 && <p className="muted small pad">Showing the 80 largest of {units.length}.</p>}
          </div>
      </div>
    </>
  );
}

function TrendsSection({ ctx }: { ctx: RaceCtx }) {
  const { c, assist, closed, m, li, order, modelSuggestsClose, priorMargin, stateSwing } = ctx;
  return (
    <>
      {assist !== 'veteran' && m && closed && (
        <div className="model">
          <h5>Decision desk model{c.total === 0 ? ' · pre-vote estimate' : ''}</h5>
          {c.total === 0 && (
            <p className="muted small" style={{ marginBottom: 6 }}>
              No votes counted yet. This reading comes only from polls and the exit poll, so wait for real results before relying on it. The networks won't call until votes are in either.
            </p>
          )}
          <div className="mrow">
            <span>Projects</span>
            <b data-party={candParty(c, m.winner)} style={{ color: candColor(c, m.winner) }}>
              {c.cands[m.winner].last} by {fmtCompact(Math.abs(m.projMargin))} votes ({fmtPct(Math.abs(m.projMargin) / Math.max(1, m.projTotal))})
            </b>
          </div>
          {assist === 'rookie' && (
            <div className="mrow">
              <span>Confidence</span>
              <div className="model-confidence-value">
                <b className={m.p >= 0.995 ? 'good' : m.p >= 0.95 ? 'warn' : ''}>{pLabel(m.p)}</b>
                {modelSuggestsClose && <strong className="model-close-flag" title="Model guidance: at least 20% counted, reported margin within 2 points, and confidence below 97.5%. No projection is recorded.">Too close to call</strong>}
              </div>
            </div>
          )}
          {assist === 'rookie' && (c.total > 0 || (!c.polls.length && !c.exit)) && <p className="muted small">{confidenceExplanation(c)}</p>}
          <div className="mrow">
            <span>Outstanding (est.)</span>
            <b>{fmtCompact(m.remaining)} votes</b>
          </div>
          {m.needs != null && li >= 0 && (
            <div className="mrow">
              <span>{c.cands[order[1]].last} needs</span>
              <b className={m.needs > 1 ? 'good' : ''}>
                {m.needs > 1 ? 'more than 100% — cannot catch up' : fmtPct(Math.max(0, m.needs), 1) + ' of the remaining vote'}
              </b>
            </div>
          )}
        </div>
      )}
      {!c.primary && <div className="prevbox">
        <span>Last election here: <b data-party={marginParty(priorMargin)} style={{ color: marginColor(priorMargin) }}>{fmtMargin(priorMargin)}</b></span>
        <span>Swing so far: <b data-party={marginParty(stateSwing)} style={{ color: marginColor(stateSwing) }}>{fmtSwing(stateSwing)}</b></span>
        <span className="muted small">Compared with the same counties, weighted by votes reported. Early and mail votes can skew this.</span>
      </div>}
      <div className="chartbox">
        <h5>Margin over time</h5>
        <MarginChart c={c} />
      </div>
    </>
  );
}

function PollsSection({ ctx }: { ctx: RaceCtx }) {
  const { game, c, incumbentParty } = ctx;
  return (
    <>
        <p className="muted small">{!c.primary && (incumbentParty ? `Seat held by ${incumbentParty} · ` : 'Open seat · ')}{c.polls.length} public poll{c.polls.length === 1 ? '' : 's'}</p>
        <PollBlock game={game} c={c} />
    </>
  );
}

function NetworksSection({ ctx }: { ctx: RaceCtx }) {
  const { game, c, rivals } = ctx;
  return (
    <>
        {rivals.map((rival, index) => {
          const record = game.rivalTooCloseCalls[index]?.get(c.id);
          return record && !c.rivalCalls[index] && c.unitsDone < c.units.length ? <p className="small" key={`close:${index}`}><b>{rival.name}</b>: too close to call · {fmtClock(record.t, game.scenario.env.year)}</p> : null;
        })}
        {!c.rivalCalls.some(Boolean) && <p className="muted small">No other network has projected a winner yet.</p>}
      {c.rivalCalls.some(Boolean) && (
        <div className="rivalbox">
          <h5>Other networks</h5>
          {c.rivalCalls.map((r, i) =>
            r ? (
              <p key={i} className="small">
                <b>{rivals[i].name}</b> called for <span data-party={candParty(c, r.cand)} style={{ color: candColor(c, r.cand) }}>{c.cands[r.cand].last}</span> at{' '}
                {fmtClock(r.t, game.scenario.env.year)}
              </p>
            ) : null,
          )}
        </div>
      )}
    </>
  );
}
/**
 * The race analysis panel, one section per block. Add a section here: it appears in order, and it is hidden
 * when `applies` is false. See docs/ui-standard.md for the rules.
 */
export const RACE_ANALYSIS_SECTIONS: RacePanelSection<RaceCtx>[] = [
  { id: 'notes', title: 'Labels & notes', collapsible: false, applies: () => true, render: ({ game, c }) => <RaceNotes game={game} c={c} /> },
  { id: 'candidates', title: 'Candidates', collapsible: false, applies: () => true, render: ({ c }) => <CandRows c={c} limit={c.primary ? c.cands.length : undefined} /> },
  { id: 'summary', title: 'Vote counted, votes reported and lead', collapsible: false, applies: () => true, render: ctx => <RaceSummaryStats ctx={ctx} /> },
  { id: 'calls', title: 'Call this race', collapsible: false, applies: () => true, render: ({ game, c }) => <CallPanel game={game} c={c} /> },
  {
    id: 'delegates',
    title: ({ c }) => (c.primary?.downBallot ? 'Primary rule & what’s out' : 'Delegates & what’s out'),
    hint: ({ c }) => (c.primary?.downBallot ? 'Winner takes the nomination' : `${c.primary?.delegates} delegates`),
    applies: ({ c }) => !!c.primary,
    render: ({ game, c }) => <PrimaryRaceInfo game={game} contest={c} />,
  },
  {
    id: 'returns',
    title: ({ c }) => (c.kind === 'HOU' || c.kind === 'PRES_CD' ? 'Reporting areas' : 'County returns'),
    hint: ({ c }) => `${c.unitsStarted} of ${c.units.length} reporting`,
    applies: () => true,
    render: ctx => <CountyReturns ctx={ctx} />,
  },
  {
    id: 'trends',
    title: ({ assist }) => (assist === 'veteran' ? 'Vote trends' : 'Trends & desk analysis'),
    hint: ({ c, assist }) => (c.primary ? 'Estimates and margin' : assist === 'veteran' ? 'Margin and swing' : 'Estimates, margin and swing'),
    applies: () => true,
    render: ctx => <TrendsSection ctx={ctx} />,
  },
  { id: 'flow', title: 'Vote types & latest drops', hint: () => 'How the count is arriving', applies: () => true, render: ({ game, c }) => <><VoteTypes c={c} /><LatestDrops game={game} c={c} /></> },
  { id: 'polls', title: 'Polls & background', hint: ({ c }) => (c.primary ? 'Primary' : ratingLabel(c)), applies: () => true, render: ctx => <PollsSection ctx={ctx} /> },
  {
    id: 'networks',
    title: 'Other networks',
    hint: ({ c, rivals }) => `${c.rivalCalls.filter(Boolean).length} of ${rivals.length} have called`,
    applies: ({ game }) => !game.scenario.observer,
    render: ctx => <NetworksSection ctx={ctx} />,
  },
];

export function RaceDetail({ game, id }: { game: Game; id: string | null }) {
  const c = id ? game.byId.get(id) : undefined;
  if (!c)
    return (
      <div className="detail race-detail empty">
        <h3>Select a race</h3>
        <p className="muted">Choose a state or district to see the results and make your call.</p>
      </div>
    );

  const ctx = buildRaceCtx(game, c);
  const { call, closed } = ctx;
  const deskStatus = gameRaceDeskStatus(game, c, !!call);
  const status = call?.verdict === 'miscall' ? 'Incorrect call' : call?.verdict === 'confirmed' ? 'Call confirmed' : call ? 'Your projection' : !closed ? 'Polls open' : c.total === 0 ? 'Awaiting first returns' : c.pctIn >= 1 ? 'All votes counted' : deskStatus.key === 'too-close' ? 'Too close to call' : 'Counting votes';

  const header = (
    <div className="dhead">
      <div>
        <span className="kindtag">{kindLabel(c.kind)}</span>
        <h3>{c.title}</h3>
        <p className={'race-status' + (call?.verdict === 'miscall' ? ' bad' : call?.verdict === 'confirmed' ? ' good' : '')}>{status}</p>
        {!call && deskStatus.key === 'too-close' && <p className="muted small">{deskStatus.detail}</p>}
        {c.primary && <p className="muted small">{primaryGuidance(game, c).detail}</p>}
        <p className="muted small">
          {closed ? 'Polls closed' : 'Polls close'} {fmtCloseHour(c.closeT)} ET
          {c.kind === 'PRES' || c.kind === 'PRES_CD' && !c.primary ? ` · ${c.ev} electoral vote${c.ev > 1 ? 's' : ''}` : ''}
        </p>
      </div>
      <button className={'star big' + (game.starred.has(c.id) ? ' on' : '')} onClick={() => game.toggleStar(c.id)} title="Watch this race" aria-label={game.starred.has(c.id) ? 'Stop watching this race' : 'Watch this race'} aria-pressed={game.starred.has(c.id)}>
        ★
      </button>
    </div>
  );

  return <RacePanel ctx={ctx} resetKey={c.id} sections={RACE_ANALYSIS_SECTIONS} header={header} />;
}
