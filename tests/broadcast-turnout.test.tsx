import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { boardData, hasBoardContent, turnoutData } from '../src/ui/broadcast-graphics';
import { BoardGraphic } from '../src/ui/BroadcastBoards';

// The turnout tracker (#19): percent reported and turnout against expected, with unavailable kept apart from zero.
let checks = 0;
const same = (value: unknown, expected: unknown, message: string) => { checks++; assert.deepEqual(value, expected, message); };
const unit = (expected: number, total: number, done: boolean) => ({ expected, total, done: done ? 1 : 0, batches: [{}] });
const contest = (state: string, kind: string, units: ReturnType<typeof unit>[], extra: object = {}) => ({
  id: state + kind, state, stateName: state, kind, closeT: 10, pctIn: 0.5, total: units.reduce((n, u) => n + u.total, 0),
  cands: [{ party: 'D' }, { party: 'R' }], units, ...extra,
});
const view = (contests: unknown[]) => ({ t: 100, contests }) as never;

const early = view([contest('OH', 'PRES', [unit(1000, 0, false)], { closeT: 200 })]);
same(hasBoardContent(boardData('turnout', early, early)), false, 'nothing before polls close');

const data = turnoutData(view([
  contest('OH', 'PRES', [unit(1000, 1100, true), unit(1000, 0, false)]),
  contest('OH', 'HOU', [unit(400, 300, true)]),
  contest('IN', 'SEN', [unit(500, 0, false)]),
]));
same(data.rows.map(row => row.state), ['OH', 'IN'], 'largest expected turnout first');
same([data.rows[0]!.expected, data.rows[0]!.reported], [2000, 1100], 'races sharing voters count once');
same(Math.round(data.rows[0]!.pace! * 100), 10, 'finished areas compare with their own expectation');
same([data.rows[1]!.reported, data.rows[1]!.pace], [0, null], 'no votes is zero; no finished area is unavailable');

// One statewide race can report before another with the same voters: the one furthest along speaks for them.
const uneven = turnoutData(view([contest('KY', 'SEN', [unit(1000, 0, false)], { pctIn: 0 }), contest('KY', 'PRES', [unit(900, 90, false)], { pctIn: 0.1 })]));
same([uneven.rows[0]!.reported, uneven.rows[0]!.pctIn], [90, 0.1], 'an unreported Senate race does not zero the state');

const primary = (party: string) => contest('NH', 'PRES', [unit(100, 50, false)], { id: party, primary: {}, cands: [{ party }] });
same(turnoutData(view([primary('D'), primary('R')])).rows[0]!.expected, 200, 'each party primary has its own voters');

const markup = renderToStaticMarkup(<BoardGraphic board={{ kind: 'turnout', data }} station={{ name: 'Harbor Eleven', color: '#0066aa', accent: '#f2df16' }} year={2028} />);
for (const text of ['Turnout tracker', '10% ABOVE', '1,100', '—']) { checks++; assert.ok(markup.includes(text), text); }
console.log(`turnout tracker: ${checks} checks passed`);
