import { boardData, hasBoardContent, closestRaces, stillCounting, comingUp, justClosed, stateRoundup, watchlist, primaryNightData, delegateCountData, topOfHour } from '../src/ui/broadcast-graphics';
import { CycleGame } from '../src/sim/cycle-game';
import { cyclePartyStandings } from '../src/sim/primary';
import { emptyFeed } from '../src/ui/broadcaster-feed';
import { releaseHoldForPlay } from '../src/ui/broadcaster-play';
import { stepClock } from '../src/ui/broadcaster-clock';
import { expireNights, finishedPrimaryNight, nextNightStop, nextPrimaryNightJump, nightAt, primaryFeedItems, skipDeadTime } from '../src/ui/broadcaster-primary';
import { NIGHT_OPEN_LEAD_MIN, primaryNights } from '../src/ui/primary-schedule';
import { autoShot, randomRaceCandidates, randomStateCandidates, resolveSource } from '../src/ui/broadcaster-autofeed';
import { slidesFor } from '../src/ui/ObserverPrimaryRundown';
import { crawlItems } from '../src/ui/observer-ticker';
import type { BoardKind } from '../src/ui/broadcast-graphics-types';
import { emptyTracker, scanEvents } from '../src/ui/broadcast-graphics';
import { makeOnAir } from '../src/ui/broadcaster-onair';
import { deskStatus } from '../src/ui/desk-marks';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }

function makeGame() {
  return CycleGame.start({
    seed: 'BCR-PRIMARY',
    cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' },
    modes: { pres: true, sen: false, hou: false },
    network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {},
  }).primary;
}

// Walking the whole season: each finished night offers exactly the next one, and jumping there keeps results.
{
  const season = makeGame();
  const calendar = primaryNights(season);
  ok(finishedPrimaryNight(season) === null, 'no offer before the first night has been counted');
  for (let i = 0; i < calendar.length - 1; i++) {
    const next = calendar[i + 1]!;
    const nextOpen = next.closeT - NIGHT_OPEN_LEAD_MIN;
    season.fastForward(nextOpen - 1e-3);
    const over = finishedPrimaryNight(season);
    ok(over, `night ${i + 1} wraps before the next one opens`); if (!over) continue;
    ok(over.date === calendar[i]!.date && over.next.date === next.date, `night ${i + 1} offers night ${i + 2}`);
    const calls = () => season.contests.filter(c => c.primary!.date === over.date).map(c => season.deskCallFor(c.id)?.cand ?? '-').join();
    const before = calls();
    season.fastForward(nextOpen);
    ok(finishedPrimaryNight(season) === null, 'the offer is gone once the next night opens');
    ok(before.split(',').every((cand, k) => cand === '-' || calls().split(',')[k] === cand), 'calls made on the night stand after the jump');
  }
  season.fastForward(1e9);
  ok(finishedPrimaryNight(season) === null, 'the last night leads to the season-complete step, not another night');
}

