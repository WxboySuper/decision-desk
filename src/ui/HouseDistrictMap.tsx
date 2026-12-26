import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { activeCall } from './common';
import { fitBounds, loadCountyGeometry, type Bounds, type CountyGeometry } from './mapGeometry';
import { fmtPct, fmtVotes, partyColor } from './format';
import { useGameVersion } from './store';
import { districtCityPoints, houseCityPoints, placeHouseCityLabels } from './houseCityLabels';
import { ZOOM_REQUEST_MAX_AGE_MS, type MapZoomRequest } from './live-zoom';
import { houseCountyCoverage, loadHouseCountyPieces, type HouseCountyPiece, type HouseCountyResult } from './houseCountyResults';

export interface HouseDistrict { id: string; number: number; d: string; bbox: Bounds; anchor: [number, number] }
interface DistrictGeometry { congress: number; sourceYear: number; states: Record<string, HouseDistrict[]> }
let geometryPromise: Promise<DistrictGeometry> | undefined;
/** Set once fetched, so a map mounted later draws in its first frame. */
let readyGeometry: DistrictGeometry | undefined;
export function loadDistricts() {
  return geometryPromise ??= fetch(`${import.meta.env?.BASE_URL ?? '/'}broadcast/house-districts-119.json`)
    .then(response => { if (!response.ok) throw new Error('District map could not be loaded.'); return response.json() as Promise<DistrictGeometry>; })
    .then(geometry => (readyGeometry = geometry))
    .catch(error => { geometryPromise = undefined; throw error; });
}
function color(game: Game, contest: Contest | undefined) {
  if (!contest) return '#333';
  const call = activeCall(game, contest);
  if (!call) return '#67717f';
  const party = contest.cands[call.cand]?.party;
  return party === 'D' ? '#269fed' : party === 'R' ? '#eb3037' : '#8b8581';
}
function description(game: Game, contest: Contest) {
  const call = activeCall(game, contest);
  return `${contest.label}: ${call ? `${contest.cands[call.cand].name} projected` : 'Uncalled'} · ${fmtVotes(contest.total)} votes · ${fmtPct(contest.pctIn, 0)} counted`;
}

/** Context color describes the plurality of projected House seats, never invented county returns. */
function delegationColors(game: Game): Map<string, string> {
  const counts = new Map<string, [number, number, number]>();
  for (const race of game.contests) {
    if (race.kind !== 'HOU') continue;
    const call = activeCall(game, race);
    if (!call) continue;
    const party = race.cands[call.cand]?.party;
    const tally = counts.get(race.state) ?? [0, 0, 0];
    tally[party === 'D' ? 0 : party === 'R' ? 1 : 2]++;
    counts.set(race.state, tally);
  }
  return new Map([...counts].map(([state, tally]) => {
    const high = Math.max(...tally);
    const winners = tally.map((value, i) => value === high ? i : -1).filter(i => i >= 0);
    return [state, winners.length !== 1 ? '#606276' : ['#355c91', '#7b414d', '#80735c'][winners[0]]];
  }));
}

export function HouseRaceMap({ game, contest }: { game: Game; contest: Contest }) {
  return <HouseDistrictMap key={contest.id} game={game} state={contest.state} stateName={contest.stateName}
    races={[contest]} selectedDistrictId={contest.id} clean zoomSelected onSelect={() => {}} onBack={() => {}}/>;
}

