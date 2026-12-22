import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { LiveSidebar, matchesFullRaceListStatus } from '../src/ui/LiveSidebar';
import { RaceBoard } from '../src/ui/RaceBoard';
import { Ctx } from '../src/ui/store';
import { MARKS, type MarkKind } from '../src/ui/race-notes';
import { activeCall } from '../src/ui/common';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'BCR-LISTS-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
for (let guard = 0; guard < 200 && !game.contests.some(c => game.t >= c.closeT); guard++) game.stepNextBatch();
ok(game.contests.some(c => game.t >= c.closeT), 'the observer game advances until polls close');
const target = game.contests.find(c => game.t >= c.closeT && !activeCall(game, c))!;
ok(!!target, 'a closed uncalled race is available for mark rendering');
const ctx = { game, mp: null, selected: null, select: noop, view: 'overview' as const, setView: noop, openReport: noop, openSaves: noop };
const render = (children: React.ReactNode) => renderToStaticMarkup(<Ctx.Provider value={ctx}>{children}</Ctx.Provider>);
const options = (markup: string) => {
  const select = markup.match(/<select aria-label="Race status"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '';
  return [...select.matchAll(/<option value="([^"]+)"[^>]*>([^<]*)<\/option>/g)].map(([, value, label]) => [value, label]);
};

const sidebarBase = render(<LiveSidebar game={game} side="right" onSide={noop} />);
const boardBase = render(<RaceBoard game={game} />);
ok(JSON.stringify(options(sidebarBase)) === JSON.stringify([
  ['live', 'Polls closed, uncalled'], ['open', 'Uncalled'], ['all', 'All races'], ['closed', 'Polls closed'], ['called', 'Your calls'], ['rival', 'Rivals ahead'], ['star', 'Watching'], ['marked', 'Anything marked'], ...MARKS.map(mark => [mark.kind, mark.label]),
]), `LiveSidebar keeps the existing status option order and labels: ${JSON.stringify(options(sidebarBase))}`);
ok(JSON.stringify(options(boardBase)) === JSON.stringify([
  ['open', 'Uncalled races'], ['all', 'All races'], ['closed', 'Polls closed'], ['called', 'Your calls'], ['rival', 'Rivals ahead'], ['star', 'Watching'],
]), 'RaceBoard keeps its existing status option order and labels when fullFilters is omitted');

const fullBoard = render(<RaceBoard game={game} fullFilters />);
ok(JSON.stringify(options(fullBoard)) === JSON.stringify(options(sidebarBase)), 'full RaceBoard filters match LiveSidebar options and order');

const externalMarks = { [target.id]: { almost: 12 } };
const reason = (_id: string, mark: MarkKind) => `Desk note: ${mark}`;
const markedSidebar = render(<LiveSidebar game={game} side="right" onSide={noop} marks={externalMarks} markReason={reason} labels={{ called: 'Aired calls', marksGroup: 'Desk' }} />);
const markedBoard = render(<RaceBoard game={game} fullFilters marks={externalMarks} markReason={reason} labels={{ called: 'Aired calls', marksGroup: 'Desk' }} />);
ok(markedSidebar.includes('title="Desk note: almost"') && markedSidebar.includes('almost'), 'LiveSidebar renders an external mark with its custom reason');
ok(markedBoard.includes('title="Desk note: almost"') && markedBoard.includes('almost'), 'RaceBoard renders the external mark in the race cell');
ok(options(markedSidebar).some(([, label]) => label === 'Aired calls') && options(markedBoard).some(([, label]) => label === 'Aired calls'), 'called labels can be renamed in both lists');
ok(options(markedSidebar).some(([, label]) => label === 'Desk: Almost ready'), 'the mark group prefix appears in the sidebar');
ok(matchesFullRaceListStatus(game, target, 'almost', externalMarks), 'mark filtering matches a supplied mark');
ok(!matchesFullRaceListStatus(game, target, 'close', externalMarks), 'mark filtering does not use the player note for an absent supplied mark');
ok(matchesFullRaceListStatus(game, target, 'marked', externalMarks), 'Anything marked matches supplied marks');

const custom = () => ({ label: 'Desk called · not aired', detail: 'The desk projects Rivera to win.', tone: '#ffd664', action: { label: 'Ready', run: noop } });
for (const markup of [
  render(<LiveSidebar game={game} side="right" statusFor={custom} />),
  render(<RaceBoard game={game} statusFor={custom} />),
]) {
  ok(markup.includes('title="The desk projects Rivera to win."') && markup.includes('>Desk called · not aired</span>'), 'the supplied label and detail replace the regular badge');
  ok(markup.includes('class="btn race-list-ready">Ready</button>'), 'the list renders the supplied action');
  ok(options(markup).some(([key, label]) => key === 'deskCalled' && label === 'Desk called, not aired'), 'the desk-call filter is available with custom status');
  ok(!markup.includes('>TOO EARLY TO CALL</span>'), 'the player desk label is absent when custom status is supplied');
}
const heldStatus = (c: typeof target) => ({ ...custom(), key: c.id === target.id ? 'deskCalled' as const : 'called' as const });
ok(matchesFullRaceListStatus(game, target, 'deskCalled', {}, undefined, heldStatus), 'the filter includes a held call');
ok(!matchesFullRaceListStatus(game, target, 'deskCalled', {}, undefined, () => ({ ...custom(), key: 'called' })), 'the filter excludes an aired call');

console.log(`race lists marks tests passed (${checks} checks)`);
