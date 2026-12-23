import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { HouseSeatsMap } from '../src/ui/HouseSeatsMap';
import { Ctx, type UiCtx } from '../src/ui/store';

// Every map on air has no controls: no "Whole US", zoom or reset buttons, and no desk hints.
// GeoMap renders nothing in static markup (it waits for a measured size), so its controls are checked
// by audit: every GeoMap on an on-air path must receive hideControls. Screenshots cover the rendered result.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

// 1. Audit: each GeoMap on the program output carries hideControls.
const onAirFiles = ['src/ui/Broadcast.tsx', 'src/ui/ChamberGraphic.tsx', 'src/ui/GovernorGraphic.tsx', 'src/ui/PrimaryBroadcast.tsx'];
for (const file of onAirFiles) {
  const source = readFileSync(file, 'utf8');
  let at = source.indexOf('<GeoMap');
  let count = 0;
  while (at >= 0) {
    const end = source.indexOf('/>', at);
    const tag = source.slice(at, end);
    count++;
    ok(tag.includes('hideControls'), `${file}: the GeoMap at offset ${at} hides its controls on air`);
    at = source.indexOf('<GeoMap', at + 1);
  }
  ok(count > 0, `${file}: has a GeoMap to audit`);
}

// 2. House seats on air (the chamber map view): no Whole US button, no desk hint.
const game = new Game(generateScenario({
  seed: 'BCR-ON-AIR-CONTROLS', modes: { pres: true, sen: true, hou: true }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
} as never));
const ui = { mp: null, game, selected: null, select: () => {}, view: 'map', setView: () => {}, openReport: () => {}, openSaves: () => {} } as unknown as UiCtx;
const markup = renderToStaticMarkup(<Ctx.Provider value={ui}><HouseSeatsMap game={game} clean /></Ctx.Provider>);
ok(!markup.includes('Whole US'), 'on air the House seats map has no Whole US control');
ok(!markup.includes('Double-click'), 'on air the House seats map shows no desk hint');

console.log(`broadcast on-air controls: ${checks} checks passed`);
