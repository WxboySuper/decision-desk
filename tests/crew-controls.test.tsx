import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { BroadcastRole, PitchSource } from '../src/shared/broadcast';
import { BroadcasterDesk } from '../src/ui/BroadcasterDesk';
import { PitchTray } from '../src/ui/BroadcasterPitchTray';
import { pitchSentConfirmation } from '../src/ui/crew-feedback';
import type { DeskLink } from '../src/ui/broadcaster-link';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

const game = new Game(generateScenario({
  seed: 'CREW-CONTROLS', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } },
}));
const link = (role: BroadcastRole): DeskLink => ({
  role, send: noop, ops: [], logReady: true, targetT: () => 0, playoutNow: () => Date.now(), live: true, playing: true, speedIdx: 3,
});
const render = (role: BroadcastRole) => renderToStaticMarkup(
  <BroadcasterDesk game={game} onNew={noop} link={link(role)} initialView="director" roomBar={<span className="test-roombar">crew</span>} />);

// Issue #156: a non-director cannot see an editable control the server will reject.
const director = render('director');
ok(director.includes('>Speed<select') && director.includes('>Clock holds<select') && director.includes('<summary>Transitions</summary>'),
  'the director keeps Speed, Clock holds and Transitions in the settings menu');
for (const role of ['graphics', 'producer'] as const) {
  const markup = render(role);
  ok(!markup.includes('>Speed<select'), `${role} settings menu hides Speed`);
  ok(!markup.includes('>Clock holds<select'), `${role} settings menu hides Clock holds`);
  ok(!markup.includes('<summary>Transitions</summary>'), `${role} settings menu hides Transitions`);
}

// Issue #157: a pitch confirms to the sender and alerts the director.
ok(pitchSentConfirmation(0) === null && pitchSentConfirmation(2) === 'Pitch sent to Director',
  'pitching confirms "Pitch sent to Director" to the sender');
const pitchSource: PitchSource = { kind: 'shot', shot: { kind: 'chamber', view: 'senate' } };
const tray = renderToStaticMarkup(<PitchTray
  pitches={[
    { id: 'p1', from: 'Maya', source: pitchSource, note: '' },
    { id: 'p2', from: 'Maya', source: pitchSource, note: 'lead' },
  ]}
  unread={new Set(['p2'])}
  label={source => source.kind === 'shot' ? 'Senate' : 'Graphic'}
  onAccept={noop} onDismiss={noop} />);
ok(tray.includes('Pitches') && tray.includes('1 new') && tray.includes('bcr-unread-badge'),
  'the director pitch tray carries an unread badge for new pitches');
ok(tray.includes('Ready') && /aria-label="Dismiss pitch/.test(tray), 'the tray keeps its accept and dismiss actions');

const renderPrep = (role: BroadcastRole) => renderToStaticMarkup(
  <BroadcasterDesk game={game} onNew={noop} link={link(role)} initialView="prep" roomBar={<span className="test-roombar">crew</span>} />);

// Issue #160: Start this night is director-only in a crew room and warns about the whole crew.
const directorPrep = renderPrep('director');
ok(directorPrep.includes('Start this night') && directorPrep.includes('whole crew'),
  'the director sees the whole-crew warning and can restart the night');
const producerPrep = renderPrep('producer');
ok(!producerPrep.includes('Start this night'), 'a non-director crew room Prep has no Start this night button');
ok(/<label>Scenario seed<input[^>]*disabled/.test(producerPrep) && /<label>Station name<input[^>]*disabled/.test(producerPrep),
  'a non-director crew room Prep shows the frozen scenario read-only');

// Issue #182: non-directors do not see Go on air or pin toggles for lanes the worker rejects.
ok(directorPrep.includes('bpr-go'), 'the director keeps the Go on air control in crew Prep');
ok(!producerPrep.includes('bpr-go'), 'the producer does not see the director-only Go on air control');
const producerOffAir = renderToStaticMarkup(
  <BroadcasterDesk game={game} onNew={noop} link={{ ...link('producer'), live: false, playing: false }} initialView="prep" roomBar={<span className="test-roombar">crew</span>} />);
ok(!producerOffAir.includes('Go on air') && !producerOffAir.includes('bpr-go'), 'an off-air producer in Prep sees no Go on air button');
const renderView = (role: BroadcastRole, view: 'graphics' | 'director') => renderToStaticMarkup(
  <BroadcasterDesk game={game} onNew={noop} link={link(role)} initialView={view} roomBar={<span className="test-roombar">crew</span>} />);
const graphicsView = renderView('graphics', 'graphics');
ok(!/aria-label="(?:Un)?pin /.test(graphicsView), 'Graphics does not see pin toggles in the Graphics library or poll closings');
ok(!graphicsView.includes('Pin race'), 'Graphics inbox actions do not offer Pin race');
ok(/aria-label="Pin /.test(renderView('director', 'director')), 'the director keeps pin toggles');
ok(/aria-label="Pin /.test(renderView('producer', 'director')), 'the producer keeps pin toggles');

console.log(`crew controls: ${checks} checks passed`);
