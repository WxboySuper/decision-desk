import { BatchFreshness } from './BatchFreshness';
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import { HouseDistrictMap } from './HouseDistrictMap';
import { HouseGrid } from './HouseGrid';
import { HouseSeatsMap } from './HouseSeatsMap';
import { ChamberGraphic } from './ChamberGraphic';
import { useUi } from './store';
import { requestHouseDistrictZoom, useMapZoomRequest } from './live-zoom';

import { useViewPreferences, setViewPreference } from './view-preferences';
export type HouseGraphicView = 'national' | 'state' | 'district';
type NationalStyle = 'map' | 'tiles' | 'semicircle';
export const HOUSE_DISTRICTS_PER_PAGE = 12;
export function houseDistrictPageCount(count: number, pageSize = HOUSE_DISTRICTS_PER_PAGE) { return Math.max(1, Math.ceil(count / pageSize)); }
export function houseDistrictPage<T>(items: readonly T[], page: number, pageSize = HOUSE_DISTRICTS_PER_PAGE) { return items.slice(page * pageSize, (page + 1) * pageSize); }

/** Shared House presentation and navigation for the desk, broadcast and graphics library. */
export function HouseGraphic({ game, clean = false, initialView = 'national', initialNationalStyle, initialState, initialDistrictId }: {
  game: Game; clean?: boolean; initialView?: HouseGraphicView; initialNationalStyle?: NationalStyle; initialState?: string; initialDistrictId?: string;
}) {
  const ui = useUi();
  const zoomRequest = useMapZoomRequest();
  const [view, setView] = useState<HouseGraphicView>(initialView);
  const { houseBroadcast, houseResults } = useViewPreferences();
  const style = initialNationalStyle ?? (houseBroadcast === 'chamber' ? 'semicircle' : houseResults);
  function setStyle(next: NationalStyle) {
    if (next !== 'semicircle') setViewPreference('houseResults', next);
    setViewPreference('houseBroadcast', next === 'semicircle' ? 'chamber' : 'map');
  }
  const [state, setState] = useState(initialState ?? '');
  const [districtId, setDistrictId] = useState(initialDistrictId ?? '');
  const [page, setPage] = useState(0);
  const races = useMemo(() => game.contests.filter(race => race.kind === 'HOU'), [game]);
  const stateRaces = useMemo(() => races.filter(race => race.state === state).sort((a, b) => a.label.localeCompare(b.label)), [races, state]);
  const selectedRace = races.find(race => race.id === districtId);
  useEffect(() => { if (view === 'district' && selectedRace) requestHouseDistrictZoom(selectedRace.state, selectedRace.id); }, [view, selectedRace?.id]);
  const pageSize = HOUSE_DISTRICTS_PER_PAGE;
  const pageCount = houseDistrictPageCount(stateRaces.length, pageSize);
  const openState = (code: string) => { setState(code); setPage(0); setView('state'); };
  const openDistrict = (id: string) => {
    const race = game.byId.get(id);
    if (!race || race.kind !== 'HOU') return;
    setState(race.state); setDistrictId(id); setView('district');
  };
  const goNational = () => setView('national');

  return <section className={`house-graphic${clean ? ' house-graphic-clean' : ''}`} aria-label="House results">
    {!clean && <nav className="house-graphic-views" aria-label="House graphic view">
      <button type="button" aria-pressed={view === 'national'} onClick={goNational}>National view</button>
      <button type="button" aria-pressed={view === 'state'} disabled={!state} onClick={() => setView('state')}>State view</button>
      <button type="button" aria-pressed={view === 'district'} disabled={!selectedRace} onClick={() => setView('district')}>District view</button>
      {view === 'national' && <div className="house-graphic-style" role="group" aria-label="National House display">
        {(['map', 'tiles', 'semicircle'] as const).map(item => <button key={item} type="button" aria-pressed={style === item} onClick={() => setStyle(item)}>{item === 'map' ? 'Map' : item === 'tiles' ? 'Tiles' : 'Semicircle'}</button>)}
      </div>}
    </nav>}
    <div className="house-graphic-body">
      {view === 'national' && (style === 'map'
        ? <HouseSeatsMap game={game} clean={clean} onOpenState={openState}/>
        : style === 'tiles'
          ? <HouseGrid game={game} redesigned clean={clean} onZoomDistrict={clean ? undefined : race => { openState(race.state); openDistrict(race.id); }}/>
          : <ChamberGraphic game={game} kind="HOU" clean={clean} onOpenState={openState}/>) }
      {view === 'state' && <div className="house-state-view">
        <header><span>STATE HOUSE DELEGATION</span><h2>{stateRaces[0]?.stateName ?? state}</h2><b>{stateRaces.length} {stateRaces.length === 1 ? 'DISTRICT' : 'DISTRICTS'}</b></header>
        {stateRaces.length ? <HouseDistrictMap game={game} state={state} stateName={stateRaces[0].stateName} races={stateRaces} selectedDistrictId={districtId} onSelect={openDistrict} onBack={goNational} clean/> : <p role="status">No House districts in this state.</p>}
        <aside className="house-state-list" aria-label={`${stateRaces.length} House districts`}>
          <div className="house-state-page"><b>Districts {page * pageSize + 1}–{Math.min(stateRaces.length, (page + 1) * pageSize)} of {stateRaces.length}</b><span>{page + 1} / {pageCount}</span></div>
          <div className="house-state-races">{houseDistrictPage(stateRaces, page, pageSize).map(race => <button key={race.id} type="button" tabIndex={clean ? -1 : 0} aria-disabled={clean} aria-current={race.id === districtId ? 'true' : undefined} onClick={() => { if (!clean) openDistrict(race.id); }}><b>{race.label}</b><span>{race.total ? `${Math.round(race.pctIn * 100)}% counted` : 'Awaiting returns'}</span></button>)}</div>
          <div className="house-state-pagination"><button type="button" disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>Previous</button><button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}>Next</button></div>
        </aside>
      </div>}
      {view === 'district' && selectedRace && <div className="house-district-view">
        <header><h2>{selectedRace.label} · HOUSE</h2>{!selectedRace.primary && <BatchFreshness contest={selectedRace} now={game.t}/>}{!clean && <button type="button" disabled={!ui.inspectRace} onClick={() => ui.inspectRace?.(selectedRace.id)}>Analyze &amp; call</button>}</header>
        <HouseDistrictMap game={game} state={selectedRace.state} stateName={selectedRace.stateName} races={stateRaces} selectedDistrictId={selectedRace.id} onSelect={openDistrict} onBack={() => setView('state')} externalZoom={zoomRequest} zoomSelected showCountyPanel/>
      </div>}
    </div>
  </section>;
}
