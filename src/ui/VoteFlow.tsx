import type { Game } from '../sim/engine';
import type { Contest, Drop } from '../sim/types';
import { fmtClock, fmtCompact, fmtPct, fmtSwing, fmtVotes, marginColor, marginParty, candColor, candParty, ranked } from './format';

export const TYPE_LABEL = ['Early / mail', 'Election Day', 'Late / provisional'] as const;
/** Expected mix of a unit's vote. Older saves can hold a negative Election Day share. */
export function typeShares(u: Contest['units'][number]): number[] {
  const shares = u.expShare.map((share) => Math.max(0, share));
  const total = sum(shares);
  return total > 0 ? shares.map((share) => share / total) : shares;
}
export function voteTypeSummary(c: Contest) {
  return [0, 1, 2].map((k) => {
    const votes = c.cands.map((_, i) => c.units.reduce((n, u) => n + (u.repT[k]?.[i] ?? 0), 0));
    const expected = c.units.reduce((n, u) => n + u.expected, 0);
    const planned = c.units.reduce((n, u) => n + u.expected * typeShares(u)[k], 0);
    return { k, votes, total: sum(votes), expectedShare: expected > 0 ? planned / expected : null };
  });
}
/** How the counted margin compares with the desk's pre-election expectation, naming who is ahead of it. */
export function baselineNote(c: Contest): string | null {
  if (c.primary || c.cands.length < 2 || c.total <= 0) return null;
  const [a, b] = c.priorState.map((_, i) => i).sort((x, y) => c.priorState[y] - c.priorState[x]);
  const shift = ((c.votes[a] - c.votes[b]) / c.total - (c.priorState[a] - c.priorState[b])) * 100;
  if (Math.abs(shift) < 0.1) return 'The counted margin matches what the desk expected before the night.';
  const [who, other] = shift > 0 ? [a, b] : [b, a];
  return `In votes counted so far, ${c.cands[who].last} is doing ${Math.abs(shift).toFixed(1)} points better against ${c.cands[other].last} than the desk expected before the night. Which places and vote types have reported can change that.`;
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
  const note = baselineNote(c);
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
              <th key={i} className="r" data-party={candParty(c, i)} style={{ color: candColor(c, i) }}>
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
      <p className="muted small">{note && `${note} `}Early/mail and Election Day votes usually lean differently, so the counting order can make a lead look bigger or smaller than it will end up.</p>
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
              {!c.primary && <th className="r" title="How the batch's margin compares with how that same place voted last time">vs 2024</th>}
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
                      <span data-party={candParty(c, L.top)} style={{ color: candColor(c, L.top) }}>
                        {c.cands[L.top].last} +{(L.lead * 100).toFixed(0)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  {!c.primary && <td className="r" data-party={marginParty(sw)} style={{ color: marginColor(sw) }}>
                    {fmtSwing(sw)}
                  </td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">Each row is one batch.{!c.primary && ' "vs 2024" is how its margin differs from how that same place voted last time (D = toward the Democrat, R = toward the Republican).'}</p>
    </div>
  );
}

/** Largest batches across every race that were reported inside (fromT, toT]. */
export function biggestDrops(game: Game, fromT: number, toT: number, n = 6) {
  const rows: { c: Contest; d: Drop; total: number }[] = [];
  for (const c of game.contests) for (const d of c.drops ?? []) if (d.t > fromT && d.t <= toT) rows.push({ c, d, total: sum(d.votes) });
  return rows.sort((a, b) => b.total - a.total).slice(0, n);
}
