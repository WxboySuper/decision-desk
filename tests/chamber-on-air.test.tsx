import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { Broadcast } from '../src/ui/Broadcast';
import { ChamberGraphic } from '../src/ui/ChamberGraphic';
import { GovernorGraphic } from '../src/ui/GovernorGraphic';
import { Ctx, type UiCtx } from '../src/ui/store';

// The chamber pictures on air (clean) must show no desk controls and no desk hints:
// no Semicircle/Map switch, no Labels or Map/Totals switch, no Review button, no "Select a seat" hint.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const game = new Game(generateScenario({
  seed: 'CHAMBER-ON-AIR', modes: { pres: true, sen: true, hou: true, gov: true }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
} as never));
const ui = { mp: null, game, selected: null, select: () => {}, view: 'senate', setView: () => {}, openReport: () => {}, openSaves: () => {} } as unknown as UiCtx;
const render = (node: unknown) => renderToStaticMarkup(<Ctx.Provider value={ui}>{node as never}</Ctx.Provider>);

const senate = render(<ChamberGraphic game={game} kind="SEN" clean />);
ok(!senate.includes('Semicircle'), 'on air the Senate picture has no Semicircle switch');
ok(!senate.includes('>Map<'), 'on air the Senate picture has no Map switch');
ok(!senate.includes('Select a seat'), 'on air the House picture shows no "Select a seat" hint');
const house = render(<ChamberGraphic game={game} kind="HOU" clean />);
ok(!house.includes('Select a seat'), 'on air the House picture shows no "Select a seat" hint');
ok(!house.includes('Semicircle'), 'on air the House picture has no Semicircle switch');

const governors = render(<GovernorGraphic game={game} clean />);
ok(!governors.includes('<button'), 'on air the governors picture renders no buttons');

const presBoard = render(<Broadcast game={game} clean />);
ok(!presBoard.includes('>Map<') && !presBoard.includes('>Totals<'), 'on air the president picture has no Map/Totals switch');
ok(!presBoard.includes('>Labels<'), 'on air the president picture has no Labels switch');
const houseBoard = render(<Ctx.Provider value={{ ...ui, view: 'house' } as UiCtx}><Broadcast game={game} clean /></Ctx.Provider>);
ok(houseBoard.includes('ROAD TO 218'), 'the on-air House balance names the 218-seat control target');
ok(houseBoard.includes('>435<'), 'the on-air House balance shows the full seat count');

console.log(`chamber on-air controls: ${checks} checks passed`);
