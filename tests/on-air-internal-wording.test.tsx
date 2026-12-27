import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { SOLO_GENERATION_VERSION } from '../src/ui/lab';
import { BoardGraphic } from '../src/ui/BroadcastBoards';
import { BroadcastRail } from '../src/ui/BroadcastRail';
import { boardData, preShowSummaryEvent } from '../src/ui/broadcast-graphics';
import type { BoardKind } from '../src/ui/broadcast-graphics-types';
import { crawlItems } from '../src/ui/observer-ticker';
import { stepClock } from '../src/ui/broadcaster-clock';
import { makeOnAir } from '../src/ui/broadcaster-onair';
import { updateDeskMarks } from '../src/ui/desk-marks';

// Nothing a viewer sees may carry control-room state: who flagged a race, what the desk or model thinks, or a call
// that has not aired.
const INTERNAL = /\bYOU\b|>DESK<|\bby you\b|\byour\b|the desk|desk (call|flag)|not aired|unaired|almost ready|leaning|\bLEANS\b|\bmodel\b|confidence|close race|long haul|projected flip|looks off|\bpress\b|\bclick\b/i;

const game = new Game(generateScenario({ seed: 'DEMO-1', network: 'Decision Desk', assist: 'analyst', playMode: 'live',
  modes: { pres: true, sen: true, gov: true, hou: true }, observer: {}, generationVersion: SOLO_GENERATION_VERSION, houseGeographyVersion: 2 } as Parameters<typeof generateScenario>[0]));
const air = makeOnAir(game);
game.setSpeed(7); game.setPlaying(true);
const held = () => game.contests.filter(c => c.kind !== 'HOU' && game.deskCallFor(c.id));
for (let frame = 0; frame < 100_000 && held().length < 8 && !game.isFinished(); frame++) stepClock(game, 0.25, { holdAt: null, stopAt: null });
assert.ok(held().length > 0, 'the desk is holding calls that have not aired');

const ids = held().map(c => c.id);
const station = { name: 'Decision Desk', color: '#1366d6' };
const KINDS: BoardKind[] = ['asWeStand', 'presPath', 'housePath', 'pickups', 'closest', 'stillCounting', 'comingUp', 'justClosed', 'topOfHour', 'watchlist', 'countyVote', 'voteType', 'swingCounties', 'swingStates', 'polls', 'voterMood', 'stateRoundup'];
const closeT = game.contests.find(c => c.id === ids[0])!.closeT;

function picture(source: Game, onAir: Game) {
  const boards = KINDS.map(kind => renderToStaticMarkup(createElement(BoardGraphic, {
    board: boardData(kind, source, onAir, { contestId: ids[0], watchlist: ids.slice(0, 2), deskWatch: ids, closeT }), station, year: 2028, bars: true,
  })));
  const rails = ids.map(contestId => renderToStaticMarkup(createElement(BroadcastRail, {
    game: onAir, lt: { kind: 'race', contestId }, shot: { kind: 'race', contestId }, primarySeason: false,
    station: station.name, headline: null, crawlAuto: true, crawlLines: [], still: true,
  })));
  return [...boards, ...rails, crawlItems(onAir, station.name, 99).map(item => item.text).join('\n')];
}

const withCalls = picture(game, air.game);
withCalls.forEach((html, i) => assert.doesNotMatch(html, INTERNAL, `on-air picture ${KINDS[i] ?? i} has no internal wording`));

// The same night with the desk's held calls removed must look identical on air.
const without = Object.assign(Object.create(Object.getPrototypeOf(game)) as Game, game, { deskCallFor: () => null, calls: new Map() });
picture(without, makeOnAir(without).game).forEach((html, i) => assert.equal(withCalls[i], html, `a held call does not change ${KINDS[i] ?? `picture ${i}`}`));

// The opening summary card can go to air too.
assert.doesNotMatch(preShowSummaryEvent(game, ids).headline, INTERNAL, 'the opening summary card has no internal wording');

// A desk call must not drop a watched race off the on-air watch board.
const marked = { [ids[0]!]: { close: 1 } };
assert.deepEqual(updateDeskMarks(marked, game, id => air.isAired(id))[ids[0]!], marked[ids[0]!], 'a held call keeps the race watched');
console.log('on-air internal wording: ok');
