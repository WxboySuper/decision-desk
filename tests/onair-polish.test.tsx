import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoardGraphic } from '../src/ui/BroadcastBoards';

// On-air polish: a quiet board fills the picture instead of framing an empty box, closing lists
// are sized by how many states they hold, and state names are never cut off.
const station = { name: 'Test', color: '#c8102e' };
const html = (board: unknown) => renderToStaticMarkup(<BoardGraphic board={board as never} station={station} year={2028} page={0} bars />);

const hour = html({ kind: 'topOfHour', data: { fromT: 0, toT: 60, calls: [], pickups: [], chambers: [], next: null } });
assert.ok(hour.includes('bb-hour-quiet'), 'an hour with no calls uses the quiet layout');

const pickups = html({ kind: 'pickups', data: { rows: [], net: {} } });
assert.ok(pickups.includes('bb-pickups-quiet'), 'no flips uses the quiet layout');

const state = (code: string) => ({ state: code, stateName: code, ev: 3, houseSeats: 1, races: [] });
const closed = html({ kind: 'justClosed', data: { closeT: 0, totalEv: 6, senateSeats: 0, governorRaces: 0, projectedAtClose: 0, states: [state('NC'), state('SC')] } });
assert.ok(/bb-closing-list[^>]*data-count="2"/.test(closed), 'the closing list carries its state count');

const main = readFileSync('src/main.tsx', 'utf8');
assert.ok(main.indexOf("'./ui/onair-polish.css'") > main.indexOf("'./ui/onair-cards.css'"), 'the polish sheet loads last of the on-air skins');
const css = readFileSync('src/ui/onair-polish.css', 'utf8');
assert.ok(/\.bb-closing-list article > strong[^}]*text-overflow:\s*clip/.test(css), 'state names are not truncated');
console.log('onair polish: ok');