export function HouseDistrictMap({ game, state, stateName, races, selectedDistrictId, onSelect, onBack, regional = false, clean = false, externalZoom, zoomSelected = false, showCountyPanel = false }: {
  game: Game; state: string; stateName: string; races: Contest[]; selectedDistrictId: string | null; onSelect: (id: string) => void; onBack: () => void;
  /** Regular results board: surrounding geography and city-first labeling. */
  regional?: boolean;
  /** Projection artwork keeps county detail but omits navigation and data panels. */
  clean?: boolean;
  externalZoom?: MapZoomRequest | null;
  /** Always open the selected race's district (observer): follows the selection instead of a one-shot request. */
  zoomSelected?: boolean;
  /** Keep the county returns panel in the shared House graphic on clean broadcast frames. */
  showCountyPanel?: boolean;
}) {
  const version = useGameVersion(game);
  const [districts, setDistricts] = useState<HouseDistrict[] | null>(() => readyGeometry ? readyGeometry.states[state] ?? [] : null);
  const [regionGeometry, setRegionGeometry] = useState<CountyGeometry | null>(null);
  const [error, setError] = useState('');
  const [zoomDistrictId, setZoomDistrictId] = useState<string | null>(null);
  const [pendingZoom, setPendingZoom] = useState<{ state: string; district: string } | null>(null);
  const handledZoom = useRef<number | null>(null);
  const loadedState = useRef<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 800, height: 420 });
  const wrap = useRef<HTMLDivElement>(null);
  const index = useMemo(() => new Map(races.map(race => [race.label, race])), [races]);
  const selectedRace = races.find(race => race.id === selectedDistrictId);
  const zoomDistrict = districts?.find(district => district.id === (clean && zoomSelected ? selectedRace?.label : zoomDistrictId));
  const zoomRace = zoomDistrict ? index.get(zoomDistrict.id) : undefined;
  const contextColors = useMemo(() => regional ? delegationColors(game) : new Map<string, string>(), [game, version, regional]);
  // Keep the component usable in the plain Node SSR regression suite as well as
  // the browser; Vite loads the dedicated styles only where the map is mounted.
  useEffect(() => { void import('./house-county-results.css'); }, []);
  useEffect(() => {
    if (!regional || regionGeometry) return;
    let active = true;
    loadCountyGeometry().then(geometry => { if (active) setRegionGeometry(geometry); }).catch(() => { /* Districts stay usable without the regional backdrop. */ });
    return () => { active = false; };
  }, [regional, regionGeometry]);
  useEffect(() => {
    let active = true;
    loadedState.current = readyGeometry ? state : null;
    setDistricts(readyGeometry ? readyGeometry.states[state] ?? [] : null); setError(''); setFocus(null); setZoomDistrictId(null);
    // Preserve a request already accepted for this state through StrictMode's
    // repeated setup; a genuine state change discards the previous request.
    setPendingZoom(current => current?.state === state ? current : null);
    loadDistricts().then(geometry => { if (active) { loadedState.current = state; setDistricts(geometry.states[state] ?? []); } }).catch(() => { if (active) setError('District map could not be loaded. You can still select a race from the district list.'); });
    return () => { active = false; };
  }, [state]);
  useEffect(() => {
    if (!externalZoom || handledZoom.current === externalZoom.n || externalZoom.state !== state) return;
    const age = Date.now() - externalZoom.at;
    if (age < 0 || age > ZOOM_REQUEST_MAX_AGE_MS || !externalZoom.districtId) return;
    const race = races.find(race => race.kind === 'HOU' && race.state === state && (race.id === externalZoom.districtId || race.label === externalZoom.districtId));
    if (!race || (selectedDistrictId && race.id !== selectedDistrictId)) return;
    handledZoom.current = externalZoom.n;
    // Freshness is checked when received, not after a slow geography download.
    setPendingZoom({ state, district: race.label });
  }, [externalZoom, state, races, selectedDistrictId]);
  useEffect(() => {
    if (!pendingZoom || pendingZoom.state !== state || loadedState.current !== state || !districts) return;
    if (districts.some(district => district.id === pendingZoom.district)) setZoomDistrictId(pendingZoom.district);
    setPendingZoom(null);
  }, [pendingZoom, districts, state]);
  useEffect(() => {
    setZoomDistrictId(current => current && index.get(current)?.id !== selectedDistrictId ? null : current);
    if (selectedDistrictId) setPendingZoom(current => current && index.get(current.district)?.id !== selectedDistrictId ? null : current);
  }, [selectedDistrictId]);
  const autoZoomed = useRef<string | null>(null);
  useEffect(() => {
    if (!zoomSelected || !districts || loadedState.current !== state || !selectedRace) return;
    const key = `${state}:${selectedRace.id}`;
    if (autoZoomed.current === key) return;
    autoZoomed.current = key;
    if (districts.some(district => district.id === selectedRace.label)) setZoomDistrictId(selectedRace.label);
  }, [zoomSelected, districts, state, selectedRace?.id]);
  useEffect(() => {
    if (!wrap.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width && entry.contentRect.height) setSize({ width: entry.contentRect.width, height: entry.contentRect.height }); });
    observer.observe(wrap.current); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (clean && zoomSelected || !districts || zoomDistrictId) return;
    const selected = selectedDistrictId ? races.find(race => race.id === selectedDistrictId) : undefined;
    const target = selected ? wrap.current?.querySelector<SVGElement>(`[data-house-district="${selected.label}"]`) : wrap.current;
    (target ?? wrap.current)?.focus({ preventScroll: true });
  }, [clean, zoomSelected, districts, selectedDistrictId, zoomDistrictId]);
  const zoomToDistrict = (district: HouseDistrict) => {
    const race = index.get(district.id);
    if (!race) return;
    onSelect(race.id); setZoomDistrictId(district.id); setFocus(null);
  };
  const districtKeyDown = (event: KeyboardEvent<SVGGElement>, district: HouseDistrict) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); zoomToDistrict(district); }
  };
  const bounds = useMemo<Bounds>(() => districts?.length ? [Math.min(...districts.map(d => d.bbox[0])), Math.min(...districts.map(d => d.bbox[1])), Math.max(...districts.map(d => d.bbox[2])), Math.max(...districts.map(d => d.bbox[3]))] : [0, 0, 100, 100], [districts]);
  // Reference-style regional boards put cities on the map; ordinary navigation
  // retains its full district-number rail, including small metro seats.
  const mapFraction = regional ? .96 : .82;
  const mapBox = fitBounds(bounds, size.width * mapFraction / size.height);
  const vb: Bounds = [mapBox[0], mapBox[1], mapBox[2] / mapFraction, mapBox[3]];
  const px = vb[2] / size.width;
  const font = Math.max(10, Math.min(16, size.height * .053)) * px;
  const nearbyStates = useMemo(() => regional && regionGeometry ? Object.entries(regionGeometry.states).filter(([code, shape]) => code !== state && shape.bbox[2] >= vb[0] && shape.bbox[0] <= vb[0] + vb[2] && shape.bbox[3] >= vb[1] && shape.bbox[1] <= vb[1] + vb[3]) : [], [regional, regionGeometry, state, vb[0], vb[1], vb[2], vb[3]]);
  const cityPoints = useMemo(() => {
    const local = houseCityPoints(state).slice(0, regional ? 6 : Math.max(3, Math.min(6, Math.floor(size.height / 90) + 2)));
    const context = regional ? nearbyStates.flatMap(([code]) => houseCityPoints(code).slice(0, 2)) : [];
    return [...local, ...context];
  }, [state, size.height, regional, nearbyStates]);
  const labels = useMemo(() => {
    const placed: { x: number; y: number; width: number }[] = [];
    const rail: HouseDistrict[] = [];
    // Keep larger districts' labels on the map. A collision moves only the next,
    // smaller label to the rail, rather than moving both neighbors unnecessarily.
    const area = (district: HouseDistrict) => (district.bbox[2] - district.bbox[0]) * (district.bbox[3] - district.bbox[1]);
    for (const district of [...(districts ?? [])].sort((a, b) => area(b) - area(a))) {
      const [x, y] = district.anchor;
      const width = font * String(district.number).length * .58 + px * 3;
      const tiny = district.bbox[2] - district.bbox[0] < width || district.bbox[3] - district.bbox[1] < font;
      const coversCity = cityPoints.some(city => Math.abs(city.dotX - x) < width / 2 + px * 5 && Math.abs(city.dotY - y) < font * .75 + px * 4);
      if (tiny || coversCity || placed.some(label => Math.abs(label.x - x) < (label.width + width) / 2 + px * 2 && Math.abs(label.y - y) < font * 1.15)) rail.push(district);
      else placed.push({ x, y, width });
    }
    rail.sort((a, b) => a.anchor[1] - b.anchor[1]);
    // Dense metro regions get a compact label grid, not progressively smaller type.
    const railFont = Math.min(font, px * 12);
    const rowGap = railFont * 1.8;
    const maxRows = Math.max(1, Math.floor(vb[3] * .84 / rowGap));
    const columns = Math.max(1, Math.ceil(rail.length / maxRows));
    const rows = Math.max(1, Math.ceil(rail.length / columns));
    const columnGap = railFont * 3;
    const firstY = vb[1] + vb[3] / 2 - rowGap * (rows - 1) / 2;
    const railX = Math.min(bounds[2] + font * 2.8, vb[0] + vb[2] - columnGap * (columns - 1) - railFont * 1.5);
    return (districts ?? []).map(district => {
      const railIndex = rail.indexOf(district);
      return { district, x: railIndex < 0 ? district.anchor[0] : railX + Math.floor(railIndex / rows) * columnGap, y: railIndex < 0 ? district.anchor[1] : firstY + railIndex % rows * rowGap, rail: railIndex >= 0, dense: rail.length > 12, labelFont: railIndex < 0 ? font : railFont };
    });
  }, [districts, font, px, bounds, cityPoints, vb[0], vb[1], vb[2], vb[3]]);
  const displayedLabels = regional ? labels.filter(label => label.district.id === focus || index.get(label.district.id)?.id === selectedDistrictId) : labels;
  const cityFontPixels = regional ? Math.max(12, Math.min(21, size.width * .032)) : Math.max(10, Math.min(15, size.height * .05));
  const cityLabels = useMemo(() => placeHouseCityLabels(cityPoints, vb, px, cityFontPixels, [
    ...displayedLabels.map(label => ({ x: label.x - label.labelFont * (label.rail ? 1.25 : .8), y: label.y - label.labelFont * .8, width: label.labelFont * (label.rail ? 2.5 : 1.6), height: label.labelFont * 1.6 })),
    { x: vb[0], y: vb[1] + vb[3] - px * 16, width: vb[2], height: px * 16 },
  ]), [cityPoints, cityFontPixels, displayedLabels, px, vb[0], vb[1], vb[2], vb[3]]);
  if (clean && zoomSelected && !zoomDistrict) return <div className="house-district-map">{error || (districts ? 'District map unavailable' : `Loading ${stateName} districts`)}</div>;
  return <div className={`house-district-map${regional ? ' house-district-map-regional' : ''}${zoomDistrict && zoomRace ? ' house-district-map-zoomed' : ''}${clean ? ' house-district-map-clean' : ''}`} ref={wrap} tabIndex={-1} style={{ outline: 'none', ...(regional ? { background: '#263e5c' } : {}) }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (zoomDistrictId) setZoomDistrictId(null); else onBack(); } }}>
    {zoomDistrict && zoomRace ? <DistrictCountyDetail district={zoomDistrict} race={zoomRace} stateName={stateName} clean={clean} showPanel={showCountyPanel} version={version} legacyGeography={(game.scenario.houseGeographyVersion ?? 1) < 2} onBack={() => setZoomDistrictId(null)}/> : <>
    {!clean && districts && <div className="house-district-zoom-tools"><button type="button" disabled={!selectedRace || !districts.some(district => district.id === selectedRace.label)} onClick={() => { const district = districts.find(district => district.id === selectedRace?.label); if (district) zoomToDistrict(district); }}>Zoom selected district →</button><span>Double-click a district for counties</span></div>}
    {!districts ? <p className="house-district-status" role="status">{error || `Loading ${stateName} districts…`}</p> : <svg viewBox={vb.join(' ')} preserveAspectRatio="xMidYMid meet" role="group" aria-label={`${stateName} congressional districts. Select a district for its returns. Double-click, or press Enter or Space, to zoom into its counties. Escape returns to the United States.`}>
      <title>{stateName} · 119th Congress district boundaries · simulated results</title>
      {regional && <g className="house-region-context" aria-label="Surrounding states; color shows the leading party in projected House seats" pointerEvents="none">{nearbyStates.map(([code, shape]) => <path key={code} data-house-context-state={code} d={shape.d} fill={contextColors.get(code) ?? '#545f70'} stroke="#ffffff80" strokeWidth={px * 1.2} strokeLinejoin="round"><title>{shape.name} · regional House delegation context</title></path>)}</g>}
      {districts.map(district => {
        const race = index.get(district.id);
        return <g key={district.id} role="button" tabIndex={race ? 0 : -1} aria-disabled={!race} aria-pressed={race?.id === selectedDistrictId} aria-label={race ? description(game, race) : `${district.id}: no race in this scenario`} data-house-district={district.id}
          onClick={() => { if (race) onSelect(race.id); }} onDoubleClick={event => { event.preventDefault(); zoomToDistrict(district); }} onKeyDown={event => districtKeyDown(event, district)} onFocus={() => setFocus(district.id)} onBlur={() => setFocus(null)} onMouseEnter={() => setFocus(district.id)} onMouseLeave={() => setFocus(null)}>
          <title>{race ? description(game, race) : district.id}</title><path d={district.d} fill={color(game, race)} fillRule="evenodd" stroke="#fff" strokeWidth={px * 2.5} strokeLinejoin="round"/>
        </g>;
      })}
      <g fill="none" stroke="#efdf17" strokeWidth={px * 4} strokeLinejoin="round" pointerEvents="none" aria-hidden="true">{districts.filter(district => district.id === focus || index.get(district.id)?.id === selectedDistrictId).map(district => <path key={district.id} data-highlight-house-district={district.id} d={district.d} fillRule="evenodd"/>)}</g>
      <g className="house-district-labels">{displayedLabels.map(({ district, x, y, rail, dense, labelFont }) => {
        const race = index.get(district.id);
        const selected = race?.id === selectedDistrictId;
        return <g key={district.id} role="button" tabIndex={race ? 0 : -1} aria-disabled={!race} aria-label={`${district.id}: zoom to counties`} onClick={() => { if (race) onSelect(race.id); }} onDoubleClick={event => { event.preventDefault(); zoomToDistrict(district); }} onKeyDown={event => districtKeyDown(event, district)} onFocus={() => setFocus(district.id)} onBlur={() => setFocus(null)} onMouseEnter={() => setFocus(district.id)} onMouseLeave={() => setFocus(null)} className={race ? 'house-district-label-link' : undefined}>
          {rail && <>{(!dense || focus === district.id || selected) && <><line x1={district.anchor[0]} y1={district.anchor[1]} x2={x - labelFont * 1.1} y2={y} stroke="#d8e5ee" strokeWidth={px} pointerEvents="none"/><circle cx={district.anchor[0]} cy={district.anchor[1]} r={px * 1.8} fill="#fff" pointerEvents="none"/></>}<rect x={x - labelFont * 1.15} y={y - labelFont * .68} width={labelFont * 2.3} height={labelFont * 1.36} fill={color(game, race)} stroke={focus === district.id || selected ? '#efdf17' : '#fff'} strokeWidth={px}/></>}
          {!rail && <rect x={x - Math.max(labelFont * .9, px * 11)} y={y - Math.max(labelFont * .85, px * 12)} width={Math.max(labelFont * 1.8, px * 22)} height={Math.max(labelFont * 1.7, px * 24)} fill="transparent" pointerEvents="all"/>}
          <text x={x} y={y} dominantBaseline="central" textAnchor="middle" style={{ fontSize: labelFont, strokeWidth: px * 1.6 }} fill={race && activeCall(game, race) ? '#efdf17' : '#fff'}>{district.number}</text>
        </g>;
      })}</g>
      <g className="house-district-cities" pointerEvents="none" aria-label="Cities">{cityLabels.map(city => <g key={city.name} data-house-city={city.name}>
        <title>{city.name}</title>{city.leader && <line x1={city.dotX} y1={city.dotY} x2={city.leader.x} y2={city.leader.y} stroke="#edf6fc" strokeWidth={px}/>}<circle cx={city.dotX} cy={city.dotY} r={px * 2.5} fill="#fff" stroke="#172c3d" strokeWidth={px * 1.25}/>
        <text x={city.x} y={city.y} textAnchor="start" fill="#fff" paintOrder="stroke" stroke="#172c3d" strokeLinejoin="round" style={{ fontSize: cityFontPixels * px, strokeWidth: px * 2.1, fontFamily: 'ElectionReference, Arial, sans-serif', letterSpacing: 0 }}>{city.name}</text>
      </g>)}</g>
    </svg>}
    <span className="house-district-source">119th Congress boundaries · simulated races</span>
    </>}
  </div>;
}

