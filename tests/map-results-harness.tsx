import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Broadcast } from '../src/ui/Broadcast';
import { Ctx } from '../src/ui/store';
import { setHouseResultsView, useHouseResultsView } from '../src/ui/house-results-view';
import { loadPortraitAsset, loadPortraitSource, portraitKey, savePortraitAsset } from '../src/ui/portrait-store';
import type { Candidate } from '../src/sim/types';
import { applyMapReferenceData } from './map-reference-data';
import '../src/ui/styles.css';
import '../src/ui/broadcast.css';
import '../src/ui/maps.css';
import '../src/ui/chamber.css';
import '../src/ui/presidential-totals.css';

// Isolated, silent design fixture. This origin does not touch the live game's saves.
const query = new URLSearchParams(location.search);
const reference = query.get('reference') === '1';
const scenario = generateScenario({ seed: 'MAP-LAYOUT-PREVIEW', network: 'Decision Desk', assist: 'rookie', playMode: 'live', modes: { pres: true, sen: true, hou: true, gov: true }, presidentialCandidates: { D: 'Kamala Harris', R: 'Donald Trump' } });
const game = new Game(scenario);
game.jumpTo(330);
if (reference) applyMapReferenceData(game);
else for (const race of game.contests) if (game.t >= race.closeT && race.model && race.model.p > .99 && race.state !== 'PA' && race.state !== 'AZ') game.call(race.id, race.model.winner);
const previewPortraits: { candidate: Candidate; path: string }[] = [
  { candidate: { party: 'D', name: 'Kamala Harris', last: 'Harris' }, path: '/tests/assets/state-projection/harris.jpg' },
  { candidate: { party: 'R', name: 'Donald Trump', last: 'Trump' }, path: '/tests/assets/state-projection/trump.jpg' },
  ...(reference ? [
    { candidate: { party: 'D', name: 'Don Davis', last: 'Davis' } as Candidate, path: '/tests/assets/map-reference/don-davis.jpg' },
    { candidate: { party: 'R', name: 'Laurie Buckhout', last: 'Buckhout' } as Candidate, path: '/tests/assets/map-reference/laurie-buckhout.png' },
  ] : []),
];
if (reference && ['house', 'tiles'].includes(query.get('view') ?? '')) previewPortraits.sort((a, b) => Number(b.path.includes('/map-reference/')) - Number(a.path.includes('/map-reference/')));
// Retire only the exact rectangular fixture URLs installed by this preview.
// Uploaded portraits and saved original/cutout choices remain authoritative.
for (const { candidate, path } of previewPortraits) {
  try { if (localStorage.getItem(portraitKey(candidate)) === path) localStorage.removeItem(portraitKey(candidate)); } catch { /* Session-only previews still work. */ }
}
async function preparePreviewPortraits(signal: AbortSignal, progress: (status: string) => void) {
  let sessionOnly = false;
  for (const { candidate, path } of previewPortraits) {
    if (signal.aborted) return;
    // This also respects a user's explicit choice to retain an original photo.
    if (await loadPortraitSource(candidate) || await loadPortraitAsset(candidate)) continue;
    progress(`${candidate.last}: preparing portrait cutout…`);
    const response = await fetch(path, { signal });
    if (!response.ok) throw new Error(`${candidate.last}'s sample portrait could not be loaded.`);
    const original = await response.blob();
    const { removePortraitBackground } = await import('../src/ui/portrait-cutout');
    const cutout = await removePortraitBackground(original, signal, status => progress(`${candidate.last}: ${status}`));
    if (signal.aborted) return;
    // An upload/editor save made while matting was running wins over this fixture.
    if (await loadPortraitSource(candidate) || await loadPortraitAsset(candidate)) continue;
    const saved = await savePortraitAsset(candidate, { original, cutout: cutout.blob, selection: 'cutout' });
    sessionOnly ||= !saved.persistent;
  }
  if (!signal.aborted) progress(sessionOnly ? 'Portrait cutouts ready for this session.' : 'Portrait cutouts ready. Your saved portrait choices are preserved.');
}
const initial = query.get('view');
const targets = { national: null, state: 'PRES-PA', house: 'HOU-NC-01', tiles: 'HOU-NC-01', senate: game.contests.find(c => c.kind === 'SEN')?.id ?? null, governor: game.contests.find(c => c.kind === 'GOV')?.id ?? null };
function Preview() {
  const [selected, select] = useState<string | null>(targets[initial as keyof typeof targets] ?? null);
  const houseView = useHouseResultsView();
  const [dark, setDark] = useState(true);
  const [clean, setClean] = useState(false);
  const [portraitStatus, setPortraitStatus] = useState('Preparing sample portrait cutouts. The map is ready to explore.');
  useEffect(() => { if (initial === 'tiles' || initial === 'house') setHouseResultsView(initial === 'tiles' ? 'tiles' : 'map'); }, []);
  const sceneSelected = (key: string, id: string | null) => selected === id && (key !== 'tiles' && key !== 'house' || houseView === (key === 'tiles' ? 'tiles' : 'map'));
  const toggleData = () => {
    const url = new URL(location.href);
    if (reference) url.searchParams.delete('reference'); else url.searchParams.set('reference', '1');
    const scene = Object.entries(targets).find(([key, id]) => sceneSelected(key, id))?.[0];
    if (scene) url.searchParams.set('view', scene);
    location.href = url.href;
  };
  useEffect(() => {
    const controller = new AbortController();
    // First paint is independent of the optional portrait model download/inference.
    const timer = setTimeout(() => {
      void preparePreviewPortraits(controller.signal, setPortraitStatus).catch(error => {
        if (!controller.signal.aborted) setPortraitStatus(error instanceof Error ? error.message : 'Sample cutouts could not be prepared. The map is still available.');
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);
  return <Ctx.Provider value={{ game, mp: null, selected, select, view: 'broadcast', setView: () => {}, openReport: () => {}, openSaves: () => {} }}>
    <main className={`map-design-preview ${dark ? '' : 'light'} ${clean ? 'clean' : ''}`}>
      <header className="preview-toolbar"><div><b>MAP LAYOUT PREVIEW</b><span>{reference ? 'Reference data · 2024 calls and NC-01 comparison' : 'Live game fixture · click or double-click the map'}</span></div><nav aria-label="Preview scenes">{Object.entries(targets).map(([key, id]) => <button type="button" key={key} aria-pressed={sceneSelected(key, id)} onClick={() => { if (key === 'house' || key === 'tiles') setHouseResultsView(key === 'tiles' ? 'tiles' : 'map'); select(id); }}>{key === 'national' ? 'Presidential map' : key === 'state' ? 'State results' : key === 'house' ? 'House district' : key === 'tiles' ? 'House tiles' : key === 'senate' ? 'Senate race' : 'Governor'}</button>)}</nav><button onClick={toggleData}>{reference ? 'Use live game fixture' : 'Use reference data'}</button><button onClick={() => setDark(v => !v)}>{dark ? 'Light' : 'Dark'} shell</button><button onClick={() => setClean(v => !v)}>{clean ? 'Show controls' : 'Artwork only'}</button></header>
      <div className="preview-board"><Broadcast game={game} clean={clean}/></div>
      <footer className="preview-notes"><span role="status" aria-live="polite">{portraitStatus}</span><a href="/">Open full game →</a></footer>
      {clean && <button className="preview-exit" onClick={() => setClean(false)}>Exit artwork view</button>}
    </main>
    <style>{`.map-design-preview{height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:#0c141f;color:#e8edf3;font:12px/1.4 Arial,sans-serif}.preview-toolbar{display:flex;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid #304155}.preview-toolbar>div{margin-right:auto}.preview-toolbar b{font-size:12px;letter-spacing:.13em;display:block}.preview-toolbar span{font-size:11px;color:#9aaec0}.preview-toolbar nav{display:flex;gap:4px}.preview-toolbar button,.preview-exit{border:1px solid #4b6074;color:inherit;background:#192b3d;padding:8px 10px;cursor:pointer;font:700 11px/1.2 Arial,sans-serif;border-radius:0}.preview-toolbar button[aria-pressed=true]{background:#f1d75e;color:#172431;border-color:#f1d75e}.preview-board{display:flex;align-items:center;justify-content:center;container-type:size;min-height:0;min-width:0;overflow:hidden}.preview-notes{display:flex;justify-content:space-between;gap:12px;padding:10px 18px;color:#8fa3b6;border-top:1px solid #304155;font-size:11px}.preview-notes a{color:#cce7f7}.map-design-preview.light{background:#e5e9ee;color:#233449}.light .preview-toolbar button{background:#fff;color:#233449}.light .preview-toolbar button[aria-pressed=true]{background:#f1d75e}.light .preview-notes,.light .preview-toolbar span{color:#566a7e}.light .preview-notes a{color:#235f85}.map-design-preview.clean{grid-template-rows:1fr}.clean>.preview-toolbar,.clean>.preview-notes{display:none}.preview-exit{position:fixed;bottom:10px;left:10px;opacity:0}.preview-exit:hover,.preview-exit:focus{opacity:1}@media(max-width:950px){.preview-toolbar{flex-wrap:wrap;padding:8px}.preview-toolbar>div{flex:1 0 100%}.preview-toolbar nav{flex-wrap:wrap}.preview-notes{font-size:10px}}`}</style>
  </Ctx.Provider>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
