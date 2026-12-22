import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { PlayerInfo } from '../src/shared/protocol';
import { buildElectionBulletin, captureElectionBulletinStart, captureCloseRaceSnapshot, publiclyCalledContestIds, raceDeskStatus, type CloseRaceSnapshot } from '../src/ui/election-bulletins';
import { bulletinPages, ElectionBulletinGraphic } from '../src/ui/ElectionBulletinGraphic';
import { TooCloseGraphic } from '../src/ui/TooCloseGraphic';
import { replaySharedReports, sharedReportReel } from '../src/ui/mp/shared-report';

let assertions = 0;
const assert = {
  ok(value: unknown, message: string) { assertions++; if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message: string) { assertions++; if (actual !== expected) throw new Error(`${message}: ${actual} !== ${expected}`); },
  deepEqual(actual: unknown, expected: unknown, message: string) { assertions++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message); },
};
const players: PlayerInfo[] = [{ id: 'a', name: 'North', connected: true, host: true }, { id: 'b', name: 'South', connected: true, host: false }];
const base = generateScenario({ seed: 'BULLETIN-TEST', network: 'North', humanRivals: ['South'], aiRivalCount: 0, modes: { pres: true, sen: false, hou: false }, assist: 'rookie', playMode: 'turn', turnMinutes: 10 });
function fixture(you = 'a') {
  const scenario = structuredClone(base);
  scenario.network = you === 'a' ? 'North' : 'South';
  scenario.rivals[0].name = you === 'a' ? 'South' : 'North';
  scenario.contests = (['PRES', 'SEN', 'GOV', 'HOU'] as const).map(kind => {
    const contest = structuredClone(scenario.contests.find(item => item.state === 'IN')!);
    const votes = contest.cands.map((_, index) => index < 2 ? 500 : 0);
    const unit = { ...contest.units[0], expected: 2000, batches: [{ t: 6, type: 0 as const, votes }, { t: 20, type: 1 as const, votes }] };
    return { ...contest, id: `${kind}-IN`, title: `Indiana — ${kind}`, kind, closeT: 5, units: [unit], finalVotes: votes.map(vote => vote * 2), winner: 0 };
  });
  const future = structuredClone(scenario.contests[0]);
  future.id = 'PRES-NC'; future.state = 'NC'; future.stateName = 'North Carolina'; future.closeT = 60;
  future.units[0].batches.forEach(batch => { batch.t += 60; });
  scenario.contests.push(future);
  scenario.endT = 80;
  const game = new Game(scenario);
  game.t = 0;
  return game;
}

const game = fixture();
const before = captureElectionBulletinStart(game);
const contest = game.contests[0];
assert.equal(raceDeskStatus(contest, 0).key, 'polls-open', 'Polls-open races never get a close-race label');
assert.equal(raceDeskStatus(contest, 5).key, 'too-early', 'No returns remain too early');
assert.equal(buildElectionBulletin(game, before), null, 'Same-time call/speed/selection notifications do not create a bulletin');
game.endTurn();
const bulletin = buildElectionBulletin(game, before)!;
assert.equal(bulletin.closings.length, 1, 'Offices in one state share one closing card');
assert.deepEqual(bulletin.closings[0].offices, ['President', 'Senate', 'Governor', 'House'], 'All enabled offices are included');
assert.equal(bulletin.closings[0].races, 4, 'Closing reports correct number of races');
assert.ok(!bulletin.closings.some(state => state.state === 'NC'), 'A future poll closing never appears in the recap');
assert.equal(bulletin.fromT, 0, 'Snapshot records the interval start');
assert.equal(bulletin.toT, 10, 'Snapshot records the interval end');
const after = captureElectionBulletinStart(game);
game.endTurn();
assert.equal(buildElectionBulletin(game, after), null, 'Previously reported closings do not repeat next turn');

