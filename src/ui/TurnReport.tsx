import { useEffect, useId, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { fmtClock, fmtCounted, partyColor } from './format';
import { useUi } from './store';
import { biggestDrops, TypeBadge } from './VoteFlow';
import { buildElectionBulletin, type ElectionBulletin } from './election-bulletins';

/** Full-screen report shown between turns: what happened, then "continue" to the next turn. */
export function TurnReportModal({ game, watermark, onContinue, onViewClosings }: { game: Game; watermark: number; onContinue: () => void; onViewClosings?: (bulletin: ElectionBulletin) => void }) {
  const { select, setView, mp } = useUi();
  const titleId = useId();
  const continueButton = useRef<HTMLButtonElement>(null);
  // Keep the recap on the finished turn even if an older multiplayer room keeps counting.
  const [recap] = useState(() => {
    const r = structuredClone(game.lastTurn!);
    return {
      r,
      closingBulletin: buildElectionBulletin(game, { t: r.fromT, tooClose: new Set() }),
      fresh: game.alerts.filter(a => a.id > watermark && a.t >= r.fromT && a.t <= r.toT).map(a => ({ ...a })),
      standings: game.standings().map(row => ({ ...row })),
      drops: biggestDrops(game, r.fromT, r.toT, 6),
      tallies: Object.fromEntries((['PRES', 'SEN', 'HOU', 'GOV'] as const).map(kind => [kind, structuredClone(game.tally(kind))])),
      counted: game.contests.reduce((sum, contest) => sum + contest.pctIn, 0) / Math.max(1, game.contests.length),
    };
  });
  const { r, fresh, standings, drops, tallies, counted } = recap;
  const year = game.scenario.env.year;
  const sc = game.scenario;
  const rivals = sc.rivals;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target as HTMLElement)?.closest('button, input, select, textarea, a')) return;
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        onContinue();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onContinue]);

  // Only events recorded in the completed turn belong in this recap.
  const mine = fresh.filter((a) => a.kind === 'call');
  const verdicts = fresh.filter((a) => a.kind === 'verdict');
  const flips = fresh.filter((a) => a.kind === 'flip');
  const chamber = fresh.filter((a) => a.kind === 'chamber');
  const closes = fresh.filter((a) => a.kind === 'close');

  const open = (id?: string) => {
    if (!id) return;
    const c = game.byId.get(id);
    select(id);
    if (c) setView(c.kind === 'HOU' ? 'house' : c.kind === 'SEN' ? 'senate' : c.kind === 'GOV' ? 'governors' : 'president');
    onContinue();
  };

  const rivalLines = r.rivalCalls.map((k) => {
    const c = game.byId.get(k.contestId)!;
    return { k, c, rv: rivals[k.rival] };
  });
  const humanLines = rivalLines.filter((x) => x.rv?.human);
  const aiLines = rivalLines.filter((x) => !x.rv?.human);
  const closeLines = (r.rivalTooClose ?? []).flatMap(entry => {
    const contest = game.byId.get(entry.contestId), rival = rivals[entry.rival];
    return contest && rival ? [{ contest, rival }] : [];
  });

  const kinds = (['PRES', 'SEN', 'HOU', 'GOV'] as const).filter((k) => (k === 'PRES' ? sc.modes.pres : k === 'SEN' ? sc.modes.sen : k === 'GOV' ? sc.modes.gov : sc.modes.hou));

  const Line = ({ id, children }: { id?: string; children: React.ReactNode }) =>
    id ? (
      <li className="clk">
        <button type="button" onClick={() => open(id)}>
          {children}
        </button>
      </li>
    ) : (
      <li>{children}</li>
    );

  return (
    <AccessibleDialog className={'modal turnmodal' + (mp ? ' mp-standard' : '')} ariaLabelledBy={titleId} onClose={onContinue} initialFocusRef={continueButton}>
      <div className="modalcard wide">
        <div className="mhead">
          <div>
            <span className="kindtag">Turn recap</span>
            <h2 id={titleId}>
              Turn {r.turn} complete{' '}
              <span className="muted small">
                {fmtClock(r.fromT, year)} → {fmtClock(r.toT, year)}
                {r.skipped > 0 ? ` · skipped ${Math.round(r.skipped)} quiet min` : ''}
              </span>
            </h2>
          </div>
        </div>

        {!!recap.closingBulletin?.closings.length && <section className="poll-closing-recap"><div><b>Polls closed this turn</b><p>{recap.closingBulletin.closings.map(state => state.stateName).join(', ')}.</p></div>{onViewClosings && <button className="btn" onClick={() => onViewClosings(recap.closingBulletin!)}>View poll-closing graphic</button>}</section>}
        <div className="trgrid">
          <section>
            <h4>Your desk</h4>
            <ul>
              {mine.length === 0 && <li className="muted">You made no calls this turn.</li>}
              {mine.map((a) => (
                <Line key={a.id} id={a.contestId}>
                  🎙 {a.text}
                </Line>
              ))}
              {verdicts.map((a) => (
                <Line key={a.id} id={a.contestId}>
                  ⚖ {a.text}
                </Line>
              ))}
            </ul>
          </section>

          <section>
            <h4>{humanLines.length ? 'Other networks (revealed)' : 'Rival networks'}</h4>
            <ul>
              {rivalLines.length === 0 && closeLines.length === 0 && <li className="muted">No other network made a call.</li>}
              {closeLines.map(({ contest, rival }) => <Line key={`close:${rival.name}:${contest.id}`} id={contest.id}><b>{rival.name}</b> designated {contest.title} <strong>too close to call</strong>.</Line>)}
              {humanLines.map(({ k, c, rv }, i) => (
                <Line key={'h' + i} id={c.id}>
                  👤 <b>{rv.name}</b> called {c.title} for <span data-party={c.cands[k.cand].party} style={{ color: partyColor(c.cands[k.cand].party) }}>{c.cands[k.cand].name}</span>
                </Line>
              ))}
              {aiLines.slice(0, 14).map(({ k, c, rv }, i) => (
                <Line key={'a' + i} id={c.id}>
                  📣 <b>{rv?.name}</b> called {c.title} for <span data-party={c.cands[k.cand].party} style={{ color: partyColor(c.cands[k.cand].party) }}>{c.cands[k.cand].name}</span>
                </Line>
              ))}
              {aiLines.length > 14 && <li className="muted">…and {aiLines.length - 14} more AI calls.</li>}
            </ul>
          </section>

          <section>
            <h4>What happened this turn</h4>
            <ul>
              <li>
                {r.batches} new batch{r.batches === 1 ? '' : 'es'} of votes
                {r.firstVotes.length ? `, first votes in ${r.firstVotes.length} race${r.firstVotes.length > 1 ? 's' : ''}` : ''}.
              </li>
              {closes.slice(0, 3).map((a) => (
                <li key={a.id}>🗳 {a.text}</li>
              ))}
              {flips.slice(0, 8).map((a) => (
                <Line key={a.id} id={a.contestId}>
                  ↔ {a.text}
                </Line>
              ))}
              {chamber.map((a) => (
                <li key={a.id}>🏛 {a.text}</li>
              ))}
            </ul>
          </section>

          <section>
            <h4>Calls at turn end</h4>
            {kinds.map((k) => {
              const t = tallies[k];
              return (
                <p key={k} className="tr-tally">
                  <b>{k === 'PRES' ? 'Presidency' : k === 'SEN' ? 'Senate' : k === 'GOV' ? 'Governors' : 'House'}</b>{' '}
                  <span data-party="D" style={{ color: partyColor('D') }}>
                    D {t.called[0]}
                  </span>{' '}
                  ·{' '}
                  <span data-party="R" style={{ color: partyColor('R') }}>
                    R {t.called[1]}
                  </span>
                  {t.called[2] > 0 && (
                    <>
                      {' '}
                      · <span data-party="I" style={{ color: partyColor('I') }}>O {t.called[2]}</span>
                    </>
                  )}{' '}
                  <span className="muted small">called · {k === 'GOV' ? `${t.total} races this election` : `${t.needed} for a majority`}</span>
                </p>
              );
            })}
            <table className="mini">
              <tbody>
                {standings.map((x, i) => (
                  <tr key={x.name} style={{ fontWeight: x.you ? 700 : 400 }}>
                    <td>{i + 1}.</td>
                    <td>
                      {x.name}
                      {x.you ? ' (you)' : ''}
                    </td>
                    <td className="r">{Math.round(x.points)} pts</td>
                    <td className="r muted">
                      {x.correct}✓ {x.miscalls}✗
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        {drops.length > 0 && (
          <section className="trdrops">
            <h4>Biggest new vote drops this turn</h4>
            <table className="tbl dense">
              <thead>
                <tr>
                  <th>Race</th>
                  <th>Where</th>
                  <th>Type</th>
                  <th className="r">Votes</th>
                  <th>Who it favored</th>
                </tr>
              </thead>
              <tbody>
                {drops.map(({ c, d, total }, i) => {
                  const order = d.votes.map((_, k) => k).sort((a, b) => d.votes[b] - d.votes[a]);
                  const lead = total > 0 ? (d.votes[order[0]] - d.votes[order[1]]) / total : 0;
                  return (
                    <tr key={i} onClick={() => open(c.id)}>
                      <td>
                        <button
                          type="button"
                          className="race-title-button"
                          onClick={(e) => {
                            e.stopPropagation();
                            open(c.id);
                          }}
                        >
                          {c.title.replace(' — ', ' · ')}
                        </button>
                      </td>
                      <td>{c.units[d.unit]?.name ?? '—'}</td>
                      <td>
                        <TypeBadge type={d.type} />
                      </td>
                      <td className="r">{total.toLocaleString('en-US')}</td>
                      <td className="r" data-party={c.cands[order[0]].party} style={{ color: partyColor(c.cands[order[0]].party) }}>
                        {c.cands[order[0]].last} +{(lead * 100).toFixed(0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        <div className="mfoot">
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {mp ? 'The next turn timer is already running. ' : ''}Press Enter to continue · {fmtCounted(counted)} of all expected votes counted
          </span>
          <button type="button" className="btn primary" ref={continueButton} onClick={onContinue}>
            Continue to turn {r.turn + 1} ▶
          </button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
