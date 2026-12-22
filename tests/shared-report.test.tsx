const assert = {
  ok(value: unknown, message = 'Expected true') { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'Values differ') { if (actual !== expected) throw new Error(`${message}: ${actual} !== ${expected}`); },
  deepEqual(actual: unknown, expected: unknown, message = 'Structures differ') { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message); },
};
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { TOO_CLOSE_CALL, type Contest } from '../src/sim/types';
import type { PlayerInfo, TurnResolution } from '../src/shared/protocol';
import { buildSharedTurnReport, hasSharedReportDecisions, replaySharedReports, sharedPollClosingReplay, sharedReportReel } from '../src/ui/mp/shared-report';
import { MpClient } from '../src/ui/mp/client';
import { loadStaged, saveStaged } from '../src/ui/mp/session';
import { Broadcast } from '../src/ui/Broadcast';
import { Ctx } from '../src/ui/store';
import { captureStateCallResults } from '../src/ui/state-call-results';
import { buildTurnRecap, captureTurnRecapStart } from '../src/ui/turn-recap';

const players: PlayerInfo[] = [{ id: 'a', name: 'North Network', connected: true, host: true }, { id: 'b', name: 'South Network', connected: true, host: false }];
const source = generateScenario({ seed: 'SHARED-REPORT', network: players[0].name, humanRivals: [players[1].name], aiRivalCount: 0, modes: { pres: true, sen: true, hou: true }, assist: 'rookie', playMode: 'turn', turnMinutes: 5 });
type Spec = { id: string; kind?: Contest['kind']; ev?: number; closeT?: number };
const specs: Spec[] = [{ id: 'PRES-A', ev: 150 }, { id: 'PRES-B', ev: 119 }, { id: 'PRES_CD-C', kind: 'PRES_CD', ev: 1 }, { id: 'SEN-A', kind: 'SEN' }, { id: 'HOU-A', kind: 'HOU' }, { id: 'OPEN', closeT: 9999 }];
function fixture(you = 'a') {
  const scenario = structuredClone(source);
  scenario.network = players.find(p => p.id === you)!.name;
  scenario.rivals[0].name = players.find(p => p.id !== you)!.name;
  scenario.contests = specs.map(({ id, kind = 'PRES', ev = 1, closeT = 0 }) => {
    const contest = structuredClone(source.contests.find(c => c.kind === kind)!);
    return { ...contest, id, kind, ev, closeT };
  });
  for (const contest of scenario.contests) for (const unit of contest.units) unit.batches.at(-1)!.t += 10000;
  return new Game(scenario);
}
const call = (contestId: string, cand = 0) => ({ contestId, cand });
const entry: TurnResolution = { turn: 1, submissions: { b: [call('HOU-A'), call('SEN-A'), call('PRES-A'), call('PRES-B', 1)], a: [call('PRES-B'), call('PRES-A'), call('SEN-A'), call('PRES-A'), call('OPEN'), call('missing')] } };
const a = fixture(), b = fixture('b');
const before = JSON.stringify([...a.calls]);
assert.equal(buildSharedTurnReport(a, entry, a.t, 'a', players).calls.length, 0, 'submitted/staged picks remain hidden until accepted on resolution');
assert.equal(JSON.stringify([...a.calls]), before, 'report construction never creates calls');
const ra = replaySharedReports(a, [entry], 0, 'a', players, new Set([1]));
const rb = replaySharedReports(b, [entry], 0, 'b', players, new Set([1]));
assert.deepEqual(ra.reports, rb.reports, 'opposing viewers see the same order, candidates and network attribution');
const report = ra.reports[0];
assert.deepEqual(report.calls.map(c => c.key), ['PRES-A:0', 'PRES-B:0', 'PRES-B:1', 'SEN-A:0', 'HOU-A:0']);
assert.deepEqual(report.calls[0].networks.map(n => n.id), ['a', 'b'], 'matching network picks grouped');
assert.equal(report.calls[1].networks[0].id, 'a');
assert.equal(report.calls[2].networks[0].id, 'b', 'conflicting picks retain announcing network');
assert.equal(report.networkCallCount, 7, 'invalid, duplicate and polls-open picks excluded');
assert.equal(report.presidential.length, 0, 'different networks cannot combine EV to reach 270');
assert.ok(sharedReportReel(a, report).every(item => item.kind !== 'race' || a.byId.get(item.call.contestId)!.kind !== 'HOU'), 'House calls stay in summary');
const readSnapshot = JSON.stringify({ calls: [...a.calls], rivals: a.contests.map(c => c.rivalCalls), points: a.score() });
sharedReportReel(a, report); buildSharedTurnReport(a, entry, report.fromT, 'a', players);
assert.equal(JSON.stringify({ calls: [...a.calls], rivals: a.contests.map(c => c.rivalCalls), points: a.score() }), readSnapshot, 'presentation never changes calls, rival attribution or scores');

