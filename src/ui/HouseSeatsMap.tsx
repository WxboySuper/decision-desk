import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { activeCall } from './common';
import { preloadGeo } from './GeoMap';
import { stateLabelAnchor } from './mapGeometry';
import { useGameVersion, useUi } from './store';
import { HouseDistrictMap } from './HouseDistrictMap';
import { fmtPct, fmtVotes, partyColor } from './format';
import { requestHouseDistrictZoom, useMapZoomRequest, ZOOM_REQUEST_MAX_AGE_MS } from './live-zoom';
import { gameRaceDeskStatus } from './election-bulletins';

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

/** National state delegations drill into Census reference district boundaries. */
export function HouseSeatsMap({ game, clean = false }: { game: Game; clean?: boolean }) {
  const version = useGameVersion(game);
  const ui = useUi();
  const zoomRequest = useMapZoomRequest();
  const [geo, setGeo] = useState<Geo | null>(null);
  const [selectedState, setSelectedState] = useState<string | null>(null);
  const [zoomState, setZoomState] = useState<string | null>(null);
  const [selectedDistrictId, setSelectedDistrictId] = useState<string | null>(null);
  const geography = useRef<HTMLDivElement>(null);
  const previousZoom = useRef<string | null>(null);
  useEffect(() => {
    if (!zoomState && previousZoom.current) geography.current?.querySelector<SVGElement>(`[data-house-state="${previousZoom.current}"]`)?.focus({ preventScroll: true });
    previousZoom.current = zoomState;
  }, [zoomState]);
  const [focus, setFocus] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!zoomRequest?.districtId || Date.now() - zoomRequest.at > ZOOM_REQUEST_MAX_AGE_MS) return;
    const race = game.byId.get(zoomRequest.districtId);
    if (!race || race.kind !== 'HOU' || race.state !== zoomRequest.state) return;
    setSelectedState(race.state); setZoomState(race.state); setSelectedDistrictId(race.id);
  }, [game, zoomRequest]);
  useEffect(() => { let active = true; preloadGeo().then(value => { if (active) setGeo(value); }).catch(() => { if (active) setError('The House map could not be loaded.'); }); return () => { active = false; }; }, []);
  const delegations = useMemo(() => {
    const states = new Map<string, Delegation>();
    for (const race of game.contests) {
      if (race.kind !== 'HOU') continue;
      let entry = states.get(race.state);
      if (!entry) { entry = { state: race.state, name: race.stateName, races: [], counts: { D: 0, R: 0, O: 0, U: 0 } }; states.set(race.state, entry); }
      entry.races.push(race);
      entry.counts[winnerGroup(game, race)]++;
    }
    return states;
  }, [game, version]);
  const anchors = useMemo(() => new Map(Object.entries(geo?.states ?? {}).map(([state, shape]) => [state, stateLabelAnchor(shape.d)])), [geo]);
  const selected = selectedState ? delegations.get(selectedState) : undefined;
  const selectedRace = selectedDistrictId ? selected?.races.find(race => race.id === selectedDistrictId) : undefined;
  const selectState = (state: string) => { if (state !== selectedState) setSelectedDistrictId(null); setSelectedState(state); };
  const zoomTo = (state: string) => { selectState(state); setZoomState(state); setFocus(null); };
  const selectDistrict = (id: string) => {
    const race = game.byId.get(id);
    if (!race || race.kind !== 'HOU') return;
    setSelectedState(race.state); setZoomState(race.state); setSelectedDistrictId(id);
  };
  const zoomDistrict = (race: Contest) => { selectDistrict(race.id); requestHouseDistrictZoom(race.state, race.id); };
  const returnToStates = () => { setZoomState(null); setSelectedDistrictId(null); };
  const call = selectedRace ? activeCall(game, selectedRace) : undefined;
  const resultStatus = selectedRace ? call ? `${call.verdict === 'miscall' ? 'Incorrect call' : call.verdict === 'confirmed' ? 'Confirmed' : 'Projected'}: ${selectedRace.cands[call.cand].name}` : gameRaceDeskStatus(game, selectedRace, false).label : '';
  const keyDown = (event: KeyboardEvent<SVGGElement>, state: string) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); zoomTo(state); } };
  return <div className="house-seats-map">
    <div className="house-seats-geography" ref={geography}>
      <div className="house-seats-map-heading"><b>{zoomState && selected ? `${selected.name.toUpperCase()} · HOUSE DISTRICTS` : 'HOUSE SEATS BY STATE'}</b>{clean ? null : zoomState ? <button type="button" onClick={returnToStates}>← Whole US</button> : <span>Double-click a state to zoom into its districts.</span>}</div>
      {zoomState && selected ? <HouseDistrictMap game={game} state={zoomState} stateName={selected.name} races={selected.races} selectedDistrictId={selectedDistrictId} onSelect={selectDistrict} onBack={returnToStates} externalZoom={zoomRequest}/> : !geo ? <p role="status">{error || 'Loading House map…'}</p> : <svg viewBox="-75 -8 1150 640" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Called House seats by state. Double-click a state, or press Enter, to zoom into its congressional districts.">
        {Object.entries(geo.states).filter(([state]) => state !== 'DC').map(([state, shape]) => {
          const delegation = delegations.get(state), anchor = anchors.get(state)!;
          const label = CALLOUTS[state] ?? anchor;
          const fill = delegation ? delegationFill(delegation.counts) : '#333';
          return <g key={state} role="button" tabIndex={delegation ? 0 : -1} aria-disabled={!delegation} aria-pressed={selectedState === state} aria-label={delegation ? description(delegation) : `${state}: no races in this scenario`} data-house-state={state}
            onClick={() => { if (delegation) selectState(state); }} onDoubleClick={event => { event.preventDefault(); if (delegation) zoomTo(state); }} onKeyDown={event => { if (delegation) keyDown(event, state); }} onFocus={() => setFocus(state)} onBlur={() => setFocus(null)} onMouseEnter={() => setFocus(state)} onMouseLeave={() => setFocus(null)}>
            <title>{delegation ? description(delegation) : state}</title><path d={shape.d} fill={fill} stroke="#fff" strokeWidth="2.8" strokeLinejoin="round"/>
            {CALLOUTS[state] && <><line x1={anchor[0]} y1={anchor[1]} x2={label[0] - 22} y2={label[1]} stroke="#d5e0e8" strokeWidth="1.2"/><rect x={label[0] - 22} y={label[1] - 14} width="44" height="28" fill={fill} stroke="#fff" strokeWidth="1.3"/></>}
            <text x={label[0]} y={label[1]} dominantBaseline="central" textAnchor="middle" pointerEvents="none" fill={delegation?.races.some(race => activeCall(game, race)) ? '#efdf17' : '#fff'}>{state}</text>
          </g>;
        })}
        <g className="house-map-highlights" fill="none" stroke="#efdf17" strokeWidth="4" strokeLinejoin="round" pointerEvents="none" aria-hidden="true">{Object.entries(geo.states).filter(([state]) => state === selectedState || state === focus).map(([state, shape]) => <g key={state}><path d={shape.d}/>{CALLOUTS[state] && <rect x={CALLOUTS[state][0] - 22} y={CALLOUTS[state][1] - 14} width="44" height="28" strokeWidth="3"/>}</g>)}</g>
      </svg>}
    </div>
    <aside className={`house-seats-selection${selectedRace ? ' house-district-summary' : ''}`} aria-label={selectedRace ? `${selectedRace.label} live returns` : 'House districts in the selected state'} data-house-selected-race={selectedRace?.id}>
      {selected && <div className="house-map-districts" aria-label="District list">{selected.races.map(race => { const group = winnerGroup(game, race); const call = activeCall(game, race); return <button key={race.id} onClick={() => selectDistrict(race.id)} onDoubleClick={() => zoomDistrict(race)} onKeyDown={event => { if (event.altKey && event.key === 'Enter') { event.preventDefault(); zoomDistrict(race); } }} aria-current={race.id === selectedDistrictId ? 'true' : undefined} style={{ '--district-color': COLORS[group] } as React.CSSProperties} title={`${race.title} · Double-click or Alt+Enter to zoom into its counties`}><b>{race.label}</b><span>{call ? `✓ ${race.cands[call.cand].last}` : 'Uncalled'}</span></button>; })}</div>}
      {selectedRace ? <><div className="house-district-summary-heading"><button type="button" onClick={() => setSelectedDistrictId(null)}>← Districts</button><h3>{selectedRace.label}</h3></div>
        <p className={`house-district-call-status${call ? call.verdict === 'miscall' ? ' correction' : ' projected' : ''}`} role="status">{resultStatus}</p>
        <div className="house-district-returns">{selectedRace.cands.map((candidate, index) => ({ candidate, index })).sort((a, b) => selectedRace.votes[b.index] - selectedRace.votes[a.index] || (selectedRace.preExpect[b.index] ?? 0) - (selectedRace.preExpect[a.index] ?? 0)).map(({ candidate, index }) => <div className="house-district-candidate" key={`${candidate.party}:${candidate.name}`} style={{ '--candidate-color': partyColor(candidate.party) } as React.CSSProperties}>
          <div><span>{candidate.party}</span><strong>{candidate.name}</strong>{call?.cand === index && call.verdict !== 'miscall' && <b aria-label="Projected winner">✓</b>}</div><p><span>{fmtVotes(selectedRace.votes[index] ?? 0)} votes</span><b>{selectedRace.total ? fmtPct((selectedRace.votes[index] ?? 0) / selectedRace.total, 1) : '—'}</b></p>
        </div>)}</div>
        <div className="house-district-reporting"><span>{fmtPct(selectedRace.pctIn, 1)} counted</span><b>{fmtVotes(selectedRace.total)} reported</b><div><i style={{ width: `${Math.max(0, Math.min(100, selectedRace.pctIn * 100))}%` }}/></div></div>
        <button type="button" className="house-district-analyze" disabled={!ui.inspectRace} onClick={() => ui.inspectRace?.(selectedRace.id)}>Analyze &amp; call →</button>
        <button type="button" className="house-district-analyze" onClick={() => zoomDistrict(selectedRace)}>Zoom to district counties →</button>
      </> : selected ? <><header><h3>{selected.name}</h3><span>{selected.races.length} HOUSE {selected.races.length === 1 ? 'SEAT' : 'SEATS'}</span></header>
        {!zoomState && <button type="button" className="house-map-zoom" onClick={() => zoomTo(selected.state)}>Zoom to districts →</button>}
        <div className="house-delegation-counts"><span className="house-count-dem"><b>{selected.counts.D}</b>DEM</span><span className="house-count-rep"><b>{selected.counts.R}</b>REP</span>{selected.counts.O > 0 && <span><b>{selected.counts.O}</b>OTHER</span>}<span><b>{selected.counts.U}</b>UNCALLED</span></div>
      </> : clean ? null : <div className="house-map-prompt"><b>SELECT A STATE</b><p>Double-click a state to zoom into its districts, then choose a district to review the returns.</p></div>}
      {selected && !clean && <p>Double-click a district to see its counties.</p>}
    </aside>
  </div>;
}
