import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { ScenarioLine } from '../src/ui/BroadcasterNightSettings';
import { createElement } from 'react';
import { nightUrl, parseNightQuery, settingsFromGame } from '../src/ui/broadcaster-night';

const game = new Game(generateScenario({ seed: 'NIGHT-TEST', network: 'Station', assist: 'analyst', modes: { pres: true, sen: false, gov: true, hou: false }, observer: { reckless: true, station: { name: 'Desk', color: '#aabbcc' } } }));
const built = nightUrl({ seed: 'lower', station: 'News', color: '#aabbcc', chambers: { pres: true, sen: false, gov: true, hou: false }, reckless: true }, '/');
const parsed = parseNightQuery(built.url.split('?')[1]!);
if (built.seed !== 'LOWER' || parsed.seed !== 'LOWER' || parsed.color !== 'aabbcc' || parsed.station !== 'News' || parsed.chambers.pres !== true || parsed.chambers.sen !== false || parsed.chambers.gov !== true || parsed.chambers.hou !== false || !parsed.reckless) throw new Error('night URL did not round trip');
const random = nightUrl({ seed: '', chambers: { pres: true, sen: false, gov: false, hou: false } }, '/');
if (!/^[A-Z2-9]{6}$/.test(random.seed) || !random.url.includes(`broadcaster=${random.seed}`)) throw new Error('blank seed did not make a random seed');
const fromGame = settingsFromGame(game);
if (fromGame.seed !== 'NIGHT-TEST' || fromGame.color !== 'aabbcc' || !fromGame.chambers.pres || fromGame.chambers.sen || !fromGame.reckless) throw new Error('game settings were not read');
if (!renderToStaticMarkup(createElement(ScenarioLine, { game })).includes('NIGHT-TEST')) throw new Error('scenario line omitted seed');
if (!nightUrl(fromGame, '/', 'mixedCase').url.includes('broadcaster=mixedCase')) throw new Error('copying a link must preserve the exact current seed');
console.log('broadcaster night tests passed (5 checks)');