const duplicate = replaySharedReports(a, [entry], 1, 'a', players, new Set([1]));
assert.equal(duplicate.reports.length, 0, 'duplicate resolved messages stay silent');
const third: TurnResolution = { turn: 3, submissions: { a: [], b: [] } };
assert.equal(replaySharedReports(a, [third], 1, 'a', players, new Set([3])).applied, 1, 'gaps are not replayed prematurely');
const second: TurnResolution = { turn: 2, submissions: { a: [call('PRES-A'), call('PRES_CD-C')], b: [call('PRES-A')] } };
const secondA = replaySharedReports(a, [third, second], 1, 'a', players, new Set([2, 3]));
const secondB = replaySharedReports(b, [second, third], 1, 'b', players, new Set([2, 3]));
assert.deepEqual(secondA.reports, secondB.reports);
assert.equal(secondA.reports[0].calls.length, 1, 'old repeated call does not replay');
assert.equal(secondA.reports[0].presidential.length, 1);
assert.equal(secondA.reports[0].presidential[0].announcement.electoralVotes, 270, 'same network alone reaches 270 including split district');
assert.deepEqual(secondA.reports[0].presidential[0].networks.map(n => n.id), ['a']);
assert.equal(secondA.reports[1].calls.length, 0, 'empty turns have no projections');

const restored = fixture();
const history = replaySharedReports(restored, [entry, second], 0, 'a', players, new Set());
assert.equal(history.reports.length, 0, 'old history never autoplays');
assert.deepEqual(history.snapshots.at(-1), secondA.reports[0], 'active report reconnect reconstructs latest shared summary without live autoplay');
// A socket reconnect can deliver unseen history into an already-mounted runtime.
const mounted = fixture();
replaySharedReports(mounted, [entry], 0, 'a', players, new Set([1]));
const recovered = replaySharedReports(mounted, [entry, second], 1, 'a', players, new Set([1]));
assert.equal(recovered.reports.length, 0);
assert.deepEqual(recovered.snapshots[0], secondA.reports[0], 'unseen history is cached for active reconnect barrier');

// A projection must retain the returns available when the desks submitted, before
// this resolution reveals new batches, and throughout a replay of that report.
function countingFixture(you = 'a') {
  const game = fixture(you);
  // Recreate the scenario so the event schedule uses the same deliberate times.
  const scenario = structuredClone(game.scenario);
  for (const contest of scenario.contests) for (const unit of contest.units) {
    unit.batches.forEach((batch, index) => { batch.t = index === unit.batches.length - 1 ? 10_000 : 1 + index * 6; });
  }
  return new Game(scenario);
}
const countingA = countingFixture(), countingB = countingFixture('b');
const opening: TurnResolution = { turn: 1, submissions: { a: [], b: [] } };
for (const [game, you] of [[countingA, 'a'], [countingB, 'b']] as const) replaySharedReports(game, [opening], 0, you, players, new Set());
const atCall = captureStateCallResults(countingA.byId.get('PRES-A')!);
assert.ok(atCall.total > 0, 'snapshot fixture has reported returns before the call');
const callTurn: TurnResolution = { turn: 2, submissions: { a: [call('PRES-A')], b: [call('PRES-A')] } };
const countingReportA = replaySharedReports(countingA, [callTurn], 1, 'a', players, new Set([2])).reports[0];
const countingReportB = replaySharedReports(countingB, [callTurn], 1, 'b', players, new Set([2])).reports[0];
const frozenResults = countingReportA.calls[0].results;
assert.deepEqual(frozenResults, atCall, 'projection snapshots the exact public votes, counted share and expected vote at call time');
assert.ok(countingA.byId.get('PRES-A')!.total > atCall.total, 'new returns arrived during the resolution, independently of the saved call values');
assert.deepEqual(countingReportA, countingReportB, 'both desks see the same call-time returns and network attribution');
const remembered = JSON.stringify(frozenResults);
countingA.endTurn();
assert.equal(JSON.stringify(frozenResults), remembered, 'later counting cannot mutate an earlier projection snapshot');
assert.ok(frozenResults?.votes !== countingA.byId.get('PRES-A')!.votes, 'snapshot vote arrays do not alias mutable game returns');
const countingRejoin = countingFixture();
const rejoined = replaySharedReports(countingRejoin, [opening, callTurn], 0, 'a', players, new Set());
assert.deepEqual(rejoined.snapshots[1], countingReportA, 'reconnect deterministically reconstructs call-time values, not the latest vote count');
assert.equal(rejoined.reports.length, 0, 'reconstructed call snapshots never autoplay old history');

