import { useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import { HouseDistrictMap } from './HouseDistrictMap';
import { HouseGrid } from './HouseGrid';
import { HouseSeatsMap } from './HouseSeatsMap';
import { ChamberGraphic } from './ChamberGraphic';
import { useUi } from './store';
import { activeCall } from './common';
import { fmtVotes, partyColor, ranked } from './format';
import { Broadcast } from './Broadcast';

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
  if (clean && view === 'state') return <HouseDelegation game={game} state={state}/>;
  if (view === 'district' && selectedRace) return <Broadcast game={game} race={selectedRace} clean={clean} onBack={() => setView('national')} />;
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
    </div>
  </section>;
}

export const DELEGATION_ROWS = 6;

export function delegationPages(game: Game, state: string) {
  return houseDistrictPageCount(game.contests.filter(r => r.kind === 'HOU' && r.state === state).length, DELEGATION_ROWS);
}

export function HouseDelegation({ game, state, page = 0 }: { game: Game; state: string; page?: number }) {
  const races = game.contests.filter(r => r.kind === 'HOU' && r.state === state).sort((a, b) => a.label.localeCompare(b.label));
  const count = houseDistrictPageCount(races.length, DELEGATION_ROWS);
  const index = Math.min(page, count - 1);
  const rows = houseDistrictPage(races, index, DELEGATION_ROWS);
  const year = String(game.scenario.env.year);
  return <section className="bc-stage bc-clean bc-delegation" aria-label="House district results">
    <header className="bc-header">
      <div className="bc-mark">{year.slice(0, 2)}<span>{year.slice(2)}</span></div><i/>
      <h1>{races[0]?.stateName ?? state}</h1>
      <span className="bc-kicker">HOUSE {races.length === 1 ? 'DISTRICT' : 'DISTRICTS'}{count > 1 && `   ${index + 1} / ${count}`}</span>
    </header>
    <div className="delegation-list" data-size={rows.length}>
      {rows.map(race => {
        const call = activeCall(game, race);
        const order = ranked(race);
        const leaders = call ? [call.cand, ...order.filter(i => i !== call.cand)] : order;
        const status = call ? call.verdict === 'miscall' ? 'Correction' : 'Projected' : race.total ? `${Math.round(race.pctIn * 100)}% in` : 'Awaiting returns';
        return <article key={race.id}>
          <div><strong>{race.label}</strong><small>{status}</small></div>
          {leaders.slice(0, 2).map(i => {
            const candidate = race.cands[i];
            return <div key={i} className="delegation-candidate" style={{ borderColor: candidate.color ?? partyColor(candidate.party) }}>
              <strong>{call?.cand === i && call.verdict !== 'miscall' && '\u2713 '}{candidate.last}</strong>
              <small>{candidate.party} &nbsp; {fmtVotes(race.votes[i])} votes</small>
              <b>{race.total ? `${(race.votes[i] * 100 / race.total).toFixed(1)}%` : ''}</b>
            </div>;
          })}
        </article>;
      })}
    </div>
  </section>;
}
