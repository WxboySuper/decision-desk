import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { CallPanel } from '../src/ui/RaceDetail';
import { Ctx, type MpCtx } from '../src/ui/store';
import { activeCall } from '../src/ui/common';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'DECISION-DOCK-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst' }));
const render = (contest: (typeof game.contests)[number], mp: MpCtx | null = null) => renderToStaticMarkup(
  <Ctx.Provider value={{ game, mp, selected: contest.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><CallPanel game={game} c={contest} /></Ctx.Provider>);

const early = game.contests.find(c => game.t < c.closeT)!;
ok(!render(early).includes('callbtn'), 'no call buttons before polls close');
for (let guard = 0; guard < 400 && !game.contests.some(c => game.t >= c.closeT && c.total > 0 && !activeCall(game, c)); guard++) game.stepNextBatch();
const race = game.contests.find(c => game.t >= c.closeT && c.total > 0 && !activeCall(game, c))!;
ok(render(race).includes('callbtn') && render(race).includes('too close to call'), 'an open race offers calls and too close');

const staged: MpCtx = { staged: new Map([[race.id, 0]]), locked: false, stage: noop, unstage: noop } as unknown as MpCtx;
ok(render(race, staged).includes('revealed when everyone locks in') && !render(race, staged).includes('Your call:'), 'a multiplayer call stays staged and private');
ok(render(race, { spectating: true, staged: new Map() } as unknown as MpCtx) === '', 'spectators get no call controls');

ok(game.call(race.id, 0).ok, 'the call is accepted');
ok(render(race).includes('Your call:') && render(race).includes('Retract call'), 'a called race shows the call and retract');

// A call made when the counted share was above zero but under half a percent must not read "0% in".
game.calls.get(race.id)!.pctIn = 0.002;
ok(render(race).includes('&lt;1% in') && !/[ ,]0% in/.test(render(race)), 'a call made under 1% counted reads <1% in, not 0% in');

game.scenario.observer = {} as never;
ok(render(race) === '', 'observer nights get no call controls');

console.log(`decision dock: passed (${checks} checks)`);