// Too-close declarations are explicit private decisions, then revealed collectively.
const closeA = countingFixture(), closeB = countingFixture('b');
for (const [game, you] of [[closeA, 'a'], [closeB, 'b']] as const) replaySharedReports(game, [opening], 0, you, players, new Set());
const beforeClose = [...closeA.byId.get('PRES-A')!.votes];
const closeEntry: TurnResolution = { turn: 2, submissions: { a: [call('PRES-A', TOO_CLOSE_CALL), call('PRES-A', TOO_CLOSE_CALL), call('OPEN', TOO_CLOSE_CALL)], b: [call('PRES-A', TOO_CLOSE_CALL), call('missing', TOO_CLOSE_CALL)] } };
assert.equal(buildSharedTurnReport(closeA, closeEntry, closeA.t, 'a', players).bulletin?.tooClose.length ?? 0, 0, 'staged status declarations remain private before resolution');
const closeReportA = replaySharedReports(closeA, [closeEntry], 1, 'a', players, new Set([2])).reports[0];
const closeReportB = replaySharedReports(closeB, [closeEntry], 1, 'b', players, new Set([2])).reports[0];
assert.deepEqual(closeReportA, closeReportB, 'all networks see identical explicit close projections');
assert.equal(closeReportA.calls.length, 0, 'close status never becomes a winner projection');
assert.equal(closeReportA.presidential.length, 0, 'close status never earns electoral votes toward 270');
assert.equal(closeA.calls.size, 0, 'the player winner ledger remains empty');
assert.equal(closeReportA.networkCallCount, 2, 'accepted status decisions count once per declaring network');
assert.deepEqual(closeReportA.bulletin?.tooClose[0].networks, players.map(player => player.name), 'matching status decisions group with explicit network attribution');
const byParty = new Map(closeA.byId.get('PRES-A')!.cands.map((candidate, index) => [candidate.party, beforeClose[index]]));
for (const row of closeReportA.bulletin!.tooClose[0].candidates) assert.equal(row.votes, byParty.get(row.candidate.party), 'close graphic retains decision-time vote totals');
assert.ok(sharedReportReel(closeA, closeReportA).every(item => item.kind === 'bulletin'), 'explicit status plays its close graphic, never a winner animation');
const frozenClose = JSON.stringify(closeReportA.bulletin);
const replaceClose: TurnResolution = { turn: 3, submissions: { a: [call('PRES-A')], b: [call('PRES-A', TOO_CLOSE_CALL)] } };
const replacement = replaySharedReports(closeA, [replaceClose], 2, 'a', players, new Set([3])).reports[0];
assert.equal(replacement.calls.length, 1, 'a later winner projection remains available after close status');
assert.equal(replacement.bulletin?.tooClose.length ?? 0, 0, 'repeating an older close declaration does not interrupt another turn');
assert.equal(JSON.stringify(closeReportA.bulletin), frozenClose, 'later decisions and returns cannot mutate the earlier status report');
const closeRejoin = replaySharedReports(countingFixture(), [opening, closeEntry], 0, 'a', players, new Set());
assert.deepEqual(closeRejoin.snapshots[1], closeReportA, 'rejoin reconstructs the same decision-time status report');
assert.equal(closeRejoin.reports.length, 0, 'reconnecting never auto-plays an old status graphic');

