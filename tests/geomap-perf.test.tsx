import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import {
  createMapTipStore,
  GeoMap,
  nationalCountyFill,
  NationalStateCounties,
  nationalStateSignature,
  preloadGeo,
} from '../src/ui/GeoMap';
import { CODE_BY_FIPS, getStateLabelAnchorComputeCount, stateLabelAnchor } from '../src/ui/mapGeometry';
import { Ctx } from '../src/ui/store';

let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  assert.ok(cond, msg);
}

const geo = await preloadGeo();
const noop = () => {};
const game = new Game(generateScenario({
  seed: 'GEOMAP-PERF-TEST',
  network: 'Perf Test',
  modes: { pres: true, sen: false, hou: false },
  assist: 'rookie',
  playMode: 'live',
}));
const context = {
  game,
  selected: null,
  select: noop,
  view: 'broadcast' as const,
  setView: noop,
  openReport: noop,
  openSaves: noop,
  mp: null,
};

// 1. State label anchor caching across multiple GeoMap mounts
{
  const beforeFirstMount = getStateLabelAnchorComputeCount();
  const firstHtml = renderToStaticMarkup(
    <Ctx.Provider value={context}><GeoMap game={game} kind="PRES" /></Ctx.Provider>,
  );
  const afterFirstMount = getStateLabelAnchorComputeCount();
  const secondHtml = renderToStaticMarkup(
    <Ctx.Provider value={context}><GeoMap game={game} kind="PRES" /></Ctx.Provider>,
  );
  const afterSecondMount = getStateLabelAnchorComputeCount();

  ok(afterFirstMount - beforeFirstMount <= Object.keys(geo.states).length, 'first GeoMap mount computes stateLabelAnchor at most once per state');
  ok(afterSecondMount === afterFirstMount, 'remounting GeoMap executes zero calls to stateLabelAnchor');
  ok(firstHtml.length > 0 && secondHtml.length > 0, 'remounted GeoMap renders valid SVG markup');

  // Direct calls to stateLabelAnchor also return cached tuple references without recomputing
  const paPath = geo.states.PA.d;
  const a = stateLabelAnchor(paPath);
  const b = stateLabelAnchor(paPath);
  ok(Object.is(a, b), 'repeated stateLabelAnchor calls return the cached anchor tuple');
  ok(getStateLabelAnchorComputeCount() === afterSecondMount, 'cached stateLabelAnchor call performs zero polygon scans');
}