// A close margin may guide a decision, but only a recorded projection changes the label.
contest.unitsDone = 0; contest.pctIn = .5; contest.total = 1000;
contest.votes = contest.cands.map((_, index) => index === 0 ? 502 : index === 1 ? 498 : 0);
contest.model = { a: 0, b: 1, winner: 0, p: .62, projMargin: 30, projTotal: 2000, sd: 100, remaining: 1000, needs: .503 };
assert.equal(raceDeskStatus(contest, 10).key, 'too-early', 'A close count does not automatically project a too-close status');
assert.equal(raceDeskStatus(contest, 10, false, true).key, 'too-close', 'A recorded projection produces the too-close label');
contest.pctIn = .199;
assert.equal(raceDeskStatus(contest, 10).key, 'too-early', 'A narrow early batch is too early, not too close');
contest.pctIn = .5; contest.model.p = .999;
assert.equal(raceDeskStatus(contest, 10).key, 'ready', 'A confident model is not mislabeled too close merely for a narrow current count');
assert.equal(raceDeskStatus(contest, 10).label, 'TOO EARLY TO CALL', 'Desk readiness retains the uncalled broadcast designation until a projection is recorded');
contest.model.p = .62;
assert.equal(raceDeskStatus(contest, 10, true, true).key, 'projected', 'An accepted winner call takes precedence over a prior too-close projection');
contest.unitsDone = contest.units.length;
assert.equal(raceDeskStatus(contest, 10, false, true).key, 'complete', 'Finished counts supersede a prior too-close projection');
contest.unitsDone = 0;
Object.defineProperty(contest, 'winner', { get() { throw new Error('Read hidden winner'); } });
Object.defineProperty(contest, 'finalVotes', { get() { throw new Error('Read hidden votes'); } });
assert.equal(buildElectionBulletin(game, { t: 10, tooClose: new Set() }), null, 'Close evidence alone does not create an automatic animation');
const closeBulletin = {
  id: 'explicit-close-projection', fromT: game.t, toT: game.t, closings: [],
  tooClose: [captureCloseRaceSnapshot(game, contest)],
};
assert.deepEqual(closeBulletin.tooClose[0].candidates.map(person => person.candidate.party), ['R', 'D'], 'Republican remains left and Democrat right');
assert.equal(closeBulletin.tooClose[0].electoralVotes, contest.ev, 'Presidential snapshot includes the state electoral votes');
const original = JSON.stringify(closeBulletin);
contest.votes[0] += 500; contest.cands[0].name = 'Later name'; contest.ev = 538;
assert.equal(JSON.stringify(closeBulletin), original, 'Later returns, electoral values and name changes cannot alter old bulletin snapshots');
const html = renderToStaticMarkup(<ElectionBulletinGraphic bulletin={closeBulletin} year={2028} network="Decision Desk" onContinue={() => {}} autoAdvance={false}/>);
assert.ok(html.includes('TOO CLOSE TO CALL'), 'Close-race display renders its status');
assert.ok(html.includes('id="election-bulletin-title">TOO<br/>CLOSE<br/>TO CALL</h2>'), 'The center-column status labels the bulletin dialog');
assert.ok(!html.includes('PROJECTED WINNER'), 'Close status never presents a winner');
assert.ok(html.includes('>502</span>') && html.includes('>498</span>'), 'Close-race artwork keeps the reported vote numbers captured before later returns');
assert.ok(html.includes('>50.2</text>') && html.includes('>49.8</text>'), 'Percentages use the frozen reported vote total');
assert.ok(/class="tcc-difference"[^]*?>4<\/strong>/.test(html), 'The center column reports the frozen four-vote difference');
assert.ok(!html.includes('Later name') && !html.includes('>538</b>'), 'Current names and electoral values cannot leak into a past bulletin');
assert.ok(!html.includes('<audio') && !html.includes('<iframe'), 'Bulletin component has no unsolicited audio/player');
const closingHtml = renderToStaticMarkup(<ElectionBulletinGraphic bulletin={{ ...bulletin, tooClose: [] }} year={2028} network="Decision Desk" onContinue={() => {}}/>);
assert.ok(closingHtml.includes('POLLS CLOSED') && closingHtml.includes('Indiana'), 'Closing display names states whose polls closed');
assert.ok(!closingHtml.includes('North Carolina'), 'Closing artwork does not leak future closings');
assert.ok(!closingHtml.includes('<audio') && !closingHtml.includes('<iframe'), 'Poll-closing bulletin has no unsolicited audio/player');

// Each closing replay must use its actual time, even when one turn crosses
// multiple closing times. Close-race comparisons need a full screen each.
const multiRaceBulletin = {
  ...bulletin,
  fromT: 50, toT: 100,
  closings: [
    { state: 'NC', stateName: 'North Carolina', closeT: 90, offices: ['President'], races: 1 },
    { state: 'IN', stateName: 'Indiana', closeT: 60, offices: ['President', 'Senate'], races: 2 },
    { state: 'GA', stateName: 'Georgia', closeT: 60, offices: ['President'], races: 1 },
  ],
  tooClose: [closeBulletin.tooClose[0], { ...closeBulletin.tooClose[0], id: 'SEN-GA', kind: 'SEN' as const, state: 'GA', stateName: 'Georgia', electoralVotes: undefined }],
};
const pages = bulletinPages(multiRaceBulletin);
assert.equal(pages.length, 4, 'Two closing times and two close races produce four report pages');
assert.deepEqual(pages.map(page => page.kind), ['closings', 'closings', 'too-close', 'too-close'], 'Closing replays precede individual close-race boards');
assert.deepEqual(pages.filter(page => page.kind === 'closings').map(page => ({ time: page.states[0].closeT, states: page.states.map(state => state.state) })), [
  { time: 60, states: ['IN', 'GA'] }, { time: 90, states: ['NC'] },
], 'States are grouped by their actual closing time and replayed chronologically');
assert.deepEqual(pages.filter(page => page.kind === 'too-close').map(page => page.race.id), ['PRES-IN', 'SEN-GA'], 'Every close race gets one independent page');
const manyStates = Array.from({ length: 13 }, (_, index) => ({ ...multiRaceBulletin.closings[1], state: `S${index}`, stateName: `State ${index}` }));
const crowdedPages = bulletinPages({ ...bulletin, closings: manyStates, tooClose: [] });
assert.deepEqual(crowdedPages.map(page => page.kind === 'closings' ? page.states.length : 0), [12, 1], 'A large simultaneous closing stays readable across bounded pages');
assert.deepEqual(crowdedPages.flatMap(page => page.kind === 'closings' ? page.states.map(state => state.state) : []), manyStates.map(state => state.state), 'Paging preserves every simultaneous closing exactly once');

