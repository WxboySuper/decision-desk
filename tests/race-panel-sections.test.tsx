// Registry checks for the race panel: which sections show for which contest kinds, in what order, and that the
// generic kit hides a section only when `applies` is false. Uses real generated races.
import { renderToStaticMarkup } from 'react-dom/server';
import type { Game as GameType } from '../src/sim/engine';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';
import { buildRaceCtx, RACE_ANALYSIS_SECTIONS } from '../src/ui/RaceDetail';
import { RacePanel, type RacePanelSection, sectionText, visibleRacePanelSections } from '../src/ui/kit/RacePanel';

let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  if (!cond) throw new Error('FAILED: ' + msg);
}
const eq = (a: unknown, b: unknown, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`);

const FULL = { pres: true, sen: true, hou: true };
const game = new Game(generateScenario({ seed: 'PANEL', modes: FULL, network: 'T', assist: 'rookie' }));
const ids = (g: GameType, c: Contest) => visibleRacePanelSections(RACE_ANALYSIS_SECTIONS, buildRaceCtx(g, c)).map(s => s.id);

const house = game.contests.find(c => c.kind === 'HOU')!;
const senate = game.contests.find(c => c.kind === 'SEN')!;
const president = game.contests.find(c => c.kind === 'PRES' && c.ev > 0)!;
const countyBased = game.contests.find(c => c.kind === 'PRES_CD');
const EVERY_RACE = ['notes', 'candidates', 'summary', 'calls', 'returns', 'trends', 'flow', 'polls', 'networks'];

// 1. Every race kind gets the same non-primary sections, in the same order.
eq(ids(game, house), EVERY_RACE, 'House race sections');
eq(ids(game, senate), EVERY_RACE, 'Senate race sections');
eq(ids(game, president), EVERY_RACE, 'President race sections');

// 2. Primary races add the delegates section right after the calls block, before the returns.
const primaryRules: NonNullable<Contest['primary']> = { date: '2028-01-10', delegates: 20, allocation: 'proportional', threshold: 0.15 };
const primary = { ...house, primary: primaryRules } as Contest;
eq(ids(game, primary), ['notes', 'candidates', 'summary', 'calls', 'delegates', 'returns', 'trends', 'flow', 'polls', 'networks'], 'primary race sections');

// 3. Observer view hides the other-networks section and nothing else.
const observerGame = { ...game, scenario: { ...game.scenario, observer: true } } as unknown as GameType;
eq(ids(observerGame, house), EVERY_RACE.filter(id => id !== 'networks'), 'observer hides other networks only');

// 4. Titles follow the context: House and county-level presidential races name their returns differently.
const titleOf = (id: string, c: Contest) => {
  const section = RACE_ANALYSIS_SECTIONS.find(s => s.id === id)!;
  return sectionText(section.title, buildRaceCtx(game, c));
};
eq(titleOf('returns', house), 'Reporting areas', 'House returns title');
eq(titleOf('returns', senate), 'County returns', 'Senate returns title');
if (countyBased) eq(titleOf('returns', countyBased), 'Reporting areas', 'district presidential returns title');
eq(titleOf('delegates', primary), 'Delegates & what’s out', 'delegates title');
eq(titleOf('delegates', { ...primary, primary: { ...primaryRules, downBallot: true } } as Contest), 'Primary rule & what’s out', 'down-ballot primary title');

// 5. Registry shape: ids are unique and every section has a title.
const registryIds = RACE_ANALYSIS_SECTIONS.map(s => s.id);
ok(new Set(registryIds).size === registryIds.length, 'section ids are unique');
ok(RACE_ANALYSIS_SECTIONS.every(s => !!s.title && typeof s.applies === 'function' && typeof s.render === 'function'), 'every section has a title, applies and render');

// 6. The generic panel: hidden sections do not render, order follows the list, collapsible blocks get a details wrapper.
type Ctx = { show: boolean };
const demo: RacePanelSection<Ctx>[] = [
  { id: 'a', title: 'First', collapsible: false, applies: () => true, render: () => <i>A</i> },
  { id: 'b', title: 'Hidden', hint: 'never', applies: ctx => ctx.show, render: () => <i>B</i> },
  { id: 'c', title: 'Third', hint: () => 'hint C', applies: () => true, render: () => <i>C</i> },
];
const shown = renderToStaticMarkup(<RacePanel ctx={{ show: true }} resetKey="r1" sections={demo} header={<b>HEAD</b>} />);
const hidden = renderToStaticMarkup(<RacePanel ctx={{ show: false }} resetKey="r1" sections={demo} />);
ok(shown.indexOf('<b>HEAD</b>') < shown.indexOf('<i>A</i>') && shown.indexOf('<i>A</i>') < shown.indexOf('<i>B</i>') && shown.indexOf('<i>B</i>') < shown.indexOf('<i>C</i>'), 'header first, then sections in list order');
ok(!hidden.includes('<i>B</i>') && !hidden.includes('Hidden') && hidden.includes('<i>C</i>'), 'a section that does not apply is not rendered');
eq((shown.match(/class="race-section"/g) ?? []).length, 2, 'the two collapsible sections that show get a details wrapper; the plain one does not');
ok(shown.includes('<span>Third</span><small>hint C</small>') && !shown.includes('<summary><span>A</span>'), 'collapsible section shows title and hint');
ok(shown.startsWith('<div class="detail race-detail">'), 'panel keeps the existing race-detail root class');

console.log(`race-panel-sections: ${checks} checks passed`);
