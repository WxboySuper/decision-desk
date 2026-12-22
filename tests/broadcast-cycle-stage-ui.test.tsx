import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';
import { cycleBroadcastSetup } from '../src/shared/broadcast-scenario';
import { BroadcastCycleStage, StageLoadingOverlay, conventionProgress } from '../src/ui/BroadcastRoom';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const options = { ...DEFAULT_ROOM_OPTIONS('CYCLEUI'), broadcast: { version: 1 as const, deskMode: 'ai' as const, observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } }, cycle: { version: 1 as const, parties: ['D', 'R'] as ('D' | 'R')[], newsLevel: 'normal' as const } };
const cycle = CycleGame.start(cycleBroadcastSetup(options));
cycle.primary.finishAll();
cycle.primary.observerEvents(0);
cycle.primary.observerEvents();
cycle.beginConventions();
while (cycle.stage === 'convention') cycle.nextConvention();
const render = (stage: 'convention' | 'recap', role: 'director' | 'graphics' | 'viewer') => renderToStaticMarkup(
  <BroadcastCycleStage cycle={cycle} stage={stage} role={role} interlude={{ index: 0, startMs: 1000, durationMs: 75000 }} now={38500} bar={<span>crew panel</span>} onNext={() => {}} onNew={() => {}} />,
);

for (const role of ['director', 'graphics', 'viewer'] as const) {
  const html = render('convention', role);
  ok(html.includes('NATIONAL CONVENTION') && html.includes('crew panel'), `${role} sees convention and room bar`);
  ok(!/NaN|undefined|\[object Object\]/.test(html), `${role} convention has no invalid text`);
  ok(role === 'director' ? /Skip to the (next convention|recap)/.test(html) : !html.includes('Skip to the'), `${role} skip control visibility`);
  const recap = render('recap', role);
  ok(recap.includes('On to election night') && recap.includes('crew panel'), `${role} sees recap and room bar`);
  ok(role === 'director' ? recap.includes('On to election night →') : recap.includes('Waiting for the director to go on to election night'), `${role} recap control visibility`);
}

ok(conventionProgress(900, 1000, 75000) === 0, 'progress clamps before the start');
ok(conventionProgress(77000, 1000, 75000) === 1, 'progress clamps after the end');
ok(conventionProgress(1000, 1000, 0) === 1 && conventionProgress(999, 1000, 0) === 0, 'zero duration has a stable boundary');

const overlay = renderToStaticMarkup(<StageLoadingOverlay/>);
ok(overlay.includes('Loading next stage...') && overlay.includes('role="status"'), 'stage loading overlay shows its status text');
ok(/background:\s*var\(--sc-canvas\)/i.test(overlay) && /color:\s*var\(--sc-text\)/i.test(overlay), 'stage loading overlay has explicit contrasting text and background colors from Studio Command tokens');
console.log(`broadcast cycle stage UI: ${checks} checks passed`);