// The clock holds for the first primary night, and not before it.
const game = makeGame();
const slotGame = makeGame();
const primaryRace = slotGame.contests.find(contest => contest.primary && !contest.primary.downBallot)!;
slotGame.t = primaryRace.closeT;
primaryRace.total = 100; primaryRace.pctIn = 0.5;
primaryRace.votes = primaryRace.cands.map((_, index) => index === 0 ? 52 : index === 1 ? 48 : 0);
const closestSlot = resolveSource(slotGame, { kind: 'slot', slot: 'closest' });
const justClosedSlot = resolveSource(slotGame, { kind: 'slot', slot: 'justClosed' });
ok(closestSlot?.kind === 'race' && closestSlot.contestId === primaryRace.id, 'primary closest slot selects a primary race');
ok(justClosedSlot?.kind === 'race' && justClosedSlot.contestId === primaryRace.id, 'primary just-closed slot selects a primary race');
primaryRace.cands[1]!.incumbent = true;
primaryRace.votes = primaryRace.cands.map((_, index) => index === 0 ? 50 : index === 1 ? 50 : 0);
primaryRace.model = { a: 0, b: 1, projMargin: 0, projTotal: 100, sd: 1, winner: 0, p: 0.5, pLeader: 0.5, remaining: 50, needs: null };
ok(deskStatus(slotGame, primaryRace, () => false).key === 'tooClose', 'primary races can earn a too-close desk status');
primaryRace.votes = primaryRace.cands.map((_, index) => index === 0 ? 52 : index === 1 ? 48 : 0);
const tracker = emptyTracker(); tracker.leaders[primaryRace.id] = 1;
const primaryEvents = scanEvents(tracker, slotGame, makeOnAir(slotGame).game).events;
ok(primaryEvents.some(event => event.kind === 'leadChange' && event.contestId === primaryRace.id), 'primary lead changes enter the event feed');
ok(primaryEvents.some(event => event.kind === 'upset' && event.contestId === primaryRace.id), 'trailing primary incumbents enter the upset feed');
const nights = primaryNights(game);
ok(nights.length > 1, 'the season has more than one primary night');
const first = nights[0]!;
const second = nights[1]!;
const openT = first.closeT - NIGHT_OPEN_LEAD_MIN;
ok(game.t < openT, 'the season starts before the first night opens');
ok(nextNightStop(game, new Set()) === openT, 'nextNightStop returns the first night open');
ok(nextPrimaryNightJump(game) === openT, 'the explicit primary jump targets the first contest night');
ok(nightAt(game, new Set()) === null, 'no night is open before the first open');

game.runTo(openT);
ok(Math.abs(game.t - openT) <= 1e-9, 'runTo lands on the first night open');
ok(nightAt(game, new Set())?.date === first.date, 'nightAt returns the first night at its open');
ok(nextNightStop(game, new Set()) === openT, 'nextNightStop still reports the open it is sitting at');
ok(nextPrimaryNightJump(game) === second.closeT - NIGHT_OPEN_LEAD_MIN, 'the next-night jump moves to the following contest after opening');

// The opening card joins the feed once, by id.
const empty = emptyFeed();
const feed = primaryFeedItems(empty, game);
const nightItems = feed.items.filter(item => item.kind === 'night');
ok(empty.items.length === 0, 'primaryFeedItems does not mutate the input feed');
ok(nightItems.length === 1, 'primaryFeedItems adds one night item at the open');
ok(nightItems[0]?.id === `night:${first.date}` && nightItems[0]?.date === first.date
  && nightItems[0]?.openT === openT && nightItems[0]?.closeT === first.closeT
  && nightItems[0]?.t === game.t && nightItems[0]?.status === 'new', 'the night item carries the night times');
const again = primaryFeedItems(feed, game);
ok(again.items.length === feed.items.length && again.items.filter(item => item.kind === 'night').length === 1,
  'primaryFeedItems is idempotent');

// Releasing the night moves the hold to the following night.
ok(nightAt(game, new Set([first.date])) === null, 'a released night is not at the clock');
ok(nextNightStop(game, new Set([first.date])) === second.closeT - NIGHT_OPEN_LEAD_MIN,
  'nextNightStop moves to the following night once the first is released');

// A night card left waiting past the first close is missed, not expired early.
ok(expireNights(feed, first.closeT).items.find(item => item.kind === 'night')?.status === 'new',
  'expireNights keeps the night card at its close');
const expired = expireNights(feed, first.closeT + 1);
ok(expired.items.find(item => item.kind === 'night')?.status === 'missed', 'expireNights marks the night missed after its close');
ok(feed.items.find(item => item.kind === 'night')?.status === 'new', 'expireNights does not mutate the input feed');

