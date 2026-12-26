import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Broadcast } from '../src/ui/Broadcast';
import { snapshotOnAir } from '../src/ui/broadcaster-onair';

import type React from 'react';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { PrimaryBroadcast } from '../src/ui/PrimaryBroadcast';
import { Ctx, type UiCtx } from '../src/ui/store';

// The single-race picture on air: fills its 16:9 frame at any size, and shows no map controls.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const game = CycleGame.start({
  seed: 'BCR-RACE-PICTURE', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
  modes: { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10,
}).primary;
const contest = game.contests.find(item => item.state === 'IA' && item.primary?.cycle?.party === 'D')!;
const ui = { mp: null, game, selected: null, select: () => {}, view: 'map', setView: () => {}, openReport: () => {}, openSaves: () => {} } as unknown as UiCtx;
const inUi = (element: React.ReactElement) => renderToStaticMarkup(<Ctx.Provider value={ui}>{element}</Ctx.Provider>);
ok(contest, 'the scenario has an Iowa Democratic race');

// On air: the frame is filled by the stage, and the map has no Whole US or zoom buttons.
{
  const markup = inUi(<PrimaryBroadcast game={game} contest={contest} stateZoom={contest.state} onAir />);
  ok(markup.includes('bc-clean'), 'on air the stage fills its frame instead of keeping its own aspect ratio');
  ok(!markup.includes('Whole US'), 'on air there is no Whole US control');
  ok(!markup.includes('mapzoom') && !markup.includes('mapreset'), 'on air there are no map zoom controls');
}

// The desk preview keeps its controls.
{
  const markup = inUi(<PrimaryBroadcast game={game} contest={contest} stateZoom={contest.state} />);
  ok(!markup.includes('bc-clean'), 'the desk preview keeps its own stage sizing');
}

game.t = contest.closeT + 2;
const race = (onAir: boolean) => inUi(<PrimaryBroadcast game={game} contest={contest} onAir={onAir}/>);
contest.drops = [{ t: game.t - 2, unit: 0, type: 0, votes: [3, 7] }];
ok(!race(true).includes('Updated'), 'no label before reported votes');
contest.total = 10;
contest.votes = contest.cands.map((_, i) => [3, 7][i] ?? 0);
contest.drops.push({ t: game.t + 1, unit: 0, type: 1, votes: [300, 0] });
for (const air of [false, true]) {
  const markup = race(air);
  ok(markup.includes('Updated 2 min ago') && markup.includes('10 votes') && markup.includes('favored ' + contest.cands[1].last), 'only reported votes in both pictures');
}
contest.drops.push({ t: game.t, unit: 0, type: 2, votes: [2, 2] });
ok(race(true).includes('Updated just now') && race(true).includes('tied'), 'a tied batch has no favorite');

const general = new Game(generateScenario({
  seed: 'DESK-OUT-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', playMode: 'live', generationVersion: 5, houseGeographyVersion: 2,
}));
for (let i = 0; i < 8000 && general.t < 300; i++) general.stepNextBatch();
const preview = snapshotOnAir(general);
general.t += 10;
for (const kind of ['PRES', 'PRES_CD', 'SEN', 'GOV', 'HOU']) {
  const c = preview.contests.find(item => item.kind === kind && item.total && item.drops?.length);
  assert.ok(c, kind);
  const last = c.drops!.at(-1)!;
  const age = Math.floor(preview.t - last.t);
  const expected = age ? `Updated ${age} min ago` : 'Updated just now';
  for (const clean of [true, false]) {
    const context = { ...ui, game: preview, selected: c.id };
    const html = renderToStaticMarkup(<Ctx.Provider value={context}><Broadcast game={preview} clean={clean}/></Ctx.Provider>);
    ok(html.includes(expected), kind + ' displays the picture clock');
  }
}

console.log(`broadcast race picture: ${checks} checks passed`);