// Deliberately supply Democrat-first input and misleading share fields. Party
// position and visible percentages must follow the frozen vote count instead.
const democrat = closeBulletin.tooClose[0].candidates.find(person => person.candidate.party === 'D')!.candidate;
const republican = closeBulletin.tooClose[0].candidates.find(person => person.candidate.party === 'R')!.candidate;
const referenceRace: CloseRaceSnapshot = {
  id: 'PRES-GA', state: 'GA', stateName: 'Georgia', title: 'Georgia — President', kind: 'PRES',
  pctIn: .99, total: 5_000_000, electoralVotes: 16,
  candidates: [
    { candidate: { ...democrat, name: 'Joe Biden', last: 'Biden' }, votes: 2_471_982, share: .15 },
    { candidate: { ...republican, name: 'Donald Trump', last: 'Trump' }, votes: 2_457_925, share: .85 },
  ],
};
const referenceBefore = JSON.stringify(referenceRace);
const referenceHtml = renderToStaticMarkup(<TooCloseGraphic race={referenceRace} year={2020} ready/>);
assert.ok(referenceHtml.includes('tcc-candidate-left" data-party="R"') && referenceHtml.includes('tcc-candidate-right" data-party="D"'), 'A leading Democrat stays on the right despite Democrat-first share order');
assert.ok(referenceHtml.indexOf('Donald Trump, 49.2 percent') < referenceHtml.indexOf('Joe Biden, 49.4 percent'), 'The left-to-right comparison uses the captured vote counts');
assert.ok(referenceHtml.includes('>2,457,925</span>') && referenceHtml.includes('>2,471,982</span>') && referenceHtml.includes('>14,057</strong>'), 'The reference frame shows exact votes and their difference');
assert.ok(referenceHtml.includes('class="tcc-electoral"><b>16</b>') && referenceHtml.includes('99.0 percent of expected votes counted'), 'The state electoral value and reporting percentage appear in the header');
assert.equal(JSON.stringify(referenceRace), referenceBefore, 'Rendering the comparison cannot reorder or modify its saved snapshot');
const senateHtml = renderToStaticMarkup(<TooCloseGraphic race={multiRaceBulletin.tooClose[1]} year={2028} ready/>);
assert.ok(senateHtml.includes('class="tcc-office">Senate</div>') && !senateHtml.includes('ELECTORAL'), 'Senate close-race boards identify the office without presidential electoral votes');

const a = fixture(), b = fixture('b');
const entry = { turn: 1, submissions: { a: [], b: [] } };
const ra = replaySharedReports(a, [entry], 0, 'a', players, new Set([1]));
const rb = replaySharedReports(b, [entry], 0, 'b', players, new Set([1]));
assert.deepEqual(ra.reports, rb.reports, 'Both multiplayer networks receive identical completed-turn updates');
assert.ok(ra.reports[0].bulletin?.closings.length, 'A multiplayer no-call turn preserves poll closings in its recap');
assert.equal(sharedReportReel(a, ra.reports[0]).length, 0, 'Poll closings alone never force a cutscene before the shared recap');
assert.equal(replaySharedReports(a, [entry], 1, 'a', players, new Set([1])).reports.length, 0, 'Duplicate resolution never plays the bulletin again');
const rejoined = replaySharedReports(fixture(), [entry], 0, 'a', players, new Set());
assert.equal(rejoined.reports.length, 0, 'Reconnect rebuilds silently');
assert.deepEqual(rejoined.snapshots[0].bulletin, ra.reports[0].bulletin, 'Reconnect preserves exactly the same completed-turn bulletin');
a.call(a.contests[0].id, 0);
b.applyRemoteCalls(0, [{ contestId: b.contests[0].id, cand: 0 }]);
assert.deepEqual([...publiclyCalledContestIds(a)], [...publiclyCalledContestIds(b)], 'Shared no-projection exclusions are independent of the viewer');
const primary = fixture(); primary.scenario.primary = { config: { version: 3, party: 'D', candidates: ['One', 'Two'] }, startDate: '2028-01-10', totalDelegates: 4000, needed: 2001 };
primary.t = 10;
const primaryBulletin = buildElectionBulletin(primary, { t: 0, tooClose: new Set() });
assert.ok(primaryBulletin && primaryBulletin.closings.length > 0, 'Primary-season poll closings enter the poll-closing flow');
assert.ok(primaryBulletin!.closings.every(state => state.offices.every(office => office === 'Democratic primary')), 'Primary-season closings name the party primary, not a general-election office');
console.log(`Election bulletins: ${assertions} status, snapshot, multiplayer, accessibility markup and replay checks passed.`);