function countyFill(race: Contest, county: HouseCountyResult): string {
  if (!county.available || !county.total || county.leaderIndex == null || !county.marginVotes) return 'var(--house-county-unavailable,#67717f)';
  const candidate = race.cands[county.leaderIndex];
  if (!candidate) return 'var(--house-county-unavailable,#67717f)';
  return candidate.color ?? (candidate.party === 'D' ? '#269fed' : candidate.party === 'R' ? '#eb3037' : partyColor(candidate.party));
}

function countyDescription(race: Contest, county: HouseCountyResult): string {
  if (!county.available) return `${county.label}: county returns unavailable in this scenario`;
  if (!county.total) return `${county.label}: no votes reported yet`;
  const leader = county.leaderIndex == null ? null : race.cands[county.leaderIndex];
  return `${county.label}: ${fmtVotes(county.total)} votes reported, ${fmtPct(county.pctIn ?? 0, 1)} in${leader && county.marginVotes ? `, ${leader.last} leads by ${fmtVotes(county.marginVotes)}` : ', tied'}`;
}

const NO_COUNTY_PIECES: HouseCountyPiece[] = [];
type CountySort = 'name' | 'votes' | 'closest' | 'pct';

function DistrictCountyDetail({ district, race, stateName, clean, showPanel, version, legacyGeography, onBack }: {
  district: HouseDistrict; race: Contest; stateName: string; clean: boolean; showPanel: boolean; version: number; legacyGeography: boolean; onBack: () => void;
}) {
  const rawId = useId().replace(/:/g, '');
  const clipId = `house-county-clip-${rawId}`;
  const summaryId = `house-county-summary-${rawId}`;
  const viewport = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState({ width: 500, height: 360 });
  const [selectedFips, setSelectedFips] = useState<string | null>(null);
  const [hoveredFips, setHoveredFips] = useState<string | null>(null);
  const [sort, setSort] = useState<CountySort>('name');
  const [countyData, setCountyData] = useState<{ state: string; districts: Record<string, HouseCountyPiece[]> } | null>(null);
  const [countyError, setCountyError] = useState('');
  const [countyRetry, setCountyRetry] = useState(0);
  const loaded = countyData?.state === race.state;
  const pieces = loaded ? countyData.districts[district.id] ?? NO_COUNTY_PIECES : NO_COUNTY_PIECES;
  const coverage = useMemo(() => houseCountyCoverage(race, pieces), [pieces, race, version]);
  const counties = coverage.results;
  const sortedCounties = useMemo(() => [...counties].sort((a, b) => {
    const difference = sort === 'votes' ? (b.total ?? -1) - (a.total ?? -1)
      : sort === 'pct' ? (b.pctIn ?? -1) - (a.pctIn ?? -1)
      : sort === 'closest' ? (a.total ? a.marginPct ?? Infinity : Infinity) - (b.total ? b.marginPct ?? Infinity : Infinity) : 0;
    return difference || a.name.localeCompare(b.name);
  }), [counties, sort]);
  const activeCounty = counties.find(county => county.fips === (hoveredFips ?? selectedFips)) ?? counties.find(county => county.available) ?? counties[0];
  const hasCountyReturns = counties.some(county => county.available);
  const legacyUnmapped = legacyGeography && loaded && !hasCountyReturns && coverage.unmatchedUnits.length > 0;
  const countyStatus = !loaded ? 'Loading county boundaries' : legacyUnmapped ? 'Older scenario: unmapped reporting areas' : !hasCountyReturns ? 'Gray: county returns unavailable' : coverage.matchedTotal === 0 ? 'Waiting for county returns' : 'Reported county portions only';
  const vb = useMemo(() => fitBounds(district.bbox, size.width / Math.max(1, size.height)), [district, size]);
  const px = vb[2] / Math.max(1, size.width);
  const cityFontPixels = Math.max(11, Math.min(18, size.width * .036));
  const cityLabels = useMemo(() => placeHouseCityLabels(districtCityPoints(race.state, [district.d]).filter(city => city.dotX >= vb[0] && city.dotX <= vb[0] + vb[2] && city.dotY >= vb[1] && city.dotY <= vb[1] + vb[3]), vb, px, cityFontPixels, []), [race.state, vb, px, cityFontPixels]);
  useEffect(() => {
    setSelectedFips(null); setHoveredFips(null);
    backButton.current?.focus({ preventScroll: true });
  }, [district.id]);
  useEffect(() => {
    let active = true;
    setCountyError('');
    loadHouseCountyPieces(race.state).then(districts => { if (active) setCountyData({ state: race.state, districts }); })
      .catch(() => { if (active) setCountyError('County boundaries could not be loaded.'); });
    return () => { active = false; };
  }, [race.state, countyRetry]);
  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width && entry.contentRect.height) setSize({ width: entry.contentRect.width, height: entry.contentRect.height }); });
    observer.observe(viewport.current); return () => observer.disconnect();
  }, []);
  const chooseCounty = (fips: string) => { setSelectedFips(fips); setHoveredFips(null); };
  const keyCounty = (event: KeyboardEvent<SVGGElement>, fips: string) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); chooseCounty(fips); }
  };
  return <section className={`house-county-view${clean ? ' house-county-clean' : ''}${clean && showPanel ? ' house-county-with-panel' : ''}`} data-house-zoomed-district={district.id} aria-label={`${district.id} county returns`}>
    {!clean && <header className="house-county-toolbar"><button ref={backButton} type="button" onClick={onBack}>← {stateName} districts</button><strong>{district.id} <span>COUNTIES</span></strong></header>}
    <div className="house-county-map" ref={viewport}>
      <svg viewBox={vb.join(' ')} preserveAspectRatio="xMidYMid meet" role={clean ? "img" : "group"} aria-label={clean ? `${district.id} county portions` : `${district.id}: county portions inside the district. Select a county for reported returns. Escape returns to ${stateName} districts.`}>
        <title>{district.id} · county portions within the 119th Congress district boundaries</title>
        <defs><clipPath id={clipId}><path d={district.d} fillRule="evenodd" clipRule="evenodd"/></clipPath></defs>
        <path d={district.d} fill="var(--house-county-unavailable,#67717f)" fillRule="evenodd"/>
        <g clipPath={`url(#${clipId})`}>
          {counties.map(county => clean
            ? <path key={county.fips} data-house-county={county.fips} d={county.d} fill={countyFill(race, county)} fillRule="evenodd" stroke="#fff" strokeWidth={px * 1.8}/>
            : <g key={county.fips} data-house-county={county.fips} role="button" tabIndex={clean ? -1 : 0} aria-label={countyDescription(race, county)} aria-pressed={activeCounty?.fips === county.fips} aria-describedby={!clean ? summaryId : undefined} onClick={() => chooseCounty(county.fips)} onKeyDown={event => keyCounty(event, county.fips)} onFocus={() => chooseCounty(county.fips)} onMouseEnter={() => setHoveredFips(county.fips)} onMouseLeave={() => setHoveredFips(null)}>
            <title>{countyDescription(race, county)}</title><path d={county.d} fill={countyFill(race, county)} fillRule="evenodd" stroke="#fff" strokeWidth={px * 1.8} strokeLinejoin="round"/>
          </g>)}
          {!clean && activeCounty && <path data-highlight-house-county={activeCounty.fips} d={activeCounty.d} fill="none" fillRule="evenodd" stroke="#efdf17" strokeWidth={px * 3.3} strokeLinejoin="round" pointerEvents="none"/>}
        </g>
        <path d={district.d} fill="none" fillRule="evenodd" stroke="#fff" strokeWidth={px * 2.8} strokeLinejoin="round" pointerEvents="none"/>
        <g className="house-district-cities" pointerEvents="none" aria-label="Cities">{cityLabels.map(city => <g key={city.name} data-house-city={city.name}>
          <title>{city.name}</title>{city.leader && <line x1={city.dotX} y1={city.dotY} x2={city.leader.x} y2={city.leader.y} stroke="#edf6fc" strokeWidth={px}/>}<circle cx={city.dotX} cy={city.dotY} r={px * 2.5} fill="#fff" stroke="#172c3d" strokeWidth={px * 1.25}/>
          <text x={city.x} y={city.y} textAnchor="start" fill="#fff" paintOrder="stroke" stroke="#172c3d" strokeLinejoin="round" style={{ fontSize: cityFontPixels * px, strokeWidth: px * 2.1, fontFamily: 'ElectionReference, Arial, sans-serif', letterSpacing: 0 }}>{city.name}</text>
        </g>)}</g>
      </svg>
      {!loaded && <p className="house-county-loading" role="status">{countyError || 'Loading county boundaries…'}{countyError && !clean && <button type="button" onClick={() => setCountyRetry(n => n + 1)}>Try again</button>}</p>}
    </div>
    {(!clean || showPanel) && <aside className="house-county-panel" aria-label="County returns in this district">
      <div className="house-county-summary" id={summaryId} data-house-county-summary={activeCounty?.fips}>
        {activeCounty ? <><header><span>{activeCounty.available && activeCounty.total === 0 ? 'AWAITING RETURNS' : 'REPORTED RETURNS'}</span><h4>{activeCounty.name}{activeCounty.partial && <small>District portion</small>}</h4></header>
          {activeCounty.available ? <>
            {activeCounty.total === 0 && <p className="house-county-no-data" role="status">Waiting for the first reported votes from this county.</p>}
            <div className="house-county-progress"><b>{activeCounty.pctIn == null ? '—' : fmtPct(activeCounty.pctIn, 1)} <span>in</span></b><span>{fmtVotes(activeCounty.total ?? 0)} votes</span></div>
            <div className="house-county-count-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(1, activeCounty.pctIn ?? 0)) * 100}%` }}/></div>
            <table className="house-county-candidates"><caption>Votes reported in {activeCounty.label}</caption><tbody>{race.cands.map((candidate, i) => ({ candidate, i })).sort((a, b) => (activeCounty.votes?.[b.i] ?? 0) - (activeCounty.votes?.[a.i] ?? 0)).map(({ candidate, i }) => <tr key={i} style={{ '--county-party': candidate.color ?? partyColor(candidate.party) } as CSSProperties}><th scope="row"><i/>{candidate.last}<small>{candidate.party}</small></th><td>{fmtVotes(activeCounty.votes?.[i] ?? 0)}</td><td>{activeCounty.total ? `${(activeCounty.percentages?.[i] ?? 0).toFixed(1)}%` : '—'}</td></tr>)}</tbody></table>
            <dl className="house-county-metrics"><div><dt>Margin</dt><dd>{activeCounty.total ? `${fmtVotes(activeCounty.marginVotes ?? 0)} votes` : '—'}{activeCounty.total ? <small>{(activeCounty.marginPct ?? 0).toFixed(1)} pts</small> : null}</dd></div><div><dt>Remaining est.</dt><dd>{activeCounty.remaining == null ? '—' : fmtVotes(activeCounty.remaining)}</dd></div></dl>
            <p className="house-county-scope">District reporting areas only; not countywide totals.</p>
          </> : <p className="house-county-no-data">{legacyUnmapped ? 'This older scenario uses reporting areas that cannot be placed on the county map. Their votes remain in the district totals and Other reporting areas below. New games include county returns.' : 'This county has no matching reporting area in this scenario. District totals remain on the results board.'}</p>}
        </> : <p className="house-county-no-data">{loaded ? 'No county boundaries are available for this district.' : 'County returns will appear when the boundaries load.'}</p>}
      </div>
      <div className="house-county-table-wrap">{!clean && <label className="house-county-sort"><span>Sort counties</span><select value={sort} onChange={event => setSort(event.target.value as CountySort)}><option value="name">Name</option><option value="votes">Votes</option><option value="closest">Closest</option><option value="pct">% in</option></select></label>}<table className="house-county-table"><caption>COUNTIES IN {district.id}</caption><thead><tr><th scope="col" aria-sort={sort === 'name' ? 'ascending' : undefined}>County</th><th scope="col" aria-sort={sort === 'votes' ? 'descending' : undefined}>Votes</th><th scope="col" aria-sort={sort === 'pct' ? 'descending' : undefined}>In</th></tr></thead><tbody>{sortedCounties.map(county => <tr key={county.fips} className={county.fips === activeCounty?.fips ? 'is-active' : undefined} onMouseEnter={() => setHoveredFips(county.fips)} onMouseLeave={() => setHoveredFips(null)}><th scope="row"><button type="button" tabIndex={clean ? -1 : 0} onClick={() => { if (!clean) chooseCounty(county.fips); }} onFocus={() => { if (!clean) chooseCounty(county.fips); }} aria-pressed={county.fips === activeCounty?.fips} aria-controls={summaryId}><i style={{ background: countyFill(race, county) }}/>{county.label}</button></th><td>{county.total == null ? '—' : fmtVotes(county.total)}</td><td>{county.pctIn == null ? '—' : fmtPct(county.pctIn, 0)}</td></tr>)}</tbody></table>
        {loaded && coverage.unmatchedUnits.length > 0 && <section className="house-county-unmapped" aria-label="Other reporting areas"><h5>OTHER REPORTING AREAS</h5><p>These reporting areas cannot be placed on this county map. Their votes remain in the district totals.</p><table><caption>{fmtVotes(coverage.unmatchedTotal)} votes reported</caption><tbody>{coverage.unmatchedUnits.map(unit => <tr key={unit.index}><th scope="row">{unit.name}</th><td>{fmtVotes(unit.total)}</td></tr>)}</tbody></table></section>}
      </div>
    </aside>}
    {!clean && <footer className="house-county-source">119th Congress · {countyStatus}<span>Esc: back to districts</span></footer>}
  </section>;
}
