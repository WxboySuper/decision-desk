import { useEffect, useRef, useState } from 'react';
import type { CountyCardData } from './county-card';
import { fmtPct, fmtSwing, fmtVotes, partyColor } from './format';

/** The pinned county on the broadcast map: returns now, and on request the same county in past elections. */
export function CountyCard({ data, onClose }: { data: CountyCardData; onClose: () => void }) {
  const [compare, setCompare] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | SVGElement | null;
    ref.current?.focus();
    return () => { before?.focus?.(); };
  }, [data.title]);
  return <div className="county-card" role="dialog" aria-label={`${data.title} results`} tabIndex={-1} ref={ref}>
    <header><b>{data.title}</b><span>{data.complete ? 'All votes in' : data.total ? `~${fmtPct(data.pctIn, 0)} in` : 'No votes yet'}</span></header>
    <table>
      <thead><tr><th scope="col">Candidate</th><th scope="col">Votes</th><th scope="col">Share</th>{compare && <th scope="col">2024</th>}</tr></thead>
      <tbody>{data.rows.map(row => <tr key={row.name}>
        <th scope="row"><i style={{ background: partyColor(row.party as 'D') }}/>{row.name}</th>
        <td>{fmtVotes(row.votes)}</td><td>{data.total ? fmtPct(row.share) : '–'}</td>
        {compare && <td>{row.priorShare == null ? '–' : fmtPct(row.priorShare)}</td>}
      </tr>)}</tbody>
    </table>
    <dl>
      {data.margin && <><dt>Margin</dt><dd>{data.margin}</dd></>}
      {data.remaining > 0 && <><dt>Still to count</dt><dd>about {fmtVotes(data.remaining)}</dd></>}
      {compare && <>
        {data.swing != null && <><dt>Swing vs 2024{data.complete ? '' : ' so far'}</dt><dd>{fmtSwing(data.swing)}</dd></>}
        {data.past.map(p => <div key={p.year} className="county-card-past"><dt>{p.year} margin</dt><dd>{p.margin}</dd></div>)}
      </>}
    </dl>
    <footer>
      {data.past.length > 0 && <button type="button" aria-pressed={compare} onClick={() => setCompare(v => !v)}>Compare with 2024</button>}
      <button type="button" aria-label="Close county results" onClick={onClose}>Close</button>
    </footer>
  </div>;
}
