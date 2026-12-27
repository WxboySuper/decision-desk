import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { activeCall } from './common';
import { preloadGeo } from './GeoMap';
import { stateLabelAnchor } from './mapGeometry';
import { useGameVersion } from './store';

type Geo = Awaited<ReturnType<typeof preloadGeo>>;
type Group = 'D' | 'R' | 'O' | 'U';
interface Delegation { state: string; name: string; races: Contest[]; counts: Record<Group, number> }
const COLORS: Record<Group, string> = { D: '#269fed', R: '#eb3037', O: '#8b8581', U: '#67717f' };
const CALLOUTS: Record<string, [number, number]> = { VT: [1027, 60], NH: [1027, 115], MA: [1027, 170], RI: [1027, 225], CT: [1027, 280], NJ: [1027, 335], DE: [1027, 390], MD: [1027, 445] };
function winnerGroup(game: Game, race: Contest): Group {
  const call = activeCall(game, race);
  const party = call ? race.cands[call.cand]?.party : null;
  return party === 'D' || party === 'R' ? party : party ? 'O' : 'U';
}
function delegationFill(counts: Delegation['counts']): string {
  const highest = Math.max(counts.D, counts.R, counts.O);
  if (!highest) return COLORS.U;
  const leaders = (['D', 'R', 'O'] as const).filter(group => counts[group] === highest);
  return leaders.length === 1 ? COLORS[leaders[0]] : '#8c8299';
}
function description(state: Delegation) {
  return `${state.name}: ${state.counts.D} Democratic, ${state.counts.R} Republican, ${state.counts.O} other, ${state.counts.U} uncalled`;
}

/** National House delegations. State activation belongs to the shared HouseGraphic. */
export function HouseSeatsMap({ game, clean = false, onOpenState }: { game: Game; clean?: boolean; onOpenState?: (state: string) => void }) {
  const version = useGameVersion(game);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [selectedState, setSelectedState] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { let active = true; preloadGeo().then(value => { if (active) setGeo(value); }).catch(() => { if (active) setError('The House map could not be loaded.'); }); return () => { active = false; }; }, []);
  const delegations = useMemo(() => {
    const states = new Map<string, Delegation>();
    for (const race of game.contests) {
      if (race.kind !== 'HOU') continue;
      let entry = states.get(race.state);
      if (!entry) { entry = { state: race.state, name: race.stateName, races: [], counts: { D: 0, R: 0, O: 0, U: 0 } }; states.set(race.state, entry); }
      entry.races.push(race); entry.counts[winnerGroup(game, race)]++;
    }
    return states;
  }, [game, version]);
  const anchors = useMemo(() => new Map(Object.entries(geo?.states ?? {}).map(([state, shape]) => [state, stateLabelAnchor(shape.d)])), [geo]);
  const selected = selectedState ? delegations.get(selectedState) : undefined;
  const national = { D: 0, R: 0, O: 0, U: 0 };
  for (const { counts } of delegations.values()) for (const group of ['D', 'R', 'O', 'U'] as const) national[group] += counts[group];
  const selectState = (state: string) => {
    if (clean) return;
    setSelectedState(state);
    if (onOpenState) onOpenState(state);
  };
  return <div className="house-seats-map">
    <div className="house-seats-geography">
      <div className="house-seats-map-heading"><b>HOUSE SEATS BY STATE</b>{clean ? null : <span>Select a state to see its districts.</span>}</div>
      {!geo ? <p role="status">{error || 'Loading House map…'}</p> : <svg viewBox="-75 -8 1150 640" preserveAspectRatio="xMidYMid meet" role="group" aria-label="House seats by state. Select a state for its district view.">
        {Object.entries(geo.states).filter(([state]) => state !== 'DC').map(([state, shape]) => {
          const delegation = delegations.get(state), anchor = anchors.get(state)!;
          const label = CALLOUTS[state] ?? anchor;
          const fill = delegation ? delegationFill(delegation.counts) : '#333';
          return <g key={state} role="button" tabIndex={delegation && !clean ? 0 : -1} aria-disabled={!delegation || clean} aria-pressed={selectedState === state} aria-label={delegation ? description(delegation) : `${state}: no races in this scenario`} data-house-state={state}
            onClick={() => { if (delegation) selectState(state); }} onKeyDown={event => { if (delegation && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); selectState(state); } }} onFocus={() => setFocus(state)} onBlur={() => setFocus(null)} onMouseEnter={() => setFocus(state)} onMouseLeave={() => setFocus(null)}>
            <title>{delegation ? description(delegation) : state}</title><path d={shape.d} fill={fill} stroke="#fff" strokeWidth="2.8" strokeLinejoin="round"/>
            {CALLOUTS[state] && <><line x1={anchor[0]} y1={anchor[1]} x2={label[0] - 22} y2={label[1]} stroke="#d5e0e8" strokeWidth="1.2"/><rect x={label[0] - 22} y={label[1] - 14} width="44" height="28" fill={fill} stroke="#fff" strokeWidth="1.3"/></>}
            <text x={label[0]} y={label[1]} dominantBaseline="central" textAnchor="middle" pointerEvents="none" fill={delegation?.races.some(race => activeCall(game, race)) ? '#efdf17' : '#fff'}>{state}</text>
          </g>;
        })}
        <g className="house-map-highlights" fill="none" stroke="#efdf17" strokeWidth="4" strokeLinejoin="round" pointerEvents="none" aria-hidden="true">{Object.entries(geo.states).filter(([state]) => state === selectedState || state === focus).map(([state, shape]) => <g key={state}><path d={shape.d}/>{CALLOUTS[state] && <rect x={CALLOUTS[state][0] - 22} y={CALLOUTS[state][1] - 14} width="44" height="28" strokeWidth="3"/>}</g>)}</g>
      </svg>}
    </div>
    <aside className="house-seats-selection" aria-label="House state summary">
      {selected ? <><header><h3>{selected.name}</h3><span>{selected.races.length} HOUSE {selected.races.length === 1 ? 'SEAT' : 'SEATS'}</span></header>
        <div className="house-delegation-counts"><span className="house-count-dem"><b>{selected.counts.D}</b>DEM</span><span className="house-count-rep"><b>{selected.counts.R}</b>REP</span>{selected.counts.O > 0 && <span><b>{selected.counts.O}</b>OTHER</span>}<span><b>{selected.counts.U}</b>UNCALLED</span></div>
        {onOpenState && !clean && <button type="button" className="house-map-zoom" onClick={() => onOpenState(selected.state)}>View {selected.name} districts →</button>}
      </> : clean ? <><header><h3>House</h3><span>218 FOR CONTROL</span></header>
        <div className="house-delegation-counts"><span className="house-count-dem"><b>{national.D}</b>DEM</span><span className="house-count-rep"><b>{national.R}</b>REP</span>{national.O > 0 && <span><b>{national.O}</b>OTHER</span>}<span><b>{national.U}</b>UNCALLED</span></div>
      </> : <div className="house-map-prompt"><b>SELECT A STATE</b><p>Open a state to review its districts and returns.</p></div>}
    </aside>
  </div>;
}
