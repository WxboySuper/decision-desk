import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { CycleDesk } from '../src/ui/CycleDesk';
import { ProducedGeneral } from '../src/ui/BroadcasterCycle';
import { defaultCycleOptions } from '../src/ui/CycleSetupFields';
import { saveSession, clearSession } from '../src/ui/broadcaster-session';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

// A producer's full cycle: the setup carries the producing flag through saves, and the general stage opens the control room.
const setup = { seed: 'CYCLE-PRODUCER', cycle: defaultCycleOptions(), modes: { pres: true, sen: false, hou: false }, network: 'Cycle Desk', assist: 'analyst' as const, playMode: 'live' as const, turnMinutes: 10, observer: { producing: true } };
const cycle = CycleGame.start(setup);
ok(cycle.setup.observer?.producing === true && cycle.primary.scenario.observer, 'the cycle keeps the producing flag and its station');
const restored = CycleGame.restore(setup, JSON.parse(JSON.stringify(cycle.snapshot())));
ok(restored.setup.observer?.producing === true, 'a saved producer cycle restores as a producer cycle');

cycle.primary.finishAll();
cycle.beginConventions();
for (let i = cycle.conventions.length; i > 0; i--) cycle.nextConvention();
cycle.startGeneral();
const general = cycle.general!;

const desk = renderToStaticMarkup(<CycleDesk cycle={cycle} onNew={noop} onLoadSave={noop} renderGeneral={(_g, onNew) => <ProducedGeneral cycle={cycle} onNew={onNew}/>}/>);
ok(desk.includes('bcr-') && desk.includes('Prep'), 'the general stage of a producer cycle opens the control room');
ok(!desk.includes('Resume where you left off'), 'a fresh election night does not offer a resume');

// A refresh offers to resume the saved night.
const stored = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } };
ok(saveSession({ seed: general.scenario.seed, clock: '9:00 PM', snapshot: general.snapshot(), state: {} as never }), 'the night saves');
const resumed = renderToStaticMarkup(<ProducedGeneral cycle={cycle} onNew={noop}/>);
ok(resumed.includes('Resume where you left off'), 'a saved election night offers to resume');
clearSession(general.scenario.seed);

console.log(`cycle-producer: ${checks} checks passed`);
