import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { HOUSE_DISTRICTS_PER_PAGE, HouseGraphic, houseDistrictPage, houseDistrictPageCount } from '../src/ui/HouseGraphic';
import { Ctx, type UiCtx } from '../src/ui/store';

const game = new Game(generateScenario({ seed: 'HOUSE-GRAPHIC-VIEWS', modes: { pres: true, sen: true, hou: true }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10 } as never));
const ui = { mp: null, game, selected: null, select: () => {}, view: 'house', setView: () => {}, openReport: () => {}, openSaves: () => {}, inspectRace: () => {} } as unknown as UiCtx;
const render = (graphic: React.ReactNode) => renderToStaticMarkup(<Ctx.Provider value={ui}>{graphic}</Ctx.Provider>);
const national = render(<HouseGraphic game={game}/>);
assert.match(national, /National view/);
assert.match(national, /Semicircle/);
assert.match(national, /Map/);
assert.match(national, /Tiles/);
const stateCode = game.contests.find(race => race.kind === 'HOU')!.state;
const state = render(<HouseGraphic game={game} initialView="state" initialState={stateCode}/>);
assert.match(state, /State view/);
assert.match(state, /districts/i);
const districtRace = game.contests.find(race => race.kind === 'HOU')!;
const district = render(<HouseGraphic game={game} initialView="district" initialState={districtRace.state} initialDistrictId={districtRace.id}/>);
assert.match(district, new RegExp(`${districtRace.label} · HOUSE`));
assert.match(district, /Analyze &amp; call/);
assert.equal(houseDistrictPageCount(1), 1, 'one district uses one page');
assert.equal(houseDistrictPageCount(52), 5, '52 districts use five pages');
assert.equal(houseDistrictPage(Array.from({ length: 52 }, (_, index) => index), 4).length, 4, 'the last 52-district page contains the remaining four districts');
assert.equal(houseDistrictPage(Array.from({ length: 52 }, (_, index) => index), 0).length, HOUSE_DISTRICTS_PER_PAGE, 'each full page contains twelve districts');
console.log('shared House graphics: national, state and district views passed');

