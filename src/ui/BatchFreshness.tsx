import type { Contest } from '../sim/types';

/** Describes only batches already reported in this shared game state. */
export function BatchFreshness({ contest, now }: { contest?: Contest; now: number }) {
  const batch = contest?.drops?.at(-1);
  if (!batch) return null;
  const age = Math.max(0, Math.floor(now - batch.t));
  const votes = batch.votes.reduce((sum, count) => sum + count, 0);
  const favored = batch.votes.reduce((best, count, index) => count > (batch.votes[best] ?? -1) ? index : best, 0);
  const name = contest?.cands[favored]?.last ?? 'No candidate';
  return <div className="mr-batch-freshness" key={`${batch.t}:${batch.unit}`} aria-live="polite">
    <span>{age === 0 ? 'Updated just now' : `Updated ${age} min ago`}</span>
    <b>{votes.toLocaleString()} votes</b><span>favored {name}</span>
  </div>;
}