// Dead time at the season open jumps straight to the first night.
const skipGame = makeGame();
skipGame.runTo(0);
ok(skipGame.t === 0, 'a fresh season starts at t=0');
ok(skipDeadTime(skipGame, new Set()) === true, 'skipDeadTime acts when nothing is counting');
ok(Math.abs(skipGame.t - openT) <= 1e-9, 'skipDeadTime lands on the first night open');
ok(nightAt(skipGame, new Set())?.date === first.date, 'the skipped-to night is open at the clock');

// Clinched nominations join the feed once the season is done.
game.finishAll();
const standings = cyclePartyStandings(game);
const expectedParties = (game.scenario.cycleSeason?.parties ?? []).filter(party => standings[party]?.nominee != null);
ok(expectedParties.length > 0, 'at least one party clinches a nominee');
const finishedFeed = primaryFeedItems(feed, game);
const nominations = finishedFeed.items.filter(item => item.kind === 'nomination');
ok(nominations.map(item => item.party).sort().join(',') === [...expectedParties].sort().join(','),
  'primaryFeedItems adds nomination items for the parties that clinched');
for (const item of nominations) {
  ok(item.id === `nominee:${item.party}` && item.index === standings[item.party]?.nominee && item.status === 'new' && item.t === game.t,
    `the ${item.party} nomination item carries its nominee`);
}
ok(primaryFeedItems(finishedFeed, game).items.filter(item => item.kind === 'nomination').length === nominations.length,
  'nomination items are idempotent');

// Pressing Play while the clock is held at a primary night's opening must play through it.
{
  const held = makeGame();
  const nightsReleased = new Set<string>();
  const stop = nextNightStop(held, nightsReleased)!;
  held.runTo(stop);
  releaseHoldForPlay(held, new Set(), nightsReleased);
  held.setPlaying(true);
  const step = stepClock(held, 0.1, { holdAt: nextNightStop(held, nightsReleased), stopAt: null });
  ok(step === 'ran' && held.playing && held.t > stop, 'Play at a primary night hold leaves the clock held');
}

const live = makeGame();
const nh = live.contests.find(c => c.state === 'NH' && c.kind === 'PRES')!;
// Pin the reported closing groups independently of the generated calendar.
const sc = live.contests.find(c => c.state === 'SC' && c.kind === 'PRES')!;
live.contests.splice(0, live.contests.length, nh, sc);
nh.primary!.date = '2028-01-17';
sc.primary!.date = '2028-01-26';
sc.closeT = nh.closeT + 9 * 1440;
live.t = nh.closeT + 45;
nh.total = 100;
nh.pctIn = 0.23;
nh.votes = nh.cands.map((_, i) => [52, 48][i] ?? 0);
ok(nh.total > 0, 'NH fixture has returns');
ok(closestRaces(live, live, 100).rows.some(r => r.contestId === nh.id), 'Closest shows NH');
ok(stillCounting(live, live, 100).rows.some(r => r.contestId === nh.id), 'Still Counting shows NH');
const next = comingUp(live);
ok(next?.day === 'Jan 26' && next.primaries === 1 && next.states.some(s => s.state === 'SC'), 'Coming Up shows SC');
ok(justClosed(live, live)?.states.some(s => s.state === 'NH'), 'Just Closed shows NH');
const roundup = stateRoundup(live, live, 'NH');
ok(roundup.pctIn === 0.23 && roundup.rows.some(r => r.contestId === nh.id), 'NH roundup has live totals');
ok(watchlist(live, live, [nh.id]).rows[0]?.leader.votes, 'watchlist has votes');
ok(topOfHour(live, live, live.t - 60).next?.states.length, 'hour recap has next closing');

