import type { Contest } from '../sim/types';

/** Use the picture's reported drops, never the scheduled batches in its units. */
export function BatchFreshness({ contest, now }: { contest?: Contest; now: number }) {
  if (!contest?.total || now < contest.closeT) return null;
  const drops = contest.drops;
  if (!drops) return null;
  for (let i = drops.length - 1; i >= 0; i--) {
    const batch = drops[i];
    if (batch.t > now) continue;
    const size = batch.votes.reduce((sum, count) => sum + count, 0);
    if (!size) continue;
    const high = Math.max(...batch.votes);
    const leader = batch.votes.indexOf(high);
    const tied = batch.votes.lastIndexOf(high) !== leader;
    const age = Math.floor(now - batch.t);
    const when = age ? `Updated ${age} min ago` : 'Updated just now';
    const result = tied ? 'tied' : `favored ${contest.cands[leader].last}`;
    const key = [contest.id, batch.t, batch.unit, batch.type, size].join(':');
    return <span className="race-read-chip tone-pace mr-batch-freshness" key={key}>
      {when} · {size.toLocaleString('en-US')} {size === 1 ? 'vote' : 'votes'} · {result}
    </span>;
  }
  return null;
}
