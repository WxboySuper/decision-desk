import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { CallGraphic } from '../src/ui/CallGraphic';
import { HouseCallDistricts, HouseCallProjection } from '../src/ui/HouseCallProjection';
import type { HouseDistrict } from '../src/ui/HouseDistrictMap';
import { partyColor } from '../src/ui/format';
import { Ctx } from '../src/ui/store';
import { getHouseResultsView, setHouseResultsView } from '../src/ui/house-results-view';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const values = new Map<string, string>();
const target = new EventTarget();
Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
} });
ok(getHouseResultsView() === 'map', 'House results default to the geographic map');
setHouseResultsView('tiles');
ok(getHouseResultsView() === 'tiles', 'an explicit tile preference is retained');
ok(values.get('decision-desk:house-results-view') === 'tiles', 'the switch is shared with other open windows');
setHouseResultsView('map');
ok(getHouseResultsView() === 'map', 'players can restore the map preference');
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: () => { throw new Error('Storage unavailable'); },
  setItem: () => { throw new Error('Storage unavailable'); },
} });
setHouseResultsView('tiles');
ok(getHouseResultsView() === 'tiles', 'blocked storage still allows a session preference');
setHouseResultsView('map');

const scenario = generateScenario({ seed: 'HOUSE-CALL-MAP', network: 'Test Desk', modes: { pres: false, sen: false, hou: true }, assist: 'rookie', playMode: 'turn', turnMinutes: 5 });
const race = scenario.contests.find(contest => contest.label === 'KY-05')!;
ok(race, 'fixture contains the reported Kentucky fifth district');
const game = new Game(scenario);
while (game.t < race.closeT + 30) game.endTurn();
ok(game.call(race.id, race.winner).ok, 'House call is accepted by the actual game');
const noop = () => {};
const markup = renderToStaticMarkup(<Ctx.Provider value={{ game, mp: null, selected: race.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><CallGraphic game={game} contestId={race.id} onContinue={noop}/></Ctx.Provider>);
ok(markup.includes('bc-map-results') && markup.includes('house-district-map'), 'the called House result mounts the shared district view');
ok(markup.includes('Loading Kentucky districts'), 'the map opens directly to the called state');
ok(!markup.includes('housegrid'), 'the default House result does not substitute the national tile grid');
ok(!markup.includes('aria-label="House results display"') && !markup.includes('house-call-view'), 'the House call artwork has no duplicate display switch');
ok(markup.includes('state-call-animation-layer') && markup.includes('state-call-art') && !markup.includes('data-house-call-art'), 'the accepted House call starts with its projection animation');
ok(markup.includes('Replay animation'), 'House calls can replay the projection');

const candidate = race.cands[0];
const results = { votes: [52, 43, 5], total: 100, pctIn: .5, expected: 200, remaining: 100 };
const renderProjection = (incumbentParty: typeof race.incumbentParty) => renderToStaticMarkup(
  <HouseCallProjection contest={{ ...race, incumbentParty }} candidate={candidate} candidateIndex={0} results={results} network="Test Desk" year={2028} onReady={noop}/>,
);
const pickup = renderProjection(race.cands[1].party);
ok(pickup.includes('class="house-call-seat-result">PICKUP<'), 'a different incumbent party gets a pickup chip');
ok(pickup.includes(`--state-call-party:${partyColor(candidate.party)}`) && pickup.includes('class="bc-portrait"') && !pickup.includes('Edit portrait'), 'the winner art uses the party color and a non-editable portrait');
ok(pickup.includes('52.0%') && pickup.includes('+9.0 pts'), 'the card uses the captured vote share and margin over the closest opponent');
ok(renderProjection(candidate.party).includes('class="house-call-seat-result">HOLD<'), 'the same incumbent party gets a hold chip');
ok(!renderProjection(null).includes('house-call-seat-result'), 'an open seat with no incumbent party has no chip');

const geometry = JSON.parse(readFileSync(new URL('../public/broadcast/house-districts-119.json', import.meta.url), 'utf8')) as { states: Record<string, HouseDistrict[]> };
const kentucky = renderToStaticMarkup(<HouseCallDistricts districts={geometry.states.KY} label={race.label}/>);
ok((kentucky.match(/data-house-call-district=/g) ?? []).length === geometry.states.KY.length, 'the overview draws every district in the state');
ok(kentucky.includes('data-house-camera="zoom"') && kentucky.includes(`data-house-call-district="${race.label}" class="house-call-seat"`), 'the map zooms and colors only the called district');
const vermont = renderToStaticMarkup(<HouseCallDistricts districts={geometry.states.VT} label="VT-01"/>);
ok(vermont.includes('data-house-camera="fixed"') && !vermont.includes('--house-call-zoom'), 'an at-large state keeps the statewide framing');
ok(vermont.includes('data-house-call-district="VT-01" class="house-call-seat"'), 'an at-large seat still gets the winner fill');
console.log(`House call results checks passed (${checks} assertions).`);
