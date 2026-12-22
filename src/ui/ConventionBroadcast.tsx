import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Candidate } from '../sim/types';
import type { ConventionResult } from '../sim/cycle-convention';
import { Portrait } from './Broadcast';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const color = (candidate?: Candidate) => candidate?.color || '#299fe0';

type Step =
  | { kind: 'intro' }
  | { kind: 'roll'; upTo: number }
  | { kind: 'ballot'; index: number }
  | { kind: 'nominee' }
  | { kind: 'vp' };

/**
 * The convention is an event the desk watches, not a call: nothing here scores or takes input beyond skipping ahead.
 * It replays the precomputed script from the simulation (roll call, ballots, nominee, running mate).
 */
export function ConventionBroadcast({ result, candidates, year, onDone, auto = true, progress }: { result: ConventionResult; candidates: Candidate[]; year: number; onDone: () => void; auto?: boolean; /** A watch party owns the pace: 0..1 through the convention, set from the room's clock. */ progress?: number }) {
  const party = result.party === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN';
  const steps = useMemo<Step[]>(() => {
    const list: Step[] = [{ kind: 'intro' }];
    const rollStep = Math.max(1, Math.ceil(result.rollCall.length / 12));
    for (let upTo = rollStep; upTo < result.rollCall.length; upTo += rollStep) list.push({ kind: 'roll', upTo });
    list.push({ kind: 'roll', upTo: result.rollCall.length });
    if (result.ballots.length > 1) result.ballots.forEach((_, index) => list.push({ kind: 'ballot', index }));
    list.push({ kind: 'nominee' }, { kind: 'vp' });
    return list;
  }, [result]);
  const [timedAt, setAt] = useState(0);
  const at = progress === undefined ? timedAt : Math.min(steps.length - 1, Math.max(0, Math.floor(progress * steps.length)));
  const step = steps[Math.min(at, steps.length - 1)];
  const last = at >= steps.length - 1;
  useEffect(() => {
    if (progress !== undefined || !auto || last) return;
    const delay = step.kind === 'roll' ? 900 : step.kind === 'intro' ? 2600 : 3400;
    const timer = setTimeout(() => setAt(value => value + 1), delay);
    return () => clearTimeout(timer);
  }, [at, auto, last, step.kind, progress]);

  const roll = result.rollCall;
  const tally = (upTo: number) => candidates.map((_, index) => sum(roll.slice(0, upTo).map(entry => entry.delegates[index] ?? 0)));
  const rollUpTo = step.kind === 'roll' ? step.upTo : step.kind === 'intro' ? 0 : roll.length;
  const counts = step.kind === 'ballot' ? result.ballots[step.index].votes : tally(rollUpTo);
  const needed = Math.floor(sum(result.ballots.at(-1)?.votes ?? tally(roll.length)) / 2) + 1;
  const nominee = candidates[result.nominee];
  const order = candidates.map((_, index) => index).filter(index => counts[index] > 0 || index === result.nominee).sort((a, b) => counts[b] - counts[a] || a - b);
  const latest = step.kind === 'roll' && step.upTo > 0 ? roll.slice(Math.max(0, step.upTo - 3), step.upTo) : [];
  const date = new Date(`${result.date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

  return <section className="bc-stage convention-broadcast" aria-label={`${party} National Convention`} aria-live="polite">
    <header className="bc-header"><div className="bc-mark">{String(year).slice(0, 2)}<span>{String(year).slice(2)}</span></div><i/><h1>{party} NATIONAL CONVENTION</h1><span className="convention-date">{date.toUpperCase()}</span></header>
    {step.kind === 'intro' && <div className="convention-card convention-intro" key="intro">
      <small>{result.outcome === 'clinched' ? 'THE NOMINATION IS DECIDED' : result.outcome === 'contested' ? 'A CONTESTED CONVENTION' : 'NO CANDIDATE HAS A MAJORITY'}</small>
      <h2>{result.outcome === 'clinched' ? 'The roll call makes it official.' : result.outcome === 'contested' ? 'Automatic delegates may decide it.' : 'Delegates are free after the first ballot.'}</h2>
      <p>{result.summary[0]}</p>
    </div>}
    {(step.kind === 'roll' || step.kind === 'ballot') && <div className="convention-card" key={step.kind === 'ballot' ? `ballot-${step.index}` : 'roll'}>
      <small>{step.kind === 'ballot' ? `BALLOT ${result.ballots[step.index].ballot}${result.ballots[step.index].majority ? ' · MAJORITY' : ''}` : `ROLL CALL OF THE STATES · ${rollUpTo} OF ${roll.length}`}</small>
      <div className="convention-field" style={{ '--field-count': order.length } as CSSProperties}>{order.map(index => {
        const candidate = candidates[index];
        return <article key={index} style={{ '--contender': color(candidate) } as CSSProperties} data-leading={index === order[0]}>
          <Portrait candidate={candidate} editable={false}/>
          <div><small>{candidate.name.slice(0, -candidate.last.length).trim()}</small><h3>{candidate.last}</h3></div>
          <b>{counts[index].toLocaleString()}</b>
          <span className="convention-track" aria-hidden="true"><i style={{ width: `${Math.min(100, counts[index] / Math.max(1, needed) * 100)}%` }}/></span>
        </article>;
      })}</div>
      {latest.length > 0 && <ul className="convention-callouts" aria-label="Latest delegations">{latest.map(entry => {
        const winner = entry.delegates.indexOf(Math.max(...entry.delegates));
        return <li key={entry.state}><b>{entry.state}</b> <span>{entry.spokesperson}</span> <em style={{ color: color(candidates[winner]) }}>{sum(entry.delegates).toLocaleString()} votes · {candidates[winner]?.last}</em></li>;
      })}</ul>}
      <footer><span>{needed.toLocaleString()} TO NOMINATE</span></footer>
    </div>}
    {step.kind === 'nominee' && nominee && <div className="convention-card convention-nominee" key="nominee" style={{ '--contender': color(nominee) } as CSSProperties}>
      <small>{party} NOMINEE</small>
      <Portrait candidate={nominee} editable={false}/>
      <h2>{nominee.name}</h2>
      <p>{result.summary[result.summary.length > 1 ? result.summary.length - 2 : 0]}</p>
    </div>}
    {step.kind === 'vp' && nominee && <div className="convention-card convention-vp" key="vp" style={{ '--contender': color(nominee) } as CSSProperties}>
      <small>RUNNING MATE</small>
      <h2>{result.vp.name}</h2>
      <p>of {result.vp.homeState}. A pick for {({ region: 'regional balance', ideology: 'ideological balance', experience: 'experience', demographic: 'broader appeal' } as const)[result.vp.balance]}.</p>
    </div>}
    {progress === undefined && <div className="convention-controls">
      <button type="button" className="btn ghost" onClick={() => setAt(steps.length - 1)} disabled={last}>Skip to nominee</button>
      <button type="button" className="btn primary" onClick={() => last ? onDone() : setAt(value => value + 1)}>{last ? 'Continue →' : 'Next'}</button>
    </div>}
  </section>;
}