ok(primaryNightData(live).states.some(row => row.contestId === nh.id), 'primary overview follows NH');
ok(delegateCountData(live).parties.length === 2, 'both delegate fields appear');
for (const kind of ['closest', 'stillCounting', 'stateRoundup', 'comingUp', 'justClosed', 'primaryNight', 'delegateCount'] as const) {
  ok(hasBoardContent(boardData(kind, live, live)), kind + ' ready for auto feed');
}
for (const kind of ['watchlist', 'pickups', 'topOfHour'] as const) {
  ok(!hasBoardContent(boardData(kind, live, live)), kind + ' skipped when empty');
}
ok(!hasBoardContent(boardData('stateRoundup', live, live, { state: 'SC' })), 'upcoming roundup skipped');
live.t = sc.closeT;
ok(!hasBoardContent(boardData('comingUp', live, live)), 'skip after final closing');
// The auto feed over several nights: race graphics use tonight's races only, overviews keep the season,
// and nothing previews a later night.
{
  const season = makeGame();
  const calendar = primaryNights(season);
  for (const n of [0, 1, 2, 4]) {
    const night = calendar[n]!;
    season.fastForward(Math.max(...night.contests.map(c => c.closeT)) + 45);
    const tonight = new Set(night.contests.map(c => c.id));
    const states = new Set(night.contests.map(c => c.state));
    const where = `night ${n + 1}`;
    const only = (ids: string[], what: string) => ok(ids.every(id => tonight.has(id)), `${where}: ${what} shows tonight only`);
    for (const slot of ['closest', 'latestCall', 'justClosed'] as const) {
      const shot = resolveSource(season, { kind: 'slot', slot });
      if (shot?.kind === 'race') only([shot.contestId], `the ${slot} slot`);
    }
    only(randomRaceCandidates(season), 'random races');
    ok(randomStateCandidates(season).every(state => states.has(state)), `${where}: random states vote tonight`);
    const air = (board: BoardKind) => {
      const shot = autoShot(season, { kind: 'board', board });
      ok(shot?.kind === 'board' && shot.tonight, `${where}: ${board} airs scoped to tonight`);
      return boardData(board, season, season, { tonight: true, watchlist: season.contests.map(c => c.id) });
    };
    for (const board of ['closest', 'stillCounting', 'watchlist'] as const) {
      const data = air(board);
      if (data.kind === 'closest' || data.kind === 'stillCounting' || data.kind === 'watchlist') only(data.data.rows.map(row => row.contestId), board);
    }
    const closed = air('justClosed');
    if (closed.kind === 'justClosed') only(closed.data?.states.flatMap(state => state.races.map(race => race.contestId)) ?? [], 'just closed');
    const hour = air('topOfHour');
    if (hour.kind === 'topOfHour') { only(hour.data.calls.map(call => call.contestId), 'top of the hour'); ok(hour.data.next === null, `${where}: top of the hour previews nothing`); }
    const roundup = air('stateRoundup');
    if (roundup.kind === 'stateRoundup') only(roundup.data.rows.map(row => row.contestId), 'the state roundup');
    ok(autoShot(season, { kind: 'board', board: 'comingUp' }) === null, `${where}: coming up stays off the auto feed`);
    const other = season.contests.find(c => !tonight.has(c.id))!;
    ok(autoShot(season, { kind: 'race', contestId: other.id }) === null, `${where}: a saved race from another night is skipped`);
    for (const slide of slidesFor(season, null)) if (slide.kind !== 'delegates') only([slide.contestId], 'the lower third');
    only(crawlItems(season, 'Test', 40).flatMap(item => item.contestId ? [item.contestId] : []), 'the ticker');
    ok(autoShot(season, { kind: 'board', board: 'delegateCount' }), `${where}: the delegate count still airs`);
    if (n > 0) ok(cyclePartyStandings(season).D!.allocated > 0, `${where}: delegates keep earlier nights`);
  }
}

// An older count that never finishes does not hold the next night's broadcast on the old one.
{
  const season = makeGame();
  const [first, second] = primaryNights(season);
  season.fastForward(second!.closeT);
  first!.contests[0]!.pctIn = 0.98;
  ok(randomRaceCandidates(season).every(id => second!.contests.some(c => c.id === id)), 'a stuck old count does not keep the old night on');
}

console.log(`broadcaster primary tests passed (${checks} checks)`);
