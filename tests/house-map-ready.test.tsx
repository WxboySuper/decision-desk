import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { HouseDistrictMap, loadDistricts } from '../src/ui/HouseDistrictMap';

// Once the geography has been fetched, the map is in the very first frame: no "Loading districts" on air.
globalThis.fetch = (async () => new Response(readFileSync('public/broadcast/house-districts-119.json'))) as typeof fetch;
const game = new Game(generateScenario({ seed: 'HOUSE-CALL-MAP', network: 'Test Desk', modes: { pres: false, sen: false, hou: true }, assist: 'rookie', playMode: 'turn', turnMinutes: 5 }));
const races = game.contests.filter(race => race.kind === 'HOU' && race.state === 'KY');
await loadDistricts();
const html = renderToStaticMarkup(<HouseDistrictMap game={game} state="KY" stateName="Kentucky" races={races} selectedDistrictId={races[0]!.id} onSelect={() => {}} onBack={() => {}} clean />);
if (html.includes('Loading Kentucky') || !html.includes('<path')) throw new Error(`map not ready in the first frame: ${html.slice(0, 200)}`);
console.log('house map ready: passed');
