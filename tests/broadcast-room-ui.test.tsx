import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcasterDesk } from '../src/ui/BroadcasterDesk';
import { opToSteps, takeToOp, type DeskLink } from '../src/ui/broadcaster-link';
import type { BroadcastRole } from '../src/shared/broadcast';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'BCR-ROOM-UI', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } }));
const link = (role: BroadcastRole, live = true): DeskLink => ({
  role, send: noop, ops: [], logReady: true, targetT: () => 0, playoutNow: () => Date.now(), live, playing: live, speedIdx: 3,
});
const render = (role: BroadcastRole, live = true) => renderToStaticMarkup(<BroadcasterDesk game={game} onNew={noop} link={link(role, live)} roomBar={<span className="test-roombar">crew</span>} />);

const director = render('director');
ok(['Prep', 'Director', 'Rail', 'Graphics', 'Auto feed'].every(label => director.includes(`>${label} <kbd`)), 'the director keeps every view');
ok(director.includes('test-roombar'), 'the room bar sits in the control room header');
ok(director.includes('Ⅱ Pause') && director.includes('Skip ahead'), 'the director runs the room clock');
ok(!director.includes('Run with a crew'), 'a room never offers to start another room');
ok(render('director', false).includes('● Go on air'), 'before air the play button goes on air');

const graphics = render('graphics');
ok(graphics.includes('aria-label="Up next"') && graphics.includes('TAKE / PITCH ⏎'), 'graphics has Up next and TAKE');
ok(graphics.includes('>Graphics <kbd') && graphics.includes('>Rail <kbd') && !graphics.includes('>Director <kbd'), 'graphics has Graphics and Rail');
ok(graphics.includes('TAKE / PITCH') && graphics.includes('Note for the director') && !graphics.includes('>TAKE GFX<'), 'graphics takes its own elements and pitches the rest');
ok(graphics.includes('Click a race to ready it') || !graphics.includes('Click a race to cut'), 'the crew rail readies races');
ok(!graphics.includes('Ⅱ Pause') && !graphics.includes('Skip ahead'), 'graphics cannot run the clock');

const producer = render('producer');
ok(producer.includes('>Prep <kbd') && producer.includes('>Stories <kbd') && producer.includes('>Rail <kbd') && producer.includes('>Auto feed <kbd') && !producer.includes('>Director <kbd'), 'the producer has Prep, Stories, Rail and Auto feed');

const anchor = render('anchor');
ok(anchor.includes('aria-label="Anchor notes"') && anchor.includes('aria-label="On air monitor"'), 'the anchor sees the program and their notes');
ok(anchor.includes('>LIVE<') && anchor.includes('Where it stands') && anchor.includes('Latest calls'), 'anchor notes: tally, balance and calls');
ok(render('anchor', false).includes('>STANDBY<'), 'the tally reads STANDBY before air');
ok(!anchor.includes('TAKE ⏎'), 'the anchor has no TAKE');
ok(anchor.includes('aria-label="Race card"') && anchor.includes('Click a race for its numbers'), 'the anchor has a race list with a race card');

const viewer = render('viewer');
ok(viewer.includes('aria-label="On air monitor"') && !viewer.includes('Control room settings') && !viewer.includes('TAKE'), 'viewers get the program only');

const desk = render('desk');
ok(desk.includes('aria-label="Races"') && desk.includes('AI desk is making the calls'), 'the desk sees the race list');

// TAKE ↔ op round trip.
const event = { id: 'flip:SEN-OH', t: 70, kind: 'flip', headline: 'PICKUP', detail: 'A seat changes hands.' } as never;
const op = takeToOp([
  { kind: 'shot', shot: { kind: 'chamber', view: 'senate' } },
  { kind: 'lowerThird', spec: { kind: 'off' } },
  { kind: 'overlay', overlay: { kind: 'event', eventId: 'flip:SEN-OH' } },
], { transition: 'push', overlayTx: () => 'stinger', eventFor: () => event })!;
ok(op.picture?.kind === 'manual' && op.transition === 'push', 'the picture and its transition go in the op');
ok(op.graphics?.overlays?.[0].transition === 'stinger' && (op.graphics.overlays[0].spec as { event?: unknown }).event === event, 'graphics carry their transition and event payload');
const back = opToSteps(op);
ok(back.steps.map(s => s.kind).join() === 'shot,lowerThird,overlay' && back.overlayTx.join() === 'stinger' && !back.auto, 'an op turns back into the same steps');
ok(takeToOp([], { overlayTx: () => 'cut', eventFor: () => undefined }) === null, 'an empty take sends nothing');
ok(opToSteps(takeToOp([], { auto: true, overlayTx: () => 'cut', eventFor: () => undefined })!).auto, 'auto feed takes round-trip');

console.log(`broadcast room UI: ${checks} checks passed`);
