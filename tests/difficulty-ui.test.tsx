import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { setupOf } from '../src/ui/saves';
import { Setup } from '../src/ui/Setup';
import { Report } from '../src/ui/Report';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

const setup = renderToStaticMarkup(<Setup onStart={noop} busy={false}/>);
ok(setup.includes('How hard a night?') && setup.includes('Chaos'), 'solo setup offers a night difficulty setting');
ok(setup.includes('Desk assistance'), 'desk assistance stays a separate setting');

const base = { seed: 'DIFFUI', network: 'Desk', modes: { pres: true, sen: true, hou: false }, assist: 'rookie' as const, playMode: 'turn' as const, generationVersion: 4 as const };
const wild = new Game(generateScenario({ ...base, difficulty: 'wild' }));
ok(setupOf(wild).difficulty === 'wild', 'a saved wild night keeps its difficulty so a reload regenerates the same night');
const normal = new Game(generateScenario(base));
ok(setupOf(normal).difficulty === undefined, 'a normal night saves exactly as before');
const reloaded = new Game(generateScenario(setupOf(wild)));
ok(JSON.stringify(reloaded.scenario.modifiers) === JSON.stringify(wild.scenario.modifiers), 'reloading regenerates the same modifiers');

const html = renderToStaticMarkup(<Report game={wild} onClose={noop} onNew={noop}/>);
ok(!html.includes('Awkward races tonight'), 'modifiers stay hidden from the report until the count finishes');
console.log(`difficulty ui ok (${checks} checks)`);
