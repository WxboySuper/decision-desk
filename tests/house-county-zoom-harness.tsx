// Silent real-game fixture: maps, sidebar, clean artwork and live updates share one game.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Broadcast } from '../src/ui/Broadcast';
import { HouseSeatsMap } from '../src/ui/HouseSeatsMap';
import { LiveSidebar } from '../src/ui/LiveSidebar';
import { Ctx, useGameVersion } from '../src/ui/store';
import { requestHouseDistrictZoom } from '../src/ui/live-zoom';
import { setHouseResultsView } from '../src/ui/house-results-view';
import '../src/ui/styles.css';
import '../src/ui/broadcast.css';
import '../src/ui/maps.css';
import '../src/ui/chamber.css';
import '../src/ui/studio.css';

const params = new URLSearchParams(location.search);
const previewDistricts = [['HOU-IN-01', 'Indiana 1'], ['HOU-IN-08', 'Indiana 8'], ['HOU-NC-01', 'North Carolina 1'], ['HOU-DE-01', 'Delaware at large'], ['HOU-AK-01', 'Alaska at large'], ['HOU-CA-11', 'California 11']];
const initialDistrict = previewDistricts.find(([id]) => id === params.get('district') || id === `HOU-${params.get('district')}`)?.[0] ?? 'HOU-IN-01';
const game = new Game(generateScenario({ seed: 'HOUSE-COUNTY-ZOOM', network: 'Preview Desk', modes: { pres: false, sen: false, hou: true }, generationVersion: params.has('legacy') ? 3 : 4, houseGeographyVersion: params.has('legacyGeography') ? 1 : 2, assist: 'rookie', playMode: 'live' }));
const minutes = Number(params.get('minutes') ?? 330);
game.jumpTo(params.has('early') ? 0 : Number.isFinite(minutes) ? Math.max(0, minutes) : 330);
function Preview() {
  useGameVersion(game);
  const [selected, select] = useState<string | null>(initialDistrict);
  const [surface, setSurface] = useState<'broadcast' | 'state'>('broadcast');
  const [sidebar, setSidebar] = useState(false);
  const [clean, setClean] = useState(false);
  const [inspected, setInspected] = useState<string | null>(null);
  useEffect(() => { if (params.has('zoom')) { setHouseResultsView('map'); requestHouseDistrictZoom(game.byId.get(initialDistrict)!.state, initialDistrict); } }, []);
  return <Ctx.Provider value={{ game, mp: null, selected, select, view: 'broadcast', setView: () => {}, openReport: () => {}, openSaves: () => {}, inspectRace: setInspected }}>
    <main className={`county-preview${clean ? ' artwork' : ''}`}>
      <header><strong>HOUSE COUNTY ZOOM</strong><button onClick={() => setSurface('broadcast')}>Results board</button><button onClick={() => setSurface('state')}>House state map</button><button onClick={() => setSidebar(v => !v)}>{sidebar ? 'Hide' : 'Show'} race sidebar</button><button onClick={() => game.jumpTo(game.t + 60)}>Next hour of returns</button><button onClick={() => setClean(v => !v)}>{clean ? 'Show controls' : 'Artwork only'}</button><label>District <select aria-label="Preview district" value={selected ?? ''} onChange={event => { const id = event.target.value; select(id); const race = game.byId.get(id)!; requestHouseDistrictZoom(race.state, id); }}>{previewDistricts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></header>
      <div className={`county-preview-content${sidebar && !clean ? ' sidebar' : ''}`}><div className="county-preview-board">{surface === 'broadcast' ? <Broadcast game={game} clean={clean}/> : <section className="bc-stage bc-stage-chamber"><HouseSeatsMap game={game}/></section>}</div>{sidebar && !clean && <LiveSidebar game={game} side="right" onSide={value => setSidebar(value !== 'off')}/>}</div>
      <footer>Double-click a district or sidebar race. Enter/Space on the map also zooms. Back or Escape returns to the state. {inspected && <span role="status">Analysis opened: {inspected}</span>}</footer>
    </main>
    <style>{`.county-preview{height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:#0c141f;color:#e8edf3;font:12px Arial,sans-serif}.county-preview>header{display:flex;align-items:center;gap:8px;padding:10px;flex-wrap:wrap}.county-preview>header>strong{margin-right:auto}.county-preview button,.county-preview select{padding:7px;border:1px solid #52677c;background:#192b3d;color:#fff;border-radius:0;font:700 11px Arial,sans-serif}.county-preview-content{min-height:0;display:grid;grid-template-columns:minmax(0,1fr)}.county-preview-content.sidebar{grid-template-columns:minmax(0,1fr) 285px}.county-preview-board{container-type:size;min-height:0;min-width:0;display:flex;align-items:center;justify-content:center;overflow:hidden}.county-preview-board>.bc-stage-chamber{display:block}.county-preview .live-sidebar{min-height:0;height:100%;width:100%}.county-preview>footer{padding:8px;color:#bac9d8}.county-preview.artwork>footer{display:none}`}</style>
  </Ctx.Provider>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Preview/></StrictMode>);
