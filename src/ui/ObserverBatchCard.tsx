import type { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { activeCall } from './common';

/** Several minor projections made together, shown on one card instead of one graphic each.
 *  Placeholder layout for the graphics pass; it lists every race so none goes unannounced. */
export function ObserverBatchCard({ game, contestIds, station, onDone, embedded = false }: { game: Game; contestIds: string[]; station: string; onDone?: () => void; embedded?: boolean }) {
  const rows = contestIds.flatMap(id => {
    const contest = game.byId.get(id);
    const call = contest && activeCall(game, contest);
    return contest && call ? [{ id, title: contest.title, winner: contest.cands[call.cand]?.name ?? '', party: contest.cands[call.cand]?.party ?? '' }] : [];
  });
  // No standing calls (withdrawn, or not in this picture yet): no card, rather than an empty one.
  if (!rows.length) return null;
  const isModal = !embedded && Boolean(onDone);
  return <AccessibleDialog className="observer-batch" modal={isModal} ariaLabel={`${station} projections`} onClose={isModal ? onDone : undefined}>
    <div className="observer-batch-card">
      <small>{station} · PROJECTIONS</small>
      <h2>{rows.length} {rows.length === 1 ? 'race' : 'races'} called</h2>
      <ul>{rows.map(row => <li key={row.id}><span className={`observer-batch-party party-${row.party}`}>{row.party}</span><b>{row.winner}</b><span>{row.title}</span></li>)}</ul>
      {isModal && onDone && <button type="button" className="btn primary" onClick={onDone} autoFocus>Continue →</button>}
    </div>
  </AccessibleDialog>;
}
