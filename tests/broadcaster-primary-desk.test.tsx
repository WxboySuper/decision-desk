import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { CycleDesk } from '../src/ui/CycleDesk';
import { BroadcasterDesk } from '../src/ui/BroadcasterDesk';
import { defaultCycleOptions } from '../src/ui/CycleSetupFields';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

// The control room opens on a primary season: the delegate count is the picture, the clock is the primary calendar.
const setup = { seed: 'BCR-PRIMARY-DESK', cycle: defaultCycleOptions(), modes: { pres: true, sen: false, hou: false }, network: 'Cycle Desk', assist: 'analyst' as const, playMode: 'live' as const, turnMinutes: 10, observer: { producing: true } };
const cycle = CycleGame.start(setup);
const game = cycle.primary;
for (const view of ['director', 'prep', 'rail', 'graphics']) {
  const markup = renderToStaticMarkup(<BroadcasterDesk game={game} initialView={view as 'director'} noCrew onNew={noop}/>);
  ok(markup.includes('bcr-') && markup.includes('Delegate count'), `${view}: the control room shows the delegate count for a primary season`);
  ok(!markup.includes('NaN') && !markup.includes('undefined'), `${view}: nothing prints NaN or undefined`);
  if (view === 'graphics') ok(markup.includes('Delegate count') && !markup.includes('Senate balance'), 'primary graphics offer delegate boards instead of empty chamber boards');
}

// A cycle set up by a producer opens the control room for its primaries, not the watched broadcast.
const desk = renderToStaticMarkup(<CycleDesk cycle={cycle} onNew={noop} onLoadSave={noop} renderGeneral={() => null}/>);
ok(desk.includes('bcr-') && !desk.includes('observer-primary'), 'a producer cycle runs its primaries from the control room');

// A finished season offers the way on.
game.finishAll();
const finished = renderToStaticMarkup(<BroadcasterDesk game={game} noCrew onNew={noop} onFinished={{ label: 'On to the conventions →', run: noop }}/>);
ok(finished.includes('On to the conventions'), 'a finished season offers to move on to the conventions');

console.log(`broadcaster-primary-desk: ${checks} checks passed`);
