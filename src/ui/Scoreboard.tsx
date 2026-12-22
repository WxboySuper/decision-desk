import type { Game } from '../sim/engine';
import { fmtClock, fmtPct, partyColor } from './format';
import { useUi } from './store';

export function Scoreboard({ game }: { game: Game }) {
  const { select } = useUi();
  const s = game.score();
  const year = game.scenario.env.year;
  const calls = [...game.calls.values()].sort((a, b) => b.t - a.t);
  const rivals = game.scenario.rivals;
  const rivalCounts = rivals.map((_, i) => game.contests.filter((c) => c.rivalCalls[i]).length);
  const yourCalls = calls.filter((k) => k.verdict !== 'retracted').length;
  return (
    <div className="scoreboard">
      <div className="scorecards">
        <div className="card">
          <small>Score</small>
          <b className="big">{Math.round(s.points)}</b>
        </div>
        <div className="card">
          <small>Correct</small>
          <b className="big good">{s.correct}</b>
        </div>
        <div className="card">
          <small>Miscalls</small>
          <b className="big bad">{s.miscalls}</b>
        </div>
        <div className="card">
          <small>Scoops</small>
          <b className="big">{s.scoops}</b>
        </div>
        <div className="card">
          <small>Pending</small>
          <b className="big">{s.pending}</b>
        </div>
        <div className="card">
          <small>Retracted</small>
          <b className="big">{s.retracted}</b>
        </div>
      </div>

      <section className="card">
        <h4>Standings</h4>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>Network</th>
              <th className="r">Points</th>
              <th className="r">Correct</th>
              <th className="r">Miscalls</th>
              <th className="r">Scoops</th>
              <th className="r">Pending</th>
            </tr>
          </thead>
          <tbody>
            {game.standings().map((r) => (
              <tr key={r.name} style={{ cursor: 'default', background: r.you ? 'var(--selected-row, #fffbd4)' : undefined }}>
                <td>
                  <b>{r.name}</b> {r.you && <em className="muted small">you</em>} {r.human && !r.you && <em className="muted small">player</em>}
                </td>
                <td className="r">
                  <b>{Math.round(r.points)}</b>
                </td>
                <td className="r good">{r.correct}</td>
                <td className="r bad">{r.miscalls}</td>
                <td className="r">{r.scoops}</td>
                <td className="r muted">{r.pending}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h4>Calls by network</h4>
        <div className="netrow">
          <b>{game.scenario.network} (you)</b>
          <span className="cbar">
            <i style={{ width: `${(yourCalls / Math.max(1, game.contests.length)) * 100}%`, background: 'var(--accent)' }} />
          </span>
          <span>{yourCalls}</span>
        </div>
        {rivals.map((r, i) => (
          <div className="netrow" key={r.name}>
            <span>{r.name}</span>
            <span className="cbar">
              <i style={{ width: `${(rivalCounts[i] / Math.max(1, game.contests.length)) * 100}%`, background: '#64748b' }} />
            </span>
            <span>{rivalCounts[i]}</span>
          </div>
        ))}
      </section>

      <section className="card">
        <h4>Your call log</h4>
        {calls.length === 0 ? (
          <p className="muted">No calls yet. Open any race after its polls close and call it.</p>
        ) : (
          <table className="tbl dense">
            <thead>
              <tr>
                <th>Race</th>
                <th>Called for</th>
                <th>When</th>
                <th className="r">% in</th>
                <th>Verdict</th>
                <th className="r" title="The desk model's confidence when you called, and how decided the race already was before votes. Calls on uncertain races earn more.">Model / decided</th>
                <th className="r">Pts</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((k) => {
                const c = game.byId.get(k.contestId)!;
                return (
                  <tr key={k.contestId} onClick={() => select(k.contestId)}>
                    <td>
                      <button
                        type="button"
                        className="race-title-button"
                        onClick={(e) => {
                          e.stopPropagation();
                          select(k.contestId);
                        }}
                      >
                        {c.title}
                      </button>
                    </td>
                    <td data-party={c.cands[k.cand].party} style={{ color: partyColor(c.cands[k.cand].party) }}>{c.cands[k.cand].last}</td>
                    <td className="muted">{fmtClock(k.t, year)}</td>
                    <td className="r">{fmtPct(k.pctIn, 0)}</td>
                    <td>
                      <span className={'verdict ' + k.verdict}>{k.verdict}</span>
                    </td>
                    <td className="r muted">{k.confidenceModel === undefined ? '—' : `${Math.round(k.confidenceModel * 100)}% / ${Math.round((k.confidencePrior ?? 0) * 100)}%`}</td>
                    <td className="r">{k.verdict === 'pending' ? '…' : Math.round(k.points)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