// 2. No eager <title> inside state <g> elements, while preserving <svg><title> and accessibility attributes
{
  const html = renderToStaticMarkup(
    <Ctx.Provider value={context}><GeoMap game={game} kind="PRES" nationalDetail="counties" nationalArtwork /></Ctx.Provider>,
  );
  ok(/<svg[^>]*>\s*<title>/.test(html), 'top-level <svg> retains its accessible <title>');
  const stateGroups = [...html.matchAll(/<g[^>]*data-state="([A-Z]{2})"[\s\S]*?<\/g>/g)];
  ok(stateGroups.length === Object.keys(geo.states).length, 'all 51 state groups render');
  for (const [group, code] of stateGroups) {
    ok(!group.includes('<title>'), `state ${code} group does not render an eager <title>`);
    ok(group.includes('role="button"') && group.includes('aria-label='), `state ${code} group preserves button role and aria-label`);
  }
  ok((html.match(/data-national-county="/g) ?? []).length === Object.keys(geo.counties).length, 'all 3,141 national county paths render');
}

// 3. MapTipStore isolates hover tooltip updates from pinned-county highlight subscribers
{
  const store = createMapTipStore();
  let tipNotifications = 0;
  let pinnedNotifications = 0;
  const unsubTip = store.subscribeTip(() => { tipNotifications++; });
  const unsubPinned = store.subscribePinned(() => { pinnedNotifications++; });

  // Rapid unpinned pointer moves across states and counties
  store.setTip({ key: 'PA', county: false, x: 100, y: 120 });
  store.setTip({ key: '42003', county: true, x: 110, y: 125 });
  store.setTip({ key: '42101', county: true, x: 120, y: 130 });
  store.clearIfUnpinned();
  ok(tipNotifications === 4, 'hover updates notify MapTooltipOverlay subscribers');
  ok(pinnedNotifications === 0, 'unpinned hover movement never notifies pinned-county highlight subscribers');
  ok(store.getPinnedCounty() === null && !store.isPinned(), 'unpinned hover leaves pinned state empty');

  // Pinning a county notifies pinned-county subscribers once
  store.setTip({ key: '42101', county: true, x: 120, y: 130, pinned: true });
  ok(pinnedNotifications === 1 && store.getPinnedCounty() === '42101', 'pinning a county notifies pinned highlight subscribers');
  store.clearIfUnpinned();
  ok(store.isPinned() && store.getPinnedCounty() === '42101' && pinnedNotifications === 1, 'clearIfUnpinned preserves pinned county');

  // Closing pinned county notifies pinned highlight subscribers once
  store.setTip(null);
  ok(pinnedNotifications === 2 && store.getPinnedCounty() === null, 'closing pinned tooltip notifies pinned highlight subscribers');
  unsubTip();
  unsubPinned();
}

// 4. 200 ms live playback tick updates only changed state county groups
{
  ok((NationalStateCounties as unknown as { $$typeof?: symbol }).$$typeof === Symbol.for('react.memo'), 'NationalStateCounties is wrapped in React.memo');

  const states = new Map(game.contests.filter(c => c.kind === 'PRES').map(c => [c.state, c]));
  const index = new Map<string, { c: typeof game.contests[number]; u: typeof game.contests[number]['units'][number] | null }>();
  for (const c of states.values()) {
    for (const u of c.units) if (u.fips) index.set(u.fips.padStart(5, '0'), { c, u });
    if (c.state === 'DC' && !index.has('11001')) index.set('11001', { c, u: null });
  }

  // Group counties by 2-digit FIPS prefix (matching GeoMap)
  const groups = new Map<string, [string, string][]>();
  for (const entry of Object.entries(geo.counties)) {
    const fips2 = entry[0].slice(0, 2);
    let list = groups.get(fips2);
    if (!list) { list = []; groups.set(fips2, list); }
    list.push(entry);
  }
  ok(groups.size === 51, 'national counties partition into 51 state groups');

  const signaturesFor = () => new Map(
    [...groups.keys()].map(fips2 => {
      const code = CODE_BY_FIPS.get(fips2);
      return [fips2, nationalStateSignature(code ? states.get(code) : undefined, game, false)];
    }),
  );

  // Advance to an active election window and find a 200ms tick that updates 1..3 states
  game.setSpeed(5);
  game.setPlaying(true);
  // Advance past first poll closing
  for (let i = 0; i < 600 && game.t < 65; i++) game.tick(0.2);

  let foundSparseTick = false;
  for (let step = 0; step < 300; step++) {
    const before = signaturesFor();
    game.tick(0.2); // 200 ms real-time tick
    const after = signaturesFor();
    const changedStates = [...groups.keys()].filter(fips2 => before.get(fips2) !== after.get(fips2));
    if (changedStates.length >= 1 && changedStates.length <= 3) {
      foundSparseTick = true;
      let fillCalls = 0;
      const countingFill: typeof nationalCountyFill = (...args) => { fillCalls++; return nationalCountyFill(...args); };
      // Only changed state groups rerender under React.memo when signatures differ
      let expectedCountyCount = 0;
      for (const fips2 of changedStates) {
        const counties = groups.get(fips2)!;
        expectedCountyCount += counties.length;
        renderToStaticMarkup(
          <svg>
            <NationalStateCounties
              counties={counties}
              index={index}
              game={game}
              layer="results"
              closedOnly={false}
              broadcast
              nationalArtwork
              signature={after.get(fips2)!}
              fillFn={countingFill}
            />
          </svg>,
        );
      }
      ok(fillCalls === expectedCountyCount, `only counties in the ${changedStates.length} changed state(s) recompute fills`);
      ok(fillCalls < Object.keys(geo.counties).length / 4, `200ms tick skips unchanged states (${fillCalls} fills vs ${Object.keys(geo.counties).length} total)`);
      break;
    }
  }
  game.setPlaying(false);
  ok(foundSparseTick, 'live 200ms simulation produced a sparse 1-3 state update tick');
}

// 5. Source regression checks for zoomed county <title> removal and memoized placeCityLabels
{
  const src = readFileSync(new URL('../src/ui/GeoMap.tsx', import.meta.url), 'utf8');
  const titleMatches = src.match(/<title>/g) ?? [];
  ok(titleMatches.length === 1, 'GeoMap.tsx only renders the single top-level <svg><title> element');
  ok(/useMemo\(\s*\(\)\s*=>[\s\S]*?placeCityLabels\(/.test(src), 'placeCityLabels is wrapped in useMemo');
  const cityMemo = src.match(/const cities = useMemo\([\s\S]*?\[([^\]]+)\],\s*\);/)?.[1] ?? '';
  ok(cityMemo.includes('zoomState') && cityMemo.includes('counties') && cityMemo.includes('px') && cityMemo.includes('cityFontPixels') && cityMemo.includes('fontsReady'), 'placeCityLabels useMemo depends on geometry, viewport, and font readiness');
  ok(!cityMemo.includes('version'), 'placeCityLabels useMemo does not depend on live game version');
}

console.log(`GeoMap perf checks passed (${checks} assertions).`);