// Routine closings belong in the shared recap. Watching their graphic is an
// explicit replay that cannot repeat a status declaration or change the turn.
const mixedBulletinReport = {
  ...closeReportA,
  bulletin: {
    ...closeReportA.bulletin!,
    closings: [
      { state: 'NC', stateName: 'North Carolina', closeT: 90, offices: ['President', 'Governor'], races: 2 },
      { state: 'PA', stateName: 'Pennsylvania', closeT: 120, offices: ['President'], races: 1 },
    ],
  },
};
const frozenMixedReport = JSON.stringify(mixedBulletinReport);
const mixedReel = sharedReportReel(closeA, mixedBulletinReport);
assert.equal(mixedReel.length, 1, 'only the explicit status decision enters the automatic reel');
assert.ok(mixedReel[0].kind === 'bulletin', 'explicit status remains a bulletin graphic');
if (mixedReel[0].kind === 'bulletin') {
  assert.equal(mixedReel[0].bulletin.closings.length, 0, 'multiple closing times add no automatic countdown pages');
  assert.deepEqual(mixedReel[0].bulletin.tooClose, mixedBulletinReport.bulletin.tooClose, 'the decision-time status snapshot and network attribution survive');
}
const beforeOptionalReplay = JSON.stringify({ t: closeA.t, turn: closeA.turn, calls: [...closeA.calls], score: closeA.score() });
const optionalReplay = sharedPollClosingReplay(mixedBulletinReport)!;
assert.deepEqual(optionalReplay.closings, mixedBulletinReport.bulletin.closings, 'optional replay retains completed-interval closings');
assert.equal(optionalReplay.tooClose.length, 0, 'opening a poll graphic never replays a close-race declaration');
assert.equal(optionalReplay.fromT, mixedBulletinReport.fromT, 'optional graphic retains its original interval');
assert.equal(JSON.stringify(mixedBulletinReport), frozenMixedReport, 'reel and optional preview cannot mutate the collective recap');
assert.equal(JSON.stringify({ t: closeA.t, turn: closeA.turn, calls: [...closeA.calls], score: closeA.score() }), beforeOptionalReplay, 'opening optional poll graphics cannot advance the turn or change calls and score');
const closingsOnlyReport = { ...mixedBulletinReport, networkCallCount: 0, bulletin: { ...mixedBulletinReport.bulletin, tooClose: [] } };
assert.equal(sharedReportReel(closeA, closingsOnlyReport).length, 0, 'a poll-closing-only turn opens directly on its recap');
assert.equal(hasSharedReportDecisions(closingsOnlyReport), false, 'legacy rooms do not interrupt for poll closings alone');
assert.equal(hasSharedReportDecisions(mixedBulletinReport), true, 'legacy rooms still present explicit too-close decisions');
assert.equal(hasSharedReportDecisions(report), true, 'legacy rooms still present accepted winner decisions');
assert.equal(sharedPollClosingReplay(closeReportA), null, 'no poll replay is offered when the turn contains no closings');

