import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { boardData, hasBoardContent, rivalCallsData } from '../src/ui/broadcast-graphics';
import { BoardGraphic } from '../src/ui/BroadcastBoards';

// The rival call board (#21): each network's calls with times, and a speed comparison only where both picked the same winner.
let checks = 0;
const same = (value: unknown, expected: unknown, message: string) => { checks++; assert.deepEqual(value, expected, message); };
const station = { name: 'Harbor Eleven', color: '#0066aa', accent: '#f2df16' };
const cands = [{ name: 'Ann Able', last: 'Able', party: 'D' }, { name: 'Ben Baker', last: 'Baker', party: 'R' }];
const contest = (id: string, rivalCalls: unknown[]) => ({ id, kind: 'SEN', title: id, label: 'Senate', state: id, stateName: id, cands, rivalCalls });
const view = (contests: unknown[], calls: [string, unknown][] = []) => ({
  t: 100, contests, calls: new Map(calls), scenario: { rivals: [{ name: 'Beacon News' }, { name: 'Liberty Net' }] },
}) as never;

const empty = view([contest('OH', [null, null])]);
same(hasBoardContent(boardData('rivalCalls', empty, empty)), false, 'no rival calls, nothing to air');

const night = view([
  contest('OH', [{ t: 40, cand: 0 }, { t: 70, cand: 1 }]),
  contest('IN', [{ t: 90, cand: 1 }, { t: 500, cand: 1 }]),
  contest('GA', [{ t: 30, cand: 0 }, null]),
], [['OH', { cand: 0, t: 45, verdict: 'pending' }], ['GA', { cand: 0, t: 20, verdict: 'retracted' }]]);
const data = rivalCallsData(night, new Map([['OH', 50]]));
same(data.rows.map(row => row.contestId), ['IN', 'OH', 'GA'], 'latest rival call first');
same(data.rows[1]!.ours, 50, 'our time is when the call aired');
same(data.rows[1]!.theirs, [{ t: 40 }, { t: 70, other: 'Baker' }], 'a different pick is named');
same(data.rows[0]!.theirs, [{ t: 90 }, null], 'calls in the future stay hidden');
same(data.rows[2]!.ours, null, 'a retracted call is not ours');
same(data.networks.map(n => [n.calls, n.ahead, n.behind]), [[3, 0, 1], [1, 0, 0]], 'speed counts only matching picks');

const markup = renderToStaticMarkup(<BoardGraphic board={{ kind: 'rivalCalls', data }} station={station} year={2028} />);
for (const text of ['Rival calls', 'Beacon News', 'Liberty Net', 'WE WERE FIRST 0 · THEY WERE FIRST 1', 'Our desk']) {
  checks++; assert.ok(markup.includes(text), text);
}
console.log(`rival call board: ${checks} checks passed`);
