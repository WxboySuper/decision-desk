import type { Game } from '../sim/engine';
import type { Contest, Drop } from '../sim/types';
import { fmtClock, fmtCompact, fmtPct, fmtSwing, fmtVotes, marginColor, marginParty, partyColor, ranked } from './format';

export const TYPE_LABEL = ['Early / mail', 'Election Day', 'Late / provisional'] as const;
export function voteTypeSummary(c: Contest) {
  return [0, 1, 2].map((k) => {
    const votes = c.cands.map((_, i) => c.units.reduce((n, u) => n + (u.repT[k]?.[i] ?? 0), 0));
    const expected = c.units.reduce((n, u) => n + u.expected, 0);
    const planned = c.units.reduce((n, u) => n + u.expected * u.expShare[k], 0);
    return { k, votes, total: sum(votes), expectedShare: expected > 0 ? planned / expected : null };
  });
}
const TYPE_SHORT = ['Early/mail', 'Election Day', 'Late'] as const;
const TYPE_CLASS = ['t-early', 't-eday', 't-late'] as const;

export const TypeBadge = ({ type }: { type: 0 | 1 | 2 }) => (
  <span className={'typebadge ' + TYPE_CLASS[type]} title={TYPE_LABEL[type]}>
    {TYPE_SHORT[type]}
  </span>
);

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Candidate with the most votes in a batch, plus how far ahead of the runner-up (as a share of the batch). */
function dropLeader(c: Contest, votes: number[]) {
  const total = sum(votes);
  const order = votes.map((_, i) => i).sort((a, b) => votes[b] - votes[a]);
  const lead = total > 0 ? (votes[order[0]] - votes[order[1]]) / total : 0;
  return { total, top: order[0], second: order[1], lead };
}

/** Swing of one batch vs how that same place voted last time (positive = toward the first candidate, normally D). */
function dropSwing(c: Contest, d: Drop): number | null {
  const total = sum(d.votes);
  const u = c.units[d.unit];
  if (!u || total <= 0) return null;
  return ((d.votes[0] - d.votes[1]) / total - (u.prior[0] - u.prior[1])) * 100;
}

/** Cumulative votes by how they were cast (early/mail, Election Day, late), with each candidate's share of each kind. */
export function VoteTypes({ c }: { c: Contest }) {
  if (c.total <= 0) return null;
  const order = ranked(c).slice(0, 2);
  const byType = voteTypeSummary(c);
  const expectedMargin = c.cands.length > 1 ? c.units.reduce((n, u) => n + u.expected * (u.prior[0] - u.prior[1]), 0) : 0;
  const reportedMargin = c.total > 0 ? (c.votes[0] - (c.votes[1] ?? 0)) / c.total : 0;
  const shift = (reportedMargin - expectedMargin / Math.max(1, c.units.reduce((n, u) => n + u.expected, 0))) * 100;
  return (
    <div className="flowbox">
      <h5>How the votes were cast</h5>
      <table className="tbl dense">
        <thead>
          <tr>
            <th>Type</th>
            <th className="r">Counted</th>
            <th className="r">Share</th>
            <th className="r">Expected</th>
            {order.map((i) => (
              <th key={i} className="r" data-party={c.cands[i].party} style={{ color: partyColor(c.cands[i].party) }}>
                {c.cands[i].last}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {byType.map(({ k, votes, total, expectedShare }) => (
            <tr key={k} style={{ cursor: 'default' }}>
              <td>
                <TypeBadge type={k as 0 | 1 | 2} />
              </td>
              <td className="r">{total > 0 ? fmtCompact(total) : <span className="muted">Not reported</span>}</td>
              <td className="r muted">{total > 0 ? fmtPct(total / c.total, 0) : 'Not reported'}</td>
              <td className="r muted">{expectedShare == null ? 'Unavailable' : fmtPct(expectedShare, 0)}</td>
              {order.map((i) => (
                <td key={i} className="r">
                  {total > 0 ? fmtPct(votes[i] / total) : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">{Math.abs(shift) < 0.1 ? 'The reported margin is close to the desk baseline.' : `The reported margin is ${Math.abs(shift).toFixed(1)} points ${shift > 0 ? 'above' : 'below'} the desk baseline, a current-count shift that may reflect a vote-type mirage.`} Unreported vote types are not zero. This describes reported batches only, not the final result.</p>
    </div>
  );
}

/** The most recent batches reported in this race, newest first, with how each one performed. */
export function LatestDrops({ game, c, limit = 12 }: { game: Game; c: Contest; limit?: number }) {
  const drops = (c.drops ?? []).slice(-limit).reverse();
  const year = game.scenario.env.year;
  const freshFrom = game.scenario.playMode === 'turn' ? (game.lastTurn?.fromT ?? game.t) : game.t - 10;
  if (!drops.length) return c.total > 0 ? null : <p className="muted small">New vote batches will be listed here as they are reported.</p>;
  return (
    <div className="flowbox">
      <h5>Latest vote drops</h5>
      <div className="tablewrap small">
        <table className="tbl dense drops">
          <thead>
            <tr>
              <th>Time</th>
              <th>Where</th>
              <th>Type</th>
              <th className="r">Votes</th>
              <th>Split</th>
              <th className="r" title="How the batch's margin compares with how that same place voted last time">vs 2024</th>
            </tr>
          </thead>
          <tbody>
            {drops.map((d, i) => {
              const L = dropLeader(c, d.votes);
              const sw = dropSwing(c, d);
              const u = c.units[d.unit];
              return (
                <tr key={i} className={d.t > freshFrom ? 'fresh' : ''} style={{ cursor: 'default' }}>
                  <td className="muted">{fmtClock(d.t, year).replace(/^\w+ /, '')}</td>
                  <td>{u?.name ?? '—'}</td>
                  <td>
                    <TypeBadge type={d.type} />
                  </td>
                  <td className="r">{fmtVotes(L.total)}</td>
                  <td>
                    {L.total > 0 ? (
                      <span data-party={c.cands[L.top].party} style={{ color: partyColor(c.cands[L.top].party) }}>
                        {c.cands[L.top].last} +{(L.lead * 100).toFixed(0)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="r" data-party={marginParty(sw)} style={{ color: marginColor(sw) }}>
                    {fmtSwing(sw)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">Each row is one batch. "vs 2024" is how its margin differs from how that same place voted last time (D = toward the Democrat, R = toward the Republican).</p>
    </div>
  );
}

/** Largest batches across every race that were reported inside (fromT, toT]. */
export function biggestDrops(game: Game, fromT: number, toT: number, n = 6) {
  const rows: { c: Contest; d: Drop; total: number }[] = [];
  for (const c of game.contests) for (const d of c.drops ?? []) if (d.t > fromT && d.t <= toT) rows.push({ c, d, total: sum(d.votes) });
  return rows.sort((a, b) => b.total - a.total).slice(0, n);
}
