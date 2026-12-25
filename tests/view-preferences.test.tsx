import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcastOutputView } from '../src/ui/BroadcastOutput';
import { buildBroadcastOutputFrame } from '../src/ui/broadcaster-output';
import { Broadcast } from '../src/ui/Broadcast';
import { Ctx, type MpCtx, type View } from '../src/ui/store';
import { DEFAULT_VIEW_PREFERENCES, getViewPreferences, readViewPreference, setViewPreference } from '../src/ui/view-preferences';

assert.deepEqual(getViewPreferences(), DEFAULT_VIEW_PREFERENCES);
assert.equal(readViewPreference('houseBroadcast', { getItem: () => 'tiles' }), 'map');
assert.equal(readViewPreference('presidential', { getItem: () => null }), 'map');
assert.equal(readViewPreference('houseResults', { getItem: () => 'tiles' }), 'tiles');
const values = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  setItem(key: string, value: string) { values.set(key, value); },
  getItem(key: string) { return values.get(key) ?? null; },
} });
const noop = () => {};
for (const observer of [undefined, {}]) {
  const game = new Game(generateScenario({
    seed: 'VIEW-MOUNT', network: 'Test', modes: { pres: true, sen: true, hou: true }, assist: 'analyst', observer,
  }));
  function mount(view: View, clean = false, mp: MpCtx | null = null) {
    return renderToStaticMarkup(<Ctx.Provider value={{ game, mp, view, selected: null, select: noop, setView: noop, openReport: noop, openSaves: noop }}>
      <Broadcast game={game} clean={clean}/>
    </Ctx.Provider>);
  }
  assert.match(mount('house'), /house-seats-map/);
  assert.match(mount('senate'), /chamber-map-surface/);
  setViewPreference('houseBroadcast', 'chamber');
  setViewPreference('senateBroadcast', 'chamber');
  setViewPreference('presidential', 'totals');
  assert.equal(values.get('decision-desk:presidential-view'), 'totals');
  for (const clean of [false, true]) {
    for (const mp of [null, { spectating: false } as MpCtx]) {
      assert.match(mount('house', clean, mp), /chamber-arch/);
      assert.match(mount('senate', clean, mp), /chamber-arch/);
      assert.match(mount('broadcast', clean, mp), /pres-totals-candidate/);
    }
  }
  if (observer) {
    const frame = buildBroadcastOutputFrame({
      sourceId: 'host-1',
      game,
      aired: [],
      station: game.scenario.observer!.station,
      primarySeason: false,
      primaryParties: [],
      nightOver: null,
      program: { kind: 'chamber', view: 'president' },
      programBoard: null,
      page: 0,
      stage: { phase: 'idle', kind: 'cut' },
      presented: null,
      leadIn: false,
      overlayHeld: false,
      lt: { kind: 'auto' },
      banners: [],
      crawlAuto: true,
      crawlLines: [],
      headline: null,
    });
    const output = renderToStaticMarkup(<BroadcastOutputView frame={frame} scenario={frame.scenario!}/>);
    assert.match(output, /pres-totals-candidate/);
    assert.doesNotMatch(output, /chamber-view-switch/);
  }
  setViewPreference('houseBroadcast', 'map');
  setViewPreference('senateBroadcast', 'map');
  setViewPreference('presidential', 'map');
}
Object.defineProperty(globalThis, 'localStorage', { value: { setItem() { throw Error('blocked'); } } });
setViewPreference('houseResults', 'tiles');
assert.equal(getViewPreferences().houseResults, 'tiles');
console.log('Broadcast preference mounts passed');
