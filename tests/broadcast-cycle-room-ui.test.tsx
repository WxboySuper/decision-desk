import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { broadcastScenario } from '../src/shared/broadcast-scenario';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';
import type { BroadcastRole } from '../src/shared/broadcast';
import { BroadcasterDesk, type JobView } from '../src/ui/BroadcasterDesk';
import type { DeskLink } from '../src/ui/broadcaster-link';
import { defaultCycleOptions } from '../src/ui/CycleSetupFields';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

// A cycle crew room in its primaries stage: the scenario the room itself would build.
const options = {
  ...DEFAULT_ROOM_OPTIONS('CYCLECREWUI'),
  generationVersion: 5 as const,
  cycle: defaultCycleOptions(),
  modes: { pres: true, sen: true, hou: true, gov: true },
  broadcast: { version: 1 as const, deskMode: 'ai' as const, observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } },
};
const game = new Game(broadcastScenario(options, 'primaries'));
const link = (role: BroadcastRole): DeskLink => ({
  role, send: noop, ops: [], logReady: true, targetT: () => game.t, playoutNow: () => Date.now(), live: true, playing: true, speedIdx: 3,
});
const onFinished = { label: 'On to the conventions →', run: noop };
const render = (role: BroadcastRole, view?: JobView, finished = false, lag = 0) => {
  const base = link(role);
  const rendered: DeskLink = lag ? { ...base, targetT: () => game.t + lag } : base;
  return renderToStaticMarkup(
    <BroadcasterDesk game={game} onNew={noop} link={rendered} roomBar={<span className="test-roombar">crew</span>}
      initialView={view} onFinished={finished ? onFinished : undefined} />);
};
const clean = (markup: string, label: string) => ok(!markup.includes('NaN') && !markup.includes('undefined') && !markup.includes('[object Object]'), `${label}: nothing prints NaN, undefined or an object`);

// The primaries are still running: no way on to election night yet, for anyone.
const director = render('director', 'director');
clean(director, 'director on primaries');
ok(director.includes('Delegate count') && director.includes('aria-label="Up next"'), 'the director sees the delegate count and Up next');
ok(!director.includes('On to the conventions'), 'the director gets no conventions button while primaries run');
ok(director.includes('Ⅱ Pause') && director.includes('Skip ahead'), 'the director runs the room clock on primaries');
ok(!director.includes('Catching up'), 'a caught-up client shows no catching-up label');
ok(!/<button[^>]*disabled[^>]*>\s*Next primary night\s*</.test(director), 'the director can start a next-primary-night jump while caught up');
const lagging = render('director', 'director', false, 12);
clean(lagging, 'lagging director on primaries');
ok(lagging.includes('Catching up'), 'a client behind the room clock shows Catching up in the header');
ok(/<button[^>]*aria-label="Skip ahead"[^>]*disabled/.test(lagging), 'Skip ahead is disabled while catching up');
ok(/<button[^>]*disabled[^>]*>\s*Next primary night\s*</.test(lagging), 'Next primary night is disabled while catching up');
ok(/<button[^>]*disabled[^>]*>\s*Next votes\s*</.test(lagging), 'Skip ahead items are disabled while catching up');
for (const role of ['graphics', 'producer', 'anchor', 'desk'] as const) {
  const behind = render(role, undefined, false, 12);
  clean(behind, `lagging ${role} on primaries`);
  ok(behind.includes('Catching up'), `${role} shows Catching up in the header while behind the room clock`);
}
const viewerBehind = render('viewer', undefined, false, 12);
clean(viewerBehind, 'lagging viewer on primaries');
ok(viewerBehind.includes('Catching up'), 'viewers also see Catching up while their local night is behind the room clock');

const graphics = render('graphics', 'graphics');
clean(graphics, 'graphics on primaries');
ok(graphics.includes('aria-label="Up next"') && graphics.includes('TAKE / PITCH'), 'graphics has Up next and pitches from primaries');
ok(graphics.includes('Delegate count'), 'graphics is offered the delegate count shot on primaries');
ok(!graphics.includes('Ⅱ Pause'), 'graphics cannot run the room clock on primaries');

const producer = render('producer', 'director');
clean(producer, 'producer on primaries');
ok(producer.includes('>Stories <kbd'), 'the producer gets the Stories view on primaries');
ok(producer.includes('Delegate count'), 'the producer library offers the delegate count shot on primaries');

const rail = render('director', 'rail');
clean(rail, 'rail on primaries');
ok(rail.includes('aria-label="Races"'), 'the rail lists primary races');

const anchor = render('anchor');
clean(anchor, 'anchor on primaries');
ok(anchor.includes('aria-label="Anchor notes"') && anchor.includes('aria-label="On air monitor"'), 'the anchor sees the program and their notes on primaries');
ok(anchor.includes('Delegate count'), 'the anchor program is the delegate count on primaries');
ok(anchor.includes('aria-label="Races"') && anchor.includes('aria-label="Race card"'), 'the anchor race list is present on primaries');

const desk = render('desk');
clean(desk, 'desk on primaries');
ok(desk.includes('aria-label="Races"') && desk.includes('AI desk is making the calls'), 'the desk job sees the AI desk making the calls on primaries');
ok(!desk.includes('Click a race to work it'), 'the desk job is read-only on primaries');

const viewer = render('viewer');
clean(viewer, 'viewer on primaries');
ok(viewer.includes('aria-label="On air monitor"') && viewer.includes('Delegate count'), 'viewers see the delegate count program on primaries');
ok(!viewer.includes('Waiting for the director'), 'nobody waits for election night while primaries run');

// The primaries are over: the director alone gets the way on, everyone else waits.
game.finishAll();
const finishedDirector = render('director', 'director', true);
clean(finishedDirector, 'director after primaries');
ok(finishedDirector.includes('On to the conventions →'), 'the director gets the conventions button once primaries end');
ok(!finishedDirector.includes('Waiting for the director'), 'the director does not see a waiting message');
const finishedGraphics = render('graphics', 'graphics', true);
clean(finishedGraphics, 'graphics after primaries');
ok(finishedGraphics.includes('Waiting for the director to go on to the conventions') && !finishedGraphics.includes('On to the conventions →'), 'graphics waits for the director after primaries');
const finishedAnchor = render('anchor', undefined, true);
clean(finishedAnchor, 'anchor after primaries');
ok(finishedAnchor.includes('Waiting for the director to go on to the conventions'), 'the anchor waits for the director after primaries');
const finishedDesk = render('desk', undefined, true);
clean(finishedDesk, 'desk after primaries');
ok(finishedDesk.includes('Waiting for the director to go on to the conventions'), 'the desk job waits for the director after primaries');
const finishedViewer = render('viewer', undefined, true);
clean(finishedViewer, 'viewer after primaries');
ok(finishedViewer.includes('Waiting for the director to go on to the conventions'), 'viewers wait for the director after primaries');

console.log(`broadcast cycle room UI: ${checks} checks passed`);
