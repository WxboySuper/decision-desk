import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { LiveSidebar } from '../src/ui/LiveSidebar';
import { Ctx } from '../src/ui/store';
import { activeCall } from '../src/ui/common';
import { raceReads } from '../src/ui/race-read';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'RACE-READ-UI-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
for (let guard = 0; guard < 400 && !game.contests.some(c => game.t >= c.closeT); guard++) game.stepNextBatch();
ok(game.contests.some(c => game.t >= c.closeT), 'the game advances until polls close');
for (let guard = 0; guard < 300 && !game.contests.some(c => game.t >= c.closeT && c.pctIn >= 0.2 && !activeCall(game, c)); guard++) game.stepNextBatch();

const ctx = { game, mp: null, selected: null, select: noop, view: 'overview' as const, setView: noop, openReport: noop, openSaves: noop };
const render = (children: React.ReactNode) => renderToStaticMarkup(<Ctx.Provider value={ctx}>{children}</Ctx.Provider>);
const optionValues = (markup: string) => [...(markup.match(/<select aria-label="Race status"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '').matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
const sortValues = (markup: string) => [...(markup.match(/<select aria-label="Sort races"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '').matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);

const plain = render(<LiveSidebar game={game} side="right" />);
const withReads = render(<LiveSidebar game={game} side="right" reads />);

ok(!plain.includes('race-read-chip'), 'the list without reads shows no read chips');
ok(withReads.includes('aria-label="Margin '), 'the sidebar labels the lead figure as margin');
ok(!optionValues(plain).includes('changes') && !sortValues(plain).includes('gap'), 'the list without reads keeps its filters and sorts');
ok(optionValues(withReads).includes('changes'), 'the reads list offers the lead change, flip, upset or near call filter');
ok(sortValues(withReads).includes('gap'), 'the reads list offers the biggest gap sort');
ok(withReads.includes('race-read-chip'), 'the reads list shows at least one plain-fact chip');

const chipCount = (markup: string) => (markup.match(/class="race-read-chip /g) ?? []).length;
const rowCount = (markup: string) => (markup.match(/class="live-row"/g) ?? []).length;
ok(chipCount(withReads) <= 3 * rowCount(withReads), 'no row shows more than three chips');
const marked = game.contests.find(c => game.t >= c.closeT && !activeCall(game, c))!;
const withMarks = render(<LiveSidebar game={game} side="right" reads marks={{ [marked.id]: { almost: 1 } }} />);
ok(withMarks.includes('class="mark-dot almost'), 'the reads list still shows each race\'s marks');
ok((withReads.match(/badge race-desk-status|badge called/g) ?? []).length === rowCount(withReads), 'every row keeps its desk status beside the reads');
ok(!withReads.includes('badge rival'), 'the broadcast list names no rival calls');
ok((plain.match(/class="live-row-label"/g) ?? []).length === rowCount(plain), 'every row in a normal game can be labelled from the list');
ok(!withMarks.includes('live-row-label'), 'the broadcast list with desk labels offers no label editing');
const custom = render(<LiveSidebar game={game} side="right" reads statusFor={() => ({ label: 'Desk called · not aired', detail: 'd', tone: '#ffd664' })} />);
ok(custom.includes('Desk called · not aired'), 'a supplied status shows beside the reads');
ok(/class="race-read-chip tone-[a-z]+" title="[^"]+"/.test(withReads), 'each chip has its reason on hover');

const reads = raceReads(game.contests, game.t, { settled: c => !!activeCall(game, c) || !!game.deskCallFor(c.id) });
ok(reads.size === game.contests.length, 'every race in the game gets a read');
for (const read of reads.values()) for (const chip of read.chips) ok(!/air|worth|newsworth|priorit/i.test(`${chip.label} ${chip.reason}`), `labels state facts only: ${chip.label}`);

console.log(`race read ui: passed (${checks} checks)`);
