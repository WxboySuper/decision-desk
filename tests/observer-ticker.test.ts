import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { crawlItems, tickerForEvent } from '../src/ui/observer-ticker';

function makeGame(seed: string, reckless = false) {
  const scenario = generateScenario({
    seed,
    network: 'Observer',
    assist: 'analyst',
    modes: { pres: true, sen: true, hou: true, gov: true },
    observer: { reckless },
  });
  return new Game(scenario);
}

const game = makeGame('OBSERVER-TICKER-EVENTS', true);
game.finishAll();
const events = game.observerEvents(0).events;
assert.ok(events.length > 0, 'observer night has events');
for (const event of events) {
  if (event.kind === 'pollsCountdown') { assert.equal(tickerForEvent(game, event, 'Northstar'), null, 'the countdown has its own graphic, not a ticker line'); continue; }
  const item = tickerForEvent(game, event, 'Northstar');
  assert.ok(item, `${event.kind} event creates a ticker item`);
  assert.equal(item.id, event.id);
  if (event.kind === 'deskCall') {
    assert.match(item.text, /Northstar PROJECTS:/);
    assert.match(item.text, /wins/);
    if (event.first) assert.match(item.text, /first to call/);
  } else if (event.kind === 'deskRetraction') {
    assert.match(item.text, /Northstar RETRACTS/);
  } else if (event.kind === 'pollsClosing') {
    assert.match(item.text, /POLLS CLOSED:.* at /);
  } else if (event.kind === 'rivalCall') {
    assert.match(item.text, /also projects/);
  } else {
    assert.match(item.text, /TOO CLOSE TO CALL/);
  }
}
assert.equal(tickerForEvent(game, { id: 'missing', t: 1, kind: 'raceTooClose', contestId: 'missing', tier: 'PRES' }, 'Northstar'), null);

const beforeClose = makeGame('OBSERVER-TICKER-CRAWL');
const earlyCrawl = crawlItems(beforeClose, 'Northstar');
assert.ok(earlyCrawl.length > 0);
assert.ok(earlyCrawl.every(item => item.kind === 'balance' || item.kind === 'status'));
assert.ok(earlyCrawl.some(item => item.kind === 'status' && item.text.startsWith('NEXT POLLS CLOSE:')));

const midNight = makeGame('OBSERVER-TICKER-CRAWL');
for (let guard = 0; midNight.t < 240 && guard < 500; guard++) midNight.jumpTo(240);
const crawl = crawlItems(midNight, 'Northstar');
const closeItems = crawl.filter(item => item.kind === 'close-race');
assert.ok(closeItems.length > 0, 'mid-night crawl includes reported close races');
assert.ok(closeItems.length <= 5, 'crawl caps close races at five');
for (const item of closeItems) {
  const percents = [...item.text.matchAll(/\b(\d+)%/g)].map(match => Number(match[1]));
  assert.equal(percents.length, 3);
  assert.ok(percents[0] + percents[1] <= 100, 'candidate shares use reported votes and sum to at most 100%');
  assert.ok(percents[2] >= 0 && percents[2] <= 100, 'reported percentage is sane');
}
assert.ok(crawlItems(midNight, 'Northstar', 3).length <= 3, 'limit is respected');
assert.deepEqual(crawlItems(makeGame('OBSERVER-TICKER-CRAWL'), 'Northstar'), crawlItems(makeGame('OBSERVER-TICKER-CRAWL'), 'Northstar'), 'identical games produce identical crawl data');

console.log('observer ticker tests passed');
