import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { defaultPrimaryOptions, primaryStandings } from '../src/sim/primary';
import { preloadGeo } from '../src/ui/GeoMap';
import { PrimaryBroadcast, PrimaryDelegates, primaryClock } from '../src/ui/PrimaryBroadcast';
import { PrimaryDesk, PrimarySharedReport } from '../src/ui/PrimaryDesk';
import { Ctx, type MpCtx, type UiCtx } from '../src/ui/store';
import type { SharedTurnReport } from '../src/ui/mp/shared-report';
import { buildTurnRecap, captureTurnRecapStart } from '../src/ui/turn-recap';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};
const names = ['Alex North', 'Jordan West', 'Casey Green', 'Morgan East', 'Riley South', 'Taylor Lake'];
const game = new Game(generateScenario({ seed: 'primary-ui', network: 'First Desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: 'turn', primary: { version: 1, party: 'R', candidates: names } }));
const contest = game.contests[0];
const context: UiCtx = { game, mp: null, selected: contest.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop };
const renderBoard = (selected = false, candidate?: number) => renderToStaticMarkup(<Ctx.Provider value={context}><PrimaryBroadcast game={game} contest={selected ? contest : undefined} projection={candidate === undefined ? undefined : { index: candidate, network: 'Shared Desk' }}/></Ctx.Provider>);

ok(primaryClock(game).day.includes('Jan'), 'the primary clock starts in January rather than general-election November');
const national = renderBoard();
ok((national.match(/class="primary-bc-candidate"/g) ?? []).length === 6, 'the broadcast renders the whole six-candidate field');
ok(national.includes('1,201 delegates needed'), 'the primary board uses the party delegate majority rather than270');
ok(!national.includes('ELECTORAL VOTES'), 'the primary board does not label delegates as electoral votes');
for (const candidate of contest.cands) ok(national.includes(candidate.last) && national.includes(candidate.color!), `broadcast preserves ${candidate.name}'s identity and color`);
await preloadGeo();
ok(renderBoard(true).includes('geomap-isolated-state'), 'a state race graphic frames its own state, without the neighbours');
ok(!renderBoard().includes('geomap-isolated-state'), 'the board with no race chosen keeps the wider map');
game.t = contest.closeT;
ok(renderBoard(true).includes('TOO EARLY TO CALL'), 'an uncalled primary uses the same too-early broadcast designation');
game.t = 0;
const called = renderBoard(true, 4);
ok(called.includes('Shared Desk projects Riley South'), 'state projections use the chosen contender rather than the first candidate from that party');
ok(called.includes('Delegates follow the vote allocation'), 'a projected state winner is not presented as winning every delegate');
ok(called.includes('bc-map-results') && !called.includes('primary-bc-results'), 'primary projection landings use the redesigned map results board');
ok((called.match(/class="mr-candidate /g) ?? []).length === 6, 'primary projection results retain the whole contender field');
for (const candidate of contest.cands) ok(called.includes(`--mr-party:${candidate.color}`), `projection results keep ${candidate.name}'s individual primary color`);
ok(called.includes(`${contest.primary!.delegates} DELEGATES`) && called.includes('20% threshold') && !called.includes('ELECTORAL VOTES'), 'primary projection footer preserves delegate allocation rather than presidential electoral votes');
ok(!called.includes('+ GAIN'), 'a primary win is not labeled as a party gain');
ok(renderBoard(true).includes('primary-bc-results') && !renderBoard(true).includes('bc-map-results'), 'regular primary results retain their existing layout');
const rules = renderToStaticMarkup(<PrimaryDelegates game={game}/>);
ok(rules.includes('20% statewide threshold'), 'Republican rule copy matches the actual generated threshold');
ok(rules.includes('simulated 50-state and D.C. calendar'), 'the calendar and simplified rules are clearly identified as simulated');

game.finishAll();
const final = primaryStandings(game);
const delegates = renderToStaticMarkup(<PrimaryDelegates game={game}/>);
ok(final.allocated === final.total, 'completed fixture has all delegates allocated');
ok(final.nominee !== null, 'completed fixture has a clinched nominee for the history-autoplay checks');
ok(final.nominee === null ? delegates.toLowerCase().includes('contested convention') : delegates.includes('wins the nomination'), 'completed view distinguishes nomination from a contested convention');
const rankedDelegates = [...final.rows].sort((a, b) => b.allocated - a.allocated || b.projected - a.projected || a.index - b.index);
ok(delegates.indexOf(`>${rankedDelegates[0].candidate.last}</h2>`) < delegates.indexOf(`>${rankedDelegates.at(-1)!.candidate.last}</h2>`), 'delegate cards put the leader ahead of lower-ranked contenders');
const restored = renderToStaticMarkup(<PrimaryDesk game={Game.restore(generateScenario({ seed: game.scenario.seed, network: game.scenario.network, modes: game.scenario.modes, assist: 'rookie', primary: game.scenario.primary!.config }), game.snapshot())} onNew={noop}/>);
ok(!restored.includes('primary-nomination-projection'), 'opening a completed save does not replay a nomination presentation');

const report: SharedTurnReport = { turn: 1, fromT: 0, toT: game.t, batches: 3, presidential: [], networkCallCount: 2, calls: [{ key: `${contest.id}:4`, contestId: contest.id, candidateIndex: 4, candidate: contest.cands[4], networks: [{ id: 'a', name: 'First Desk' }, { id: 'b', name: 'Second Desk' }], incorrect: false }] };
const mp: MpCtx = { sharedReport: report, sharedReportAutoplay: false, report: { turn: 1, ready: [] }, readyForNextTurn: noop, you: 'a', code: 'TEST', players: [{ id: 'a', name: 'First Desk', connected: true, host: true }, { id: 'b', name: 'Second Desk', connected: true, host: false }], staged: new Map(), stage: noop, unstage: noop, locked: true, lockIn: noop, readyForNextVote: noop, waitingFor: [], submitted: [], skipVotes: [], skipCalledVotes: [], turn: game.turn, graceUntil: null, deadline: null, connected: true, leave: noop };
const rejoined = renderToStaticMarkup(<PrimaryDesk game={game} onNew={noop} mp={mp}/>);
ok(rejoined.includes('Shared primary turn report') && rejoined.includes('Ready for next turn'), 'a rejoining player can finish the report barrier');
ok(!rejoined.includes('state-call-animation-layer'), 'rejoining an active report does not replay its old state animation');
ok(rejoined.includes('Riley South') && rejoined.includes('First Desk + Second Desk'), 'shared report attributes one candidate projection to both calling networks');
const live = renderToStaticMarkup(<PrimaryDesk game={game} onNew={noop} mp={{ ...mp, sharedReportAutoplay: true }}/>);
ok(live.includes('state-call-animation-layer') && live.includes('First Desk + Second Desk'), 'a newly resolved shared report starts the projection reel');
const ready = renderToStaticMarkup(<PrimaryDesk game={game} onNew={noop} mp={{ ...mp, report: { turn: 1, ready: ['a'] } }}/>);
ok(/disabled=""[^>]*>Ready — waiting for others/.test(ready), 'a player who finished the report waits for the rest of the room');

const recapGame = new Game(generateScenario({ seed: 'primary-ui-recap', network: 'First Desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: 'turn', primary: { version: 1, party: 'R', candidates: names } }));
const recapBefore = captureTurnRecapStart(recapGame);
const recapFrom = recapGame.t;
recapGame.endTurn({ skipQuiet: true });
const recap = buildTurnRecap(recapGame, recapBefore);
const earlyReport: SharedTurnReport = { ...report, fromT: recapFrom, toT: recapGame.t, batches: recapGame.lastTurn!.batches, calls: [], networkCallCount: 0, recap };
const renderRecap = (shared: SharedTurnReport, nomination: number | null = null) => renderToStaticMarkup(<PrimarySharedReport game={recapGame} report={shared} mp={{ ...mp, sharedReport: shared }} nomination={nomination} clearNomination={noop}/>);
const earlySummary = renderRecap(earlyReport);
ok(earlySummary.includes('Turn 1 recap') && earlySummary.includes('What happened this turn'), 'primary intermission is a retrospective recap');
ok(earlySummary.includes(`${recap.votesAdded.toLocaleString('en-US')} new votes`), 'primary recap shows the actual votes added in the completed interval');
ok(!earlySummary.includes('Next to watch') && !earlySummary.includes('before calling a winner'), 'primary recap does not recommend future contests or calls');
const frozenPrimary = JSON.stringify(recap.primary);
recapGame.finishAll();
recapGame.contests[0].cands[0].name = 'Changed after the recap';
ok(JSON.stringify(recap.primary) === frozenPrimary, 'primary standings and candidate names are detached from subsequent game mutations');
ok(renderRecap(earlyReport) === earlySummary, 'an older primary recap retains its completed-turn standings after the season finishes');
ok(!renderRecap(earlyReport, 0).includes('primary-nomination-projection'), 'a later nomination is not announced while reviewing an older primary turn');
const legacySummary = renderRecap({ ...earlyReport, recap: undefined });
ok(!legacySummary.includes('Delegate standings at the end of this turn') && !legacySummary.includes('wins the nomination'), 'legacy recap without a historic snapshot omits unavailable standings rather than reading future state');
const manyCompleted = { ...earlyReport, recap: { ...recap, completed: Array.from({ length: 8 }, (_, index) => ({ id: String(index), title: `Completed race ${index + 1}` })) } };
const manySummary = renderRecap(manyCompleted);
ok(manySummary.includes('Completed race 4') && manySummary.includes('+4 more') && !manySummary.includes('Completed race 5'), 'large skipped intervals keep the recap readable with a bounded completion list');

const publicPrimary = new Game(generateScenario({ seed: 'primary-recap-public', network: 'Test', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', primary: defaultPrimaryOptions() }));
const publicStart = captureTurnRecapStart(publicPrimary);
for (const race of publicPrimary.contests) {
  Object.defineProperty(race, 'finalVotes', { get() { throw new Error('Primary recap read hidden final votes'); } });
  Object.defineProperty(race, 'winner', { get() { throw new Error('Primary recap read hidden winner'); } });
}
ok(buildTurnRecap(publicPrimary, publicStart).primary?.allocated === 0, 'primary recap captures only public delegate evidence');
console.log(`Primary UI checks passed (${checks} assertions).`);
