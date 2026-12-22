import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { activeCall, activeTooClose, tileStyle } from './common';
import { fmtPct, fmtVotes } from './format';
import { useGameVersion, useUi } from './store';

type Filter = 'all' | 'closed' | 'uncalled' | 'competitive' | 'counting' | 'ready';

export function HouseGrid({ game, redesigned = false, clean = false, onZoomDistrict }: {
  game: Game;
  /** Only regular results opt into the new artwork; projection tiles stay unchanged. */
  redesigned?: boolean;
  clean?: boolean;
  onZoomDistrict?: (contest: Contest) => void;
}) {
  const { selected, select } = useUi();
  useGameVersion(game);
  const [filter, setFilter] = useState<Filter>('all');
  const [jumpState, setJumpState] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  const groupElements = useRef(new Map<string, HTMLDivElement>());
  const labelId = useId().replace(/:/g, '');
  useEffect(() => { if (redesigned) void import('./house-tiles.css'); }, [redesigned]);
  const houses = game.contests.filter((c) => c.kind === 'HOU');
  const pass = (c: Contest) => {
    switch (filter) {
      case 'closed':
        return game.t >= c.closeT;
      case 'uncalled':
        return !activeCall(game, c);
      case 'competitive':
        return c.rating === 'Toss-up' || c.rating === 'Lean';
      case 'counting':
        return c.total > 0 && c.pctIn < 0.995 && !activeCall(game, c);
      case 'ready':
        return !!c.model && c.total > 0 && c.model.p >= 0.97 && !activeCall(game, c);
      default:
        return true;
    }
  };
  const groups = new Map<string, Contest[]>();
  for (const c of houses) {
    const arr = groups.get(c.state) ?? [];
    arr.push(c);
    groups.set(c.state, arr);
  }
  const states = [...groups.keys()].sort((a, b) => redesigned ? groups.get(a)![0].stateName.localeCompare(groups.get(b)![0].stateName) : a.localeCompare(b));
  const visibleStates = states.filter(state => groups.get(state)!.some(pass));
  const shown = houses.filter(pass).length;
  const filters: [Filter, string][] = [
    ['all', 'All'],
    ['closed', 'Polls closed'],
    ['uncalled', 'Uncalled'],
    ['competitive', 'Competitive'],
    ['counting', 'Counting'],
    ['ready', 'Looks callable'],
  ];
  const changeFilter = (next: Filter) => {
    setFilter(next); setJumpState('');
    if (redesigned) scroll.current?.scrollTo({ top: 0 });
  };
  const jumpToState = (state: string) => {
    setJumpState(state);
    const group = groupElements.current.get(state), area = scroll.current;
    if (!group || !area) return;
    area.scrollTo({ top: group.getBoundingClientRect().top - area.getBoundingClientRect().top + area.scrollTop });
    group.querySelector<HTMLButtonElement>('.htile')?.focus({ preventScroll: true });
  };
  const zoomDistrict = (contest: Contest) => { select(contest.id); onZoomDistrict?.(contest); };
  const zoomKeyDown = (event: KeyboardEvent<HTMLButtonElement>, contest: Contest) => {
    if (redesigned && onZoomDistrict && event.key === 'Enter' && event.altKey) { event.preventDefault(); zoomDistrict(contest); }
  };
  const styleFor = (contest: Contest): CSSProperties => {
    const style = tileStyle(game, contest);
    if (!redesigned) return style;
    const call = activeCall(game, contest);
    const party = call ? contest.cands[call.cand]?.party : undefined;
    return { ...style, ...(party === 'D' ? { background: '#0878c8' } : party === 'R' ? { background: '#df252a' } : {}), borderColor: '#fff', '--map-tile-text': call ? '#fff' : '#192936' } as CSSProperties;
  };
  const tileDescription = (contest: Contest) => {
    const call = activeCall(game, contest);
    const status = call ? `${contest.cands[call.cand]?.name} projected winner` : activeTooClose(game, contest) ? 'Too close to call' : game.t < contest.closeT ? 'Polls open' : 'Uncalled';
    return `${contest.title} · ${status} · ${fmtVotes(contest.total)} votes · ${fmtPct(contest.pctIn, 0)} counted`;
  };
  const stateGroups = <div className="hgroups">
    {visibleStates.map(st => {
      const cs = groups.get(st)!;
      const vis = cs.filter(pass);
      return <div className={`hgroup${redesigned && cs.some(contest => contest.id === selected) ? ' house-tile-selected-state' : ''}`} key={st} data-house-grid-state={st} ref={node => { if (node) groupElements.current.set(st, node); else groupElements.current.delete(st); }} role={redesigned ? 'group' : undefined} aria-labelledby={redesigned ? `${labelId}-${st}` : undefined}>
        <div className="hlabel" id={`${labelId}-${st}`}>{redesigned ? <><strong>{cs[0].stateName}</strong><span>{vis.length === cs.length ? `${cs.length} ${cs.length === 1 ? 'SEAT' : 'SEATS'}` : `${vis.length} OF ${cs.length}`}</span></> : st}</div>
        <div className="htiles">{vis.map(contest => {
          const call = activeCall(game, contest);
          const tooClose = !call && activeTooClose(game, contest);
          return <button key={contest.id} type="button" className={`htile${selected === contest.id ? ' sel' : ''}${redesigned && tooClose ? ' house-tile-too-close' : ''}`} style={styleFor(contest)}
            onClick={() => select(contest.id)} onDoubleClick={redesigned && onZoomDistrict ? () => zoomDistrict(contest) : undefined} onKeyDown={event => zoomKeyDown(event, contest)}
            aria-label={redesigned ? tileDescription(contest) : undefined} aria-pressed={selected === contest.id} title={redesigned ? `${tileDescription(contest)}${onZoomDistrict ? ' · Double-click for county map' : ''}` : `${contest.title} · ${contest.rating}`}>
            {contest.label.split('-')[1] ?? contest.label}{call ? '✓' : ''}
          </button>;
        })}</div>
      </div>;
    })}
    {redesigned && shown === 0 && <p className="house-tile-empty" role="status">No districts match this filter.</p>}
  </div>;
  return (
    <div className={`housegrid${redesigned ? ' house-grid-redesigned' : ''}${redesigned && clean ? ' house-grid-clean' : ''}`}>
      {(!redesigned || !clean) && <div className="chips" aria-label="Filter House districts">
        {filters.map(([f, l]) => (
          <button key={f} type="button" className={'chip' + (filter === f ? ' on' : '')} aria-pressed={filter === f} onClick={() => changeFilter(f)}>
            {l}
          </button>
        ))}
        <span className="muted small" role="status" aria-live="polite">
          {shown} of {houses.length} districts
        </span>
      </div>}
      {redesigned && !clean && <div className="house-tile-browse"><label>Jump to state<select value={jumpState} onChange={event => jumpToState(event.target.value)}><option value="">Choose a state</option>{visibleStates.map(state => <option key={state} value={state}>{groups.get(state)![0].stateName}</option>)}</select></label><span>{onZoomDistrict ? 'Select for returns · Double-click for counties' : 'Select a district to see returns'}</span></div>}
      {redesigned ? <><div className="house-tile-scroll" ref={scroll}>{stateGroups}</div><footer className="house-tile-legend" aria-label="Tile color legend"><span><i className="house-tile-dem"/>Democrat</span><span><i className="house-tile-rep"/>Republican</span><span><i className="house-tile-close"/>Too close</span><span>✓ Projected</span>{clean && <small>{shown} districts{filter !== 'all' ? ` · ${filters.find(([value]) => value === filter)?.[1]}` : ''}</small>}</footer></> : stateGroups}
    </div>
  );
}
