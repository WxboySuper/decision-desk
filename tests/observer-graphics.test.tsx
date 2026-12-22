import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { NightEvent } from '../src/ui/broadcast-graphics-types';
import { ObserverDesk } from '../src/ui/ObserverDesk';
import { emptyObserverEventCuration, emptyObserverBoardRotation, observerEventItems, pickObserverBoard, orderBurst, type ObserverDirectorItem } from '../src/ui/observer-director';

import { SOLO_GENERATION_VERSION } from '../src/ui/lab';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const game = new Game(generateScenario({ seed: 'OBS-GRAPHICS', network: 'x', modes: { pres: true, sen: true, gov: true, hou: true }, assist: 'analyst', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } }));
const kinds = new Map(game.contests.map(contest => [contest.id, contest.kind]));
const event = (id: string, kind: NightEvent['kind'], t = 50, contestId?: string, chamber?: NightEvent['chamber']): NightEvent => ({ id, kind, t, headline: id, detail: id, contestId, chamber });

const curation = observerEventItems([
  event('control', 'control', 20, undefined, 'SEN'),
  event('milestone', 'milestone'),
  event('split', 'splitTicket'),
  event('pres-flip', 'flip', 20, game.contests.find(c => c.kind === 'PRES')!.id),
  event('house-1', 'flip', 20, game.contests.find(c => c.kind === 'HOU')!.id),
  event('house-2', 'flip', 21, game.contests.filter(c => c.kind === 'HOU')[1].id),
  event('sen-lead', 'leadChange', 22, game.contests.find(c => c.kind === 'SEN')!.id),
  event('house-upset', 'upset', 23, game.contests.find(c => c.kind === 'HOU')!.id),
  event('vote-drop', 'voteDrop', 24, game.contests.find(c => c.kind === 'PRES')!.id),
], { ...emptyObserverEventCuration(), contestKinds: kinds });
ok(curation.items.map(item => item.id).join() === 'control,milestone,split,pres-flip,house-1,sen-lead', 'curation keeps all controls, milestones, split tickets and key-office events while skipping House upset and vote-drop cards');
ok(curation.state.lastHouseFlipT === 20, 'curation remembers the accepted House pickup time');
const laterHouse = observerEventItems([
  event('house-too-soon', 'flip', 29, game.contests.find(c => c.kind === 'HOU')!.id),
  event('house-ready', 'flip', 30, game.contests.find(c => c.kind === 'HOU')!.id),
], { ...curation.state, contestKinds: kinds });
ok(laterHouse.items.map(item => item.id).join() === 'house-ready', 'House pickup cards are limited to one per ten sim minutes');
const burst: ObserverDirectorItem[] = [
  { id: 'call', kind: 'call', contestId: 'x', cand: 0, tier: 'SEN', first: false },
  { id: 'event', kind: 'event', event: event('event', 'flip', 1, 'x', 'SEN'), tier: 'SEN' },
];
ok(orderBurst(burst).map(item => item.id).join() === 'call,event', 'event cards follow calls within the same tier and burst');

const beforeClose = pickObserverBoard(game, emptyObserverBoardRotation());
ok(beforeClose.kind === null, 'board rotation waits until polls have begun closing');
game.t = 0;
const earlyBoards: string[] = [];
let rotation = emptyObserverBoardRotation();
for (let i = 0; i < 8; i++) {
  const picked = pickObserverBoard(game, rotation);
  rotation = picked.state;
  if (picked.kind) earlyBoards.push(picked.kind);
}
ok(earlyBoards.includes('comingUp'), 'coming-up board is available before the last closing');
ok(earlyBoards.includes('topOfHour'), 'top-of-hour board is available in the first ten minutes');
game.t = 15;
const laterBoards: string[] = [];
rotation = emptyObserverBoardRotation();
for (let i = 0; i < 6; i++) {
  const picked = pickObserverBoard(game, rotation);
  rotation = picked.state;
  if (picked.kind) laterBoards.push(picked.kind);
}
ok(!laterBoards.includes('topOfHour'), 'top-of-hour board is unavailable after the first ten minutes');
game.t = Math.max(...game.contests.map(contest => contest.closeT));
rotation = emptyObserverBoardRotation();
let lateBoard;
for (let i = 0; i < 6; i++) {
  lateBoard = pickObserverBoard(game, rotation);
  rotation = lateBoard.state;
}
ok(lateBoard?.kind !== 'comingUp', 'coming-up board is unavailable at the last closing');

const demo = new Game(generateScenario({ seed: 'DEMO-1', network: 'Decision Desk', assist: 'analyst', playMode: 'live',
  modes: { pres: true, sen: true, gov: true, hou: true }, observer: {}, generationVersion: SOLO_GENERATION_VERSION, houseGeographyVersion: 2 }));
let closingRotation = emptyObserverBoardRotation();
for (const closeT of [...new Set(demo.contests.map(c => c.closeT))].sort((a,b) => a - b)) {
  demo.t = closeT;
  const first = pickObserverBoard(demo, closingRotation);
  ok(first.kind === 'justClosed', `the observer shows just-closed on the first beat at ${closeT}`);
  const next = pickObserverBoard(demo, first.state);
  ok(next.kind !== 'justClosed', 'the observer resumes rotating after the closing board');
  closingRotation = next.state;
}

const markup = renderToStaticMarkup(<ObserverDesk game={game} onNew={() => {}} />);
ok(markup.includes('Harbor Eleven') && markup.includes('observer-ticker'), 'observer desk still renders with its station bug and ticker');
console.log(`observer graphics tests passed (${checks} checks)`);