// Multiple resolutions may arrive together (or a legacy room may keep counting
// during review). Each recap retains only its own finished interval.
function recapFixture(you = 'a') {
  const scenario = structuredClone(fixture(you).scenario);
  scenario.contests = scenario.contests.slice(0, 3).map((contest, index) => {
    const votes = contest.cands.map((_, candidate) => candidate === 0 ? 60 * (index + 1) : candidate === 1 ? 40 * (index + 1) : 0);
    return { ...contest, units: [{ ...contest.units[0], expected: 100 * (index + 1), batches: [{ t: 2 + index * 5, type: 0 as const, votes }] }], finalVotes: votes, winner: 0 };
  });
  return new Game(scenario);
}
const recapTurns = [1, 2, 3].map(turn => ({ turn, submissions: { a: [], b: [] } }));
const recapA = recapFixture(), recapB = recapFixture('b');
const recapReportsA = replaySharedReports(recapA, recapTurns, 0, 'a', players, new Set([1, 2, 3]));
const recapReportsB = replaySharedReports(recapB, recapTurns, 0, 'b', players, new Set([1, 2, 3]));
assert.deepEqual(recapReportsA.reports, recapReportsB.reports, 'opposing viewers see identical turn recaps');
assert.deepEqual(recapReportsA.reports.map(item => item.recap?.votesAdded), [100, 200, 300], 'each recap contains only votes added during its own turn');
assert.deepEqual(recapReportsA.reports.map(item => item.recap?.completed.map(contest => contest.id)), [['PRES-A'], ['PRES-B'], ['PRES_CD-C']], 'completed races are attributed to the turn that finished them');
assert.deepEqual(recapReportsA.reports.map(item => item.recap?.firstVotes.map(contest => contest.id)), [['PRES-A'], ['PRES-B'], ['PRES_CD-C']], 'first returns are attributed to their finished turn');
const frozenRecap = JSON.stringify(recapReportsA.reports[0].recap);
recapA.contests[0].title = 'A later title';
recapA.contests[0].total += 1_000_000;
assert.equal(JSON.stringify(recapReportsA.reports[0].recap), frozenRecap, 'later live state cannot rewrite a completed recap');
assert.deepEqual(replaySharedReports(recapFixture(), recapTurns, 0, 'a', players, new Set()).snapshots, recapReportsA.reports, 'history reconstruction restores the same recap snapshots');
const publicOnly = recapFixture();
const publicBefore = captureTurnRecapStart(publicOnly);
for (const contest of publicOnly.contests) {
  Object.defineProperty(contest, 'finalVotes', { get() { throw new Error('Recap read hidden final votes'); } });
  Object.defineProperty(contest, 'winner', { get() { throw new Error('Recap read hidden winner'); } });
}
assert.equal(buildTurnRecap(publicOnly, publicBefore).votesAdded, 0, 'recap construction reads only public returns');

const bad = { ...report, calls: report.calls.map(c => ({ ...c, incorrect: true })) };
assert.equal(sharedReportReel(a, bad).length, 0, 'known miscalls cannot show winner animation');

// Rival-only call graphics use an explicit display override, never the viewer's ledger.
const viewer = fixture();
const noop = () => {};
const html = renderToStaticMarkup(<Ctx.Provider value={{ game: viewer, selected: 'SEN-A', select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop, mp: null }}><Broadcast game={viewer} clean projection displayCall={{ candidateIndex: 1, network: 'South Network' }}/></Ctx.Provider>);
assert.ok(html.includes('South Network projects'));
assert.ok(html.includes('PROJECTED WINNER'));
assert.equal(viewer.calls.size, 0, 'rendering rival projection does not give the viewer a call');

// Actual WebSocket client only marks resolved messages live; progress does not reveal picks.
const stored = new Map<string, string>();
(globalThis as any).localStorage = { setItem(key: string, value: string) { stored.set(key, value); }, getItem(key: string) { return stored.get(key) ?? null; }, removeItem(key: string) { stored.delete(key); } };
saveStaged('TEST', 'a', 2, [call('PRES-A', TOO_CLOSE_CALL)]);
assert.deepEqual(loadStaged('TEST', 'a', 2), [call('PRES-A', TOO_CLOSE_CALL)], 'unsubmitted status declarations survive a same-turn refresh');
assert.equal(loadStaged('TEST', 'a', 3), null, 'old staged statuses cannot leak into the next turn');
saveStaged('TEST', 'a', 2, []);
assert.equal(loadStaged('TEST', 'a', 2), null, 'undo clears the staged status from persistent storage');
const client = new MpClient('TEST', 'North Network');
const receive = (message: unknown) => (client as any).handle(message);
receive({ type: 'progress', turn: 1, submitted: ['a'], deadline: null, report: null });
assert.equal(client.state.log.length, 0);
receive({ type: 'history', turns: [entry], currentTurn: 2 });
assert.equal(client.liveResolvedTurns.size, 0);
receive({ type: 'resolved', ...entry });
assert.equal(client.liveResolvedTurns.size, 0, 'duplicate history/resolved does not replay old report');
receive({ type: 'resolved', ...second });
assert.deepEqual([...client.liveResolvedTurns], [2]);
receive({ type: 'progress', turn: 3, submitted: [], deadline: null, report: { turn: 2, ready: ['b'] } });
assert.deepEqual(client.state.progress!.report, { turn: 2, ready: ['b'] });
console.log('Shared multiplayer report: grouping, opposing viewers, 270, read-only presentation and reconnect checks passed.');
