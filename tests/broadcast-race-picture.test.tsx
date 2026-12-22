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
  ok(markup.includes('Whole US'), 'the desk preview keeps its Whole US control');
  ok(!markup.includes('bc-clean'), 'the desk preview keeps its own stage sizing');
}

console.log(`broadcast race picture: ${checks} checks passed`);
