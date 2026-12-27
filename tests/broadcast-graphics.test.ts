import type { BoardKind } from '../src/ui/broadcast-graphics-types';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { makeOnAir } from '../src/ui/broadcaster-onair';
import { airableShot, boardOffered, asWeStand, boardData, closestRaces, comingUp, justClosed, preShowWatch, preShowSummaryEvent, deskFlagEvents, deskWatchIds, emptyTracker, eventChannel, pickups, scanEvents, stateRoundup, stillCounting, topOfHour, watchlist } from '../src/ui/broadcast-graphics';
import type { NightEventKind } from '../src/ui/broadcast-graphics-types';
import { deskMarkReason, type DeskMarks } from '../src/ui/desk-marks';
import { raceTag } from '../src/ui/observer-rundown-slides';
import type { Contest } from '../src/sim/types';

import { ratingLabel } from '../src/ui/format';
import { SOLO_GENERATION_VERSION } from '../src/ui/lab';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const makeGame = (seed: string) => new Game(generateScenario({ seed, network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const discovered = new Map<NightEventKind, number>();

{
  const game = makeGame('BCR-GFX-baseline');
  game.t = 0;
  const onAir = makeOnAir(game);
  const [sen, gov, heldHouse, openHouse, flippedHouse, pres, district] = [
    game.contests.find(c => c.kind === 'SEN')!,
    game.contests.find(c => c.kind === 'GOV')!,
    ...game.contests.filter(c => c.kind === 'HOU').slice(0, 3),
    game.contests.find(c => c.kind === 'PRES' && c.ev > 1)!,
    game.contests.find(c => c.kind === 'PRES_CD')!,
  ];
  const race = onAir.game.contests.find(c => c.units.length > 12 && c.kind === 'PRES')!;
  const read = () => boardData('countyVote', game, onAir.game, { contestId: race.id });
  const before = read();
  if (before.kind !== 'countyVote') throw new Error('Wrong board');
  ok(before.data.rows.length === 10 && before.data.rows.every((row, i, rows) =>
    !i || row.remaining <= rows[i - 1].remaining), 'Ten largest estimates first');
  const unit = race.units[0];
  const saved = { ...unit };
  unit.batches = unit.batches.map(batch => ({ ...batch, votes: [999999, 0] }));
  ok(JSON.stringify(read()) === JSON.stringify(before), 'Future results cannot change the board');
  unit.expected = 10000000;
  unit.expShare = [.5, .3, .2];
  unit.total = 5000000;
  unit.repT = [[5000000], [0], [0]];
  const updated = read();
  const top = updated.kind === 'countyVote' && updated.data.rows[0];
  ok(top && top.reported === 5000000 && top.remaining === 5000000 &&
    top.mix.join() === '0,0.6,0.4', 'Reported early votes leave Election Day and late votes');
  unit.done = unit.batches.length;
  const finished = read();
  ok(finished.kind === 'countyVote' && finished.data.rows[0].remaining < 5000000, 'Finished county leaves the table');
  Object.assign(unit, saved);
  const types = () => boardData('voteType', game, onAir.game, { contestId: race.id });
  const none = types();
  ok(none.kind === 'voteType' && none.data.rows.every(row => row.counted === 0 && row.share === null) && none.data.note === null, 'Nothing reported yet');
  const kept = { total: race.total, votes: race.votes };
  unit.repT = [race.cands.map((_, i) => i ? 40 : 60), race.cands.map(() => 0), race.cands.map(() => 0)];
  unit.batches = unit.batches.map(batch => ({ ...batch, votes: batch.votes.map(() => 999999) }));
  race.votes = unit.repT[0].slice();
  race.total = race.votes.reduce((a, b) => a + b, 0);
  const counted = types();
  ok(counted.kind === 'voteType' && counted.data.rows[0].counted === race.total && counted.data.rows[0].share === 1 && counted.data.rows[1].counted === 0, 'Reported vote by type only');
  ok(counted.kind === 'voteType' && counted.data.rows.every(row => row.expected !== null && row.left >= 0) && counted.data.note?.includes('expectations'), 'Expected mix and shift');
  Object.assign(unit, saved);
  Object.assign(race, kept);
{
  const mood = boardData('voterMood', game, onAir.game);
  ok(mood.kind === 'voterMood' && mood.data.approval === game.scenario.env.approval && mood.data.issues.length === game.scenario.env.topIssues.length && mood.data.issues.every((row, i, rows) => !i || row.pct <= rows[i - 1].pct), 'Approval and issues from the scenario, biggest first');
}
const removed = { kind: 'board', board: 'rivalCalls' } as unknown as Parameters<typeof airableShot>[0];
ok(airableShot(removed, game) === null && !boardOffered('rivalCalls' as BoardKind, game), 'a saved pin for a removed graphic never airs');
  const opened = asWeStand(onAir.game);
  const senate = opened.chambers.find(c => c.chamber === 'SEN')!;
  ok(opened.callsAired === 0 && senate.d + senate.r > 0, 'Senate holdovers appear before the first aired call');
  for (const c of [sen, gov, heldHouse, openHouse, flippedHouse, pres, district]) {
    const dem = c.cands.findIndex(candidate => candidate.party === 'D');
    const rep = c.cands.findIndex(candidate => candidate.party === 'R');
    c.incumbentParty = c === openHouse ? null : c === heldHouse || c === pres || c === district ? 'D' : 'R';
    c.open = c === openHouse;
    const prior = c === flippedHouse ? dem : rep;
    c.priorState = c.cands.map((_, i) => i === prior ? 1 : 0);
    game.calls.set(c.id, { contestId: c.id, cand: dem, t: game.t, verdict: 'pending', pctIn: .75, points: 0 });
  }
  ok(pickups(onAir.game).rows.length === 0, 'unaired calls do not appear as pickups');
  const aired = [sen, gov, heldHouse, openHouse, flippedHouse, district];
  onAir.air(aired.map(c => c.id));
  const stand = asWeStand(onAir.game);
  const president = stand.chambers.find(c => c.chamber === 'PRES')!;
  ok(president.d === district.ev, 'the board counts aired electoral votes, including district votes');
  onAir.air([pres.id]);
  ok(asWeStand(onAir.game).chambers.find(c => c.chamber === 'PRES')?.d === pres.ev + district.ev, 'airing a state adds all of its electoral votes');
  for (const c of stand.chambers) ok([c.d, c.r, c.other].join() === (c.chamber === 'PRES' ? [district.ev, 0, 0] : onAir.game.tally(c.chamber).called).join(), `${c.label} uses the on-air tally`);
  const board = pickups(onAir.game);
  const expected = [sen, gov, flippedHouse, pres, district].map(c => c.id).sort().join();
  ok(board.rows.map(r => r.contestId).sort().join() === expected, 'only actual seat flips and presidential shifts count as pickups');
  ok(board.net.HOU?.D === 1 && board.net.HOU.R === -1, 'the House net changes only for the flipped seat');
  const senatePickups = boardData('pickups', game, onAir.game, { office: 'SEN' });
  ok(senatePickups.kind === 'pickups' && senatePickups.office === 'SEN' &&
    senatePickups.data.rows.map(row => row.contestId).join() === sen.id &&
    Object.keys(senatePickups.data.net).join() === 'SEN', 'office filtering scopes pickup rows and net changes');
  const presidentPickups = boardData('pickups', game, onAir.game, { office: 'PRES' });
  ok(presidentPickups.kind === 'pickups' && presidentPickups.data.rows.map(row => row.contestId).sort().join() === [pres.id, district.id].sort().join(),
    'the President filter includes electoral districts');
  ok(scanEvents(emptyTracker(), game, onAir.game).events.filter(e => e.kind === 'flip').map(e => e.contestId).sort().join() === expected, 'flip events share the board baseline');
}

{
  const game = makeGame('BCR-GFX-flags');
  const onAir = makeOnAir(game);
  const [senClose, senWide] = game.contests.filter(c => c.kind === 'SEN');
  const gov = game.contests.find(c => c.kind === 'GOV')!;
  const [house, houseStar] = game.contests.filter(c => c.kind === 'HOU');
  const pres = game.contests.find(c => c.kind === 'PRES' && c.ev > 5)!;
  const district = game.contests.find(c => c.kind === 'PRES_CD')!;
  const returns = (contest: Contest, leaderVotes: number, pctIn = .5) => {
    contest.votes = contest.cands.map((_, i) => i === 0 ? leaderVotes : i === 1 ? 100 - leaderVotes : 0);
    contest.total = 100;
    contest.pctIn = pctIn;
  };
  returns(senClose, 50);
  returns(senWide, 51);
  returns(pres, 54);
  returns(district, 50);
  returns(house, 50, .29);
  returns(houseStar, 54, .1);
  game.starred.add(houseStar.id);
  game.t = 240.5;
  const flags: DeskMarks = {
    [senClose.id]: { close: 0, long: game.t },
    [senWide.id]: { long: game.t },
    [gov.id]: { almost: game.t },
    [house.id]: { flip: game.t },
    [houseStar.id]: { doubt: game.t },
    [pres.id]: { flip: game.t },
    [district.id]: { doubt: game.t },
  };
  const events = deskFlagEvents({}, flags, game, onAir.game);
  const senateFlag = events.find(event => event.contestId === senClose.id)!;
  ok(senateFlag.kind === 'deskFlag' && senateFlag.flag === 'close' && senateFlag.t === game.t, 'a first watch mark emits one desk flag at the current sim time');
  ok(senateFlag.headline === `DESK FLAGS · ${raceTag(senClose)} · Close race` && senateFlag.detail === deskMarkReason(game, senClose, 'close'), 'a desk flag names the race, the mark, and its reason');
  ok(events.length === 5 && !events.some(event => event.contestId === house.id || event.contestId === gov.id), 'non-watch marks and unstarred House races below 30% counted do not notify');
  ok(events.some(event => event.contestId === houseStar.id), 'a starred House race can notify outside the House cutoffs');
  returns(house, 51, .3);
  ok(deskFlagEvents({}, flags, game, onAir.game).every(event => event.contestId !== house.id), 'a 2-point House margin is too wide');
  returns(house, 50, .3);
  ok(deskFlagEvents({}, flags, game, onAir.game).some(event => event.contestId === house.id), 'a House race within 2 points qualifies at 30% counted');
  ok(deskFlagEvents(flags, flags, game, onAir.game).length === 0, 'unchanged marks do not repeat a notification');
  const closeOnly: DeskMarks = { [senClose.id]: { close: game.t } };
  const flipOnly: DeskMarks = { [senClose.id]: { flip: game.t } };
  ok(deskFlagEvents(closeOnly, flipOnly, game, onAir.game).length === 0, 'a switch between watch marks emits no second notification');
  ok(deskFlagEvents(closeOnly, {}, game, onAir.game).length === 0, 'clearing a mark emits no notification');
  game.t++;
  const [repeat] = deskFlagEvents({ [senClose.id]: { almost: game.t } }, flipOnly, game, onAir.game);
  ok(repeat?.flag === 'flip' && repeat.id !== senateFlag.id, 'a returning watch flag has a fresh id');
  ok(deskFlagEvents({}, flipOnly, game, onAir.game)[0]?.id === repeat.id, 'rescanning the same occurrence produces the same id');

  flags[gov.id] = { long: game.t };
  const expected = [pres, district, senClose, senWide, gov, house, houseStar].map(c => c.id);
  const order = deskWatchIds(flags, onAir.game);
  ok(order.join() === expected.join(), 'the desk orders by presidential EV, office, then closest margin');
  const board = boardData('watchlist', game, onAir.game, { watchlist: [houseStar.id, houseStar.id, senWide.id], deskWatch: order });
  if (board.kind !== 'watchlist') throw new Error('expected watchlist');
  const [star, dual, desk] = board.data.rows;
  ok(board.data.rows.length === expected.length && [star.contestId, dual.contestId, desk.contestId].join() === [houseStar.id, senWide.id, pres.id].join(), 'watchlist de-duplicates flags and keeps starred rows first');
  ok([star, dual, desk].every(row => row.status && !('flaggedBy' in row) && !('deskStatus' in row) && !('deskMark' in row)), 'watchlist rows carry only the public status');
  const senateWatch = boardData('watchlist', game, onAir.game, { office: 'SEN', watchlist: [houseStar.id, senWide.id], deskWatch: order});
  ok(senateWatch.kind === 'watchlist' && senateWatch.office === 'SEN' &&
    senateWatch.data.rows.map(row => row.contestId).join() === [senWide.id, senClose.id].join(),
    'the office filter keeps matching stars and desk flags in their original order');
  const activeHouse = game.contests.filter(c => c.kind === 'HOU').slice(0, 12);
  activeHouse.forEach(c => returns(c, 50));
  const houseClosest = boardData('closest', game, onAir.game, { office: 'HOU' });
  ok(houseClosest.kind === 'closest' && houseClosest.office === 'HOU' && houseClosest.data.rows.length === activeHouse.length &&
    houseClosest.data.rows.every(row => row.kind === 'HOU'), 'the closest board keeps all matching races available for paging');
  senClose.closeT = 0;
  const closeRow = watchlist(game, onAir.game, [], [senClose.id]).rows[0];
  ok(closeRow.status === 'TOO EARLY TO CALL', 'a close uncalled race reads like any uncalled race');

  for (const c of [houseStar, pres]) game.calls.set(c.id, { contestId: c.id, cand: 0, t: game.t, verdict: 'pending', pctIn: c.pctIn, points: 0 });
  ok(deskWatchIds(flags, onAir.game).includes(houseStar.id), 'unaired calls stay on the desk watchlist');
  onAir.air([houseStar.id, pres.id]);
  ok(!deskWatchIds(flags, onAir.game).some(id => id === houseStar.id || id === pres.id), 'an on-air call clears the desk watch flag');
  ok(deskFlagEvents({}, flags, game, onAir.game).every(event => event.contestId !== houseStar.id && event.contestId !== pres.id), 'the desk does not notify for a race already called on air');
  const afterCall = watchlist(game, onAir.game, [houseStar.id], order).rows;
  ok(afterCall[0].called && afterCall[0].status === 'CALLED', 'an aired star shows the aired status');
  ok(!afterCall.some(row => row.contestId === pres.id), 'an aired race flagged only by the desk leaves the board');
}

{
  const game = new Game(generateScenario({ seed: 'DEMO-1', network: 'Decision Desk', assist: 'analyst', playMode: 'live',
    modes: { pres: true, sen: true, gov: true, hou: true }, observer: {}, generationVersion: SOLO_GENERATION_VERSION, houseGeographyVersion: 2 }));
  const air = makeOnAir(game);
  const preShow = preShowWatch(game);
  const ids = preShow.map(race => race.contestId);
  const expected = game.contests.filter(c => c.kind !== 'PRES_CD' && (ratingLabel(c) === 'Toss-up' || (c.kind !== 'HOU' && ratingLabel(c).startsWith('Lean'))));
  ok(ids.length > 0 && ids.length === expected.length && expected.every(c => ids.includes(c.id)), 'the pre-show watchlist follows the race board ratings');
  ok(preShowSummaryEvent(game, ids).headline === `${ids.length} RACES TO WATCH TONIGHT`, 'the summary counts the pre-show picks');
  const watched = game.byId.get(ids[0])!;
  ok(watchlist(game, air.game, [], ids).rows[0].status === 'POLLS OPEN', 'the watchlist displays the pre-show poll status');
  watched.total = 100;
  watched.votes = watched.cands.map((_, index) => index === 0 ? 55 : index === 1 ? 45 : 0);
  watched.pctIn = .3;
  ok(!deskWatchIds({}, air.game, { preShow: ids }).includes(watched.id), 'the desk drops a lopsided pre-show pick');
  const marks: DeskMarks = { [watched.id]: { long: 0 } };
  ok(deskWatchIds(marks, air.game, { preShow: ids }).includes(watched.id), 'a live desk flag keeps a pre-show pick');
  ok(!deskWatchIds(marks, air.game, { preShow: ids, hidden: new Set([watched.id]) }).includes(watched.id), 'producer hide overrides the desk');
  // A night with no squeakers: every race counted and lopsided, and no live flags.
  for (const c of air.game.contests) { c.total = 100; c.votes = c.cands.map((_, index) => index === 0 ? 70 : index === 1 ? 30 : 0); c.pctIn = .6; }
  const quiet = deskWatchIds({}, air.game, { preShow: ids });
  ok(quiet.length === 5, 'the desk always watches the five closest uncalled races');
  ok(!deskWatchIds({}, air.game, { preShow: ids, hidden: new Set([quiet[0]]) }).includes(quiet[0]), 'a hidden race is not topped back up');

  const closings = [...new Set(game.contests.map(c => c.closeT))].sort((a, b) => a - b);
  const [first, second] = closings;
  game.t = first - 1;
  ok(justClosed(game, air.game) === null, 'just-closed is empty before the first closing');
  ok(justClosed(game, air.game, first)?.closeT === first, 'a producer can ready the board for an explicitly selected closing');
  game.t = first;
  const race = game.contests.find(c => c.closeT === first && c.kind === 'PRES')!;
  game.calls.set(race.id, { contestId: race.id, cand: 0, t: first, verdict: 'pending', pctIn: 0, points: 0 });
  const board = justClosed(game, air.game)!;
  ok(board.closeT === first && board.states.some(state => state.houseSeats > 0), 'just-closed selects the first group and summarizes House races');
  ok(board.projectedAtClose === 0 && board.states.flatMap(state => state.races).every(row => !row.status.startsWith('PROJECTED')), 'the board hides unaired calls');
  air.air([race.id]);
  const named = justClosed(game, air.game)!;
  ok(named.projectedAtClose === 1 && named.states.flatMap(state => state.races).some(row => row.status === `PROJECTED ${race.cands[0].name}`), 'airing a call at close updates the board');
  ok(justClosed(game, air.game, first, new Map([[race.id, first + 1]]))?.projectedAtClose === 0, 'a call aired later does not count as projected at the close');
  game.t = second;
  const earlier = boardData('justClosed', game, air.game, { closeT: first });
  ok(justClosed(game, air.game)?.closeT === second && earlier.kind === 'justClosed' && earlier.data?.closeT === first, 'the board defaults to the latest group and accepts a past closing');
}

for (const seed of ['BCR-GFX-1', 'BCR-GFX-2']) {
  const game = makeGame(seed), onAir = makeOnAir(game); let tracker = emptyTracker();
  const ids = new Set<string>(); let midChecked = false;
  for (let guard = 0; !game.isFinished() && guard < 30000; guard++) {
    game.stepNextBatch();
    const justCalled = [...game.calls].filter(([id, call]) => call.verdict !== 'retracted' && !onAir.isAired(id)).map(([id]) => id);
    onAir.air(justCalled);
    const result = scanEvents(tracker, game, onAir.game); tracker = result.tracker;
    for (const event of result.events) {
      ok(event.t >= 0, 'events do not precede 6 PM');
      ok(!ids.has(event.id), `event ${event.id} is emitted once`); ids.add(event.id);
      discovered.set(event.kind, (discovered.get(event.kind) ?? 0) + 1);
    }
    if (!midChecked && game.t > 240) {
      const closest = closestRaces(game, onAir.game), counted = stillCounting(game, onAir.game), coming = comingUp(game), stand = asWeStand(onAir.game), pickupRows = pickups(onAir.game);
      ok(Array.isArray(closest.rows) && closest.rows.every((r,i,a)=>i===0||a[i-1].marginPct<=r.marginPct), 'closest races sort by margin');
      const impact = (row: typeof counted.rows[number]) => {
        const race = game.byId.get(row.contestId)!;
        const weight = race.kind === 'HOU' ? 1 : race.kind === 'SEN' || race.kind === 'GOV' ? 10 : race.ev;
        return weight * (1 - row.marginPct / 100) * (1 - row.pctIn);
      };
      ok(counted.rows.length <= 6 && counted.rows.every((row, i, all) => (!i || impact(all[i - 1]) >= impact(row)) &&
        row.leader.votes > 0 && row.remainingVotes > 0 && row.pctIn < 1 && !onAir.game.calls.has(row.contestId)), 'Still counting ranks up to six uncalled races with outstanding votes by impact');
      ok(counted.rows.every(row => row.requiredShare === null || Math.abs(row.requiredShare -
        (row.remainingVotes + row.leader.votes - row.runnerUp!.votes + 1) / (2 * row.remainingVotes)) < 1e-9), 'trailing candidate needs over half of the remaining top-two vote');
      ok(coming === null || coming.closeT > game.t, 'coming up selects a future poll close');
      ok(stand.chambers.length === 4 && stand.t === game.t && pickupRows.rows.every((r,i,a)=>i===0||a[i-1].t>=r.t), 'standing and pickup board shapes/order');
      ok(topOfHour(game,onAir.game,0).toT === game.t && watchlist(game,onAir.game,game.contests.slice(0,3).map(c=>c.id)).rows.length === 3, 'top-of-hour and watchlist shapes');
      const state = game.contests.find(c=>!c.primary)?.state ?? '';
      ok(stateRoundup(game,onAir.game,state).rows.every((r,i,a)=>i===0||(['PRES','SEN','GOV','HOU'].indexOf(a[i-1].kind)<=['PRES','SEN','GOV','HOU'].indexOf(r.kind))), 'state roundup race order');
      ok(boardData('topOfHour',game,onAir.game).kind==='topOfHour' && boardData('watchlist',game,onAir.game).kind==='watchlist' && boardData('stateRoundup',game,onAir.game).kind==='stateRoundup', 'boardData dispatches with defaults');
      midChecked = true;
    }
  }
  ok(game.isFinished(), `${seed} completes`);
  const end = scanEvents(tracker,game,onAir.game); ok(end.events.length===0,'a repeated final scan emits no duplicate events');
  ok(boardData('asWeStand',game,onAir.game).kind==='asWeStand' && boardData('comingUp',game,onAir.game).kind==='comingUp', 'end-of-night board dispatch works');
}
for (const kind of ['flip','leadChange','voteDrop','milestone'] as NightEventKind[]) ok((discovered.get(kind)??0)>0, `full night produces ${kind}`);
ok(eventChannel('voteDrop')==='votes' && eventChannel('flip')==='events' && eventChannel('deskFlag')==='desk', 'events use the right feed channel');
console.log(`event counts: ${JSON.stringify(Object.fromEntries(discovered))}`);
console.log(`broadcast graphics tests passed (${checks} checks)`);
