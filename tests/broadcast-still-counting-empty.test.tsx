// Still counting, empty states (#97 review). Before any votes are counted, the board must not say nothing is left.
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoardGraphic } from '../src/ui/BroadcastBoards';
import type { BoardData } from '../src/ui/broadcast-graphics-types';

let checks = 0;
const renders = (board: BoardData) => renderToStaticMarkup(<BoardGraphic board={board} station={{ name: 'Harbor Eleven', color: '#0066aa', accent: '#f2df16' }} year={2028} />);

const none = renders({ kind: 'stillCounting', data: { nationalPctIn: 0, rows: [] } });
checks++; assert.ok(none.includes('NO VOTES COUNTED YET'), 'before any votes, the board says no votes are counted yet');
checks++; assert.ok(!none.includes('NOTHING LEFT THAT COULD CHANGE THE PICTURE'), 'before any votes, the board does not say nothing is left');

const done = renders({ kind: 'stillCounting', data: { nationalPctIn: 0.9, rows: [] } });
checks++; assert.ok(done.includes('NOTHING LEFT THAT COULD CHANGE THE PICTURE'), 'once votes are counted and nothing is left, the board says so');

console.log(`still counting empty states: ${checks} checks passed`);
