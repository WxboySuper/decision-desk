import { primaryNights } from '../src/shared/primary-schedule';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { addFeedItem, currentFeedItem, emptyAutoFeed, isCloseRace, isRandomItem, jumpTo, moveFeedItem, nextRandomPick, nextRandomRace, officeOf, pickRandomRace, randomKindOf, randomRaceCandidates, randomRaceOptionsOf, randomRacePick, RANDOM_RACE_DEFAULTS, randomSeed, randomStateCandidates, removeFeedItem, resolveRoundupShot, resolveSource, seededRandom, slotLabel, startRandomRun, stepFeed, updateFeedItem } from '../src/ui/broadcaster-autofeed';
import { defaultPrimaryOptions } from '../src/sim/primary';
import type { AutoFeedState, AutoFeedSource, Shot } from '../src/ui/broadcaster-types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
  }
  return value;
};
const source = (contestId: string): AutoFeedSource => ({ kind: 'shot', shot: { kind: 'race', contestId } });

let state = emptyAutoFeed();
ok(state.items.length === 0 && state.index === 0 && state.seq === 1, 'empty playlist starts with the first id');
const initial = freeze(state);
state = addFeedItem(initial, source('race-a'));
state = addFeedItem(freeze(state), { kind: 'slot', slot: 'closest' }, { seconds: 22, transition: 'wipe' });
state = addFeedItem(freeze(state), source('race-c'), { seconds: 0 });
ok(state.items.map(item => item.id).join(',') === 'feed-1,feed-2,feed-3' && state.seq === 4, 'items append with sequential ids');
ok(state.items[0]?.seconds === 15 && state.items[1]?.seconds === 22 && state.items[1]?.transition === 'wipe', 'defaults and options are applied');
ok(state.items[2]?.seconds === 0, 'add preserves supplied dwell for the update operation');
state = updateFeedItem(freeze(state), 'feed-3', { seconds: 1, transition: 'cut' });
ok(state.items[2]?.seconds === 3 && state.items[2]?.transition === 'cut', 'updates clamp dwell to the lower limit');
state = updateFeedItem(freeze(state), 'feed-3', { seconds: 900 });
ok(state.items[2]?.seconds === 600, 'updates clamp dwell to the upper limit');
state = jumpTo(freeze(state), 'feed-2');
ok(currentFeedItem(state)?.id === 'feed-2', 'jump selects an item');
state = moveFeedItem(freeze(state), 'feed-2', 1);
ok(state.items[2]?.id === 'feed-2' && currentFeedItem(state)?.id === 'feed-2', 'moving the playing item keeps it selected');
state = moveFeedItem(freeze(state), 'feed-1', 1);
ok(state.items[0]?.id === 'feed-3' && currentFeedItem(state)?.id === 'feed-2', 'moving a neighbour preserves the playing item');
state = removeFeedItem(freeze(state), 'feed-3');
ok(state.index === 1 && currentFeedItem(state)?.id === 'feed-2', 'removing an earlier item shifts the playing index');
state = removeFeedItem(freeze(state), 'feed-2');
ok(state.index === 0 && currentFeedItem(state)?.id === 'feed-1', 'removing the playing item keeps its position and clamps');
state = stepFeed(freeze(state));
ok(currentFeedItem(state)?.id === 'feed-1', 'step wraps at the end');
ok(stepFeed(freeze(emptyAutoFeed())).items.length === 0 && stepFeed(emptyAutoFeed()).index === 0, 'step leaves an empty playlist unchanged');
ok(moveFeedItem(state, 'feed-1', -1) === state && jumpTo(state, 'missing') === state && removeFeedItem(state, 'missing') === state, 'missing and boundary operations are no-ops');
ok(slotLabel('closest') === 'Closest race' && slotLabel('latestCall') === 'Latest call' && slotLabel('justClosed') === 'Race that just closed', 'slot labels are readable');

const game = new Game(generateScenario({ seed: 'BCR-AUTO-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const slots: AutoFeedSource[] = [
  { kind: 'slot', slot: 'closest' },
  { kind: 'slot', slot: 'latestCall' },
  { kind: 'slot', slot: 'justClosed' },
];
ok(game.t < 0 && slots.every(item => resolveSource(game, item) === null), 'all smart slots are empty before six');
for (let guard = 0; (game.calls.size === 0 || !game.contests.some(contest => contest.closeT <= game.t)) && !game.isFinished() && guard < 20000; guard++) game.stepNextBatch();
ok(game.calls.size > 0 && game.contests.some(contest => contest.closeT <= game.t), 'seed advances to calls and closed polls');
const closest = resolveSource(game, slots[0]!);
const latestCall = resolveSource(game, slots[1]!);
const justClosed = resolveSource(game, slots[2]!);
ok(closest?.kind === 'race' && game.byId.has(closest.contestId), 'closest resolves a spotlight race');
ok(latestCall?.kind === 'race' && game.calls.has(latestCall.contestId), 'latest call resolves an existing call');
ok(justClosed?.kind === 'race' && game.byId.has(justClosed.contestId), 'just closed resolves a race');
if (closest?.kind === 'race') {
  const avoided = resolveSource(game, slots[0]!, closest);
  ok(avoided?.kind === 'race' && avoided.contestId !== closest.contestId, 'closest excludes its current race');
}
if (justClosed?.kind === 'race') {
  const otherClosed = game.contests.some(contest => contest.closeT <= game.t && !contest.primary && contest.id !== justClosed.contestId);
  const avoided = resolveSource(game, slots[2]!, justClosed);
  ok(avoided?.kind === 'race' && (!otherClosed || avoided.contestId !== justClosed.contestId), 'just closed prefers a different race when available');
}
const direct: Shot = { kind: 'chamber', view: 'senate' };
ok(resolveSource(game, { kind: 'shot', shot: direct }) === direct, 'fixed shot sources resolve unchanged');

// ── Random races ────────────────────────────────────────────────────────────────────────────────────────────────
const randomSlot: AutoFeedSource = { kind: 'slot', slot: 'random' };
let loop = addFeedItem(emptyAutoFeed(), randomSlot);
ok(loop.items[0]?.seconds === 60 && loop.items[0]?.raceSeconds === 15, 'random races defaults to a 60s period with 15s races');
ok(isRandomItem(loop.items[0]) && !isRandomItem({ id: 'x', source: slots[0]!, seconds: 15, transition: 'cut' }), 'only the random slot is a random item');
loop = updateFeedItem(freeze(loop), 'feed-1', { raceSeconds: 1 });
ok(loop.items[0]?.raceSeconds === 3, 'race length clamps to the lower limit');
loop = updateFeedItem(freeze(loop), 'feed-1', { raceSeconds: 500 });
ok(loop.items[0]?.raceSeconds === 120, 'race length clamps to the upper limit');
loop = updateFeedItem(freeze(loop), 'feed-1', { seconds: 180, transition: 'wipe' });
ok(loop.items[0]?.seconds === 180 && loop.items[0]?.transition === 'wipe' && loop.items[0]?.raceSeconds === 120, 'period and transition update without touching race length');
const plain = addFeedItem(emptyAutoFeed(), source('race-a'));
ok(plain.items[0]?.raceSeconds === undefined, 'race length is only set on random items');
ok(resolveSource(game, randomSlot) === null, 'the random slot is not a plain lookup');
ok(slotLabel('random') === 'Random races', 'random races has a readable label');

const emptyRun = startRandomRun(null, 'feed-1', 0.4);
ok(emptyRun.startT === 0 && emptyRun.picks === 0 && emptyRun.played.length === 0 && emptyRun.last === null, 'a new period starts empty');
ok(pickRandomRace([], emptyRun, () => 0) === null, 'nothing eligible picks nothing');
const eligible = ['race-a', 'race-b', 'race-c'];
let run = emptyRun;
const drawn: string[] = [];
for (let i = 0; i < eligible.length; i++) {
  const next = pickRandomRace(eligible, run, () => 0)!;
  drawn.push(next.contestId);
  run = next.run;
}
ok(new Set(drawn).size === eligible.length, 'every eligible race has a turn before any repeats');
ok(run.played.length === 3 && run.picks === 3, 'the run counts its picks and turns');
const second = pickRandomRace(eligible, run, () => 0)!;
ok(eligible.includes(second.contestId) && second.run.played.length === 1, 'a new round starts once everyone has had a turn');
ok(second.contestId !== run.last, 'a new round never repeats the race that just aired');

const lastOnly = pickRandomRace(['race-a', 'race-b'], { ...emptyRun, played: ['race-b'], last: 'race-a' }, () => 0)!;
ok(lastOnly.contestId === 'race-b', 'the race that just aired is not picked while another is free');
const oneRace = pickRandomRace(['race-a'], { ...emptyRun, played: ['race-a'], last: 'race-a' }, () => 0)!;
ok(oneRace.contestId === 'race-a', 'a single eligible race is the only choice, so it holds');
for (let guard = 0; guard < 200; guard++) {
  const pick = pickRandomRace(eligible, run, seededRandom(`guard-${guard}`))!;
  ok(pick.contestId !== run.last, 'random picks never repeat the race just on air');
  run = pick.run;
}
const carried = startRandomRun({ ...run, last: 'race-q' }, 'feed-2', 900.9);
ok(carried.last === 'race-q' && carried.startT === 900 && carried.played.length === 0, 'a new period keeps the last race but clears the round');
ok(seededRandom('same')() === seededRandom('same')() && seededRandom('same')() !== seededRandom('other')(), 'seeded picks repeat for one seed and differ across seeds');
ok(randomSeed('S', { ...emptyRun, picks: 2 }) !== randomSeed('S', { ...emptyRun, picks: 3 }), 'each pick of a period has its own seed');
ok(randomSeed('S', emptyRun) !== randomSeed('T', emptyRun), 'picks depend on the scenario seed');

const pre = randomRaceCandidates(game);
ok(pre.every(id => game.byId.get(id)?.closeT! <= game.t), 'random races only show closed races');
ok(pre.length > 0 && pre.every(id => game.byId.has(id)), 'the candidate list holds real races once polls close');
const again = randomRaceCandidates(game);
ok(JSON.stringify(pre) === JSON.stringify(again), 'the candidate list is stable');
const closedNow = randomRaceCandidates(game);
const first = nextRandomRace(game, startRandomRun(null, 'feed-9', game.t));
ok(first !== null && closedNow.includes(first.contestId), 'the random cut picks an eligible closed race');
const repeat = nextRandomRace(game, startRandomRun(null, 'feed-9', game.t));
ok(repeat?.contestId === first?.contestId, 'the same scenario, item and period start pick the same race');

// ── Random states (state roundup with no state picked) ─────────────────────────────────────────────────────────
const roundupDefault: AutoFeedSource = { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup' } };
const roundupFixed: AutoFeedSource = { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup', state: 'OH' } };
ok(randomKindOf(randomSlot) === 'race' && randomKindOf(roundupDefault) === 'state', 'a roundup with no state is a random state period, the random slot a random race period');
ok(randomKindOf(roundupFixed) === null && randomKindOf({ kind: 'shot', shot: { kind: 'board', board: 'closest' } }) === null, 'a picked state and other boards are not random');
const stateLoop = addFeedItem(emptyAutoFeed(), roundupDefault);
ok(stateLoop.items[0]?.seconds === 60 && stateLoop.items[0]?.raceSeconds === 15 && isRandomItem(stateLoop.items[0]), 'a random state item gets the random period defaults');
ok(addFeedItem(emptyAutoFeed(), roundupFixed).items[0]?.raceSeconds === undefined, 'a picked state keeps the plain item shape');

const fresh = new Game(generateScenario({ seed: 'BCR-STATE-0', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
ok(game.t >= 0 && randomStateCandidates(fresh).length === 0, 'no state is eligible before any poll closes');
ok(resolveRoundupShot(fresh, roundupDefault.kind === 'shot' ? roundupDefault.shot : { kind: 'chamber', view: 'senate' }).kind === 'board'
  && (resolveRoundupShot(fresh, { kind: 'board', board: 'stateRoundup' }) as { state?: string }).state === undefined, 'with nothing eligible the default roundup is left as it was');
const stateCandidates = randomStateCandidates(game);
const closedStates = new Set(game.contests.filter(c => !c.primary && c.closeT <= game.t).map(c => c.state));
ok(stateCandidates.length > 0 && stateCandidates.every(code => closedStates.has(code)), 'election night: only states with a closed poll are eligible');
ok(JSON.stringify(stateCandidates) === JSON.stringify([...new Set(stateCandidates)].sort()), 'state candidates are unique and sorted');
const statePick = resolveRoundupShot(game, { kind: 'board', board: 'stateRoundup' });
ok(statePick.kind === 'board' && statePick.board === 'stateRoundup' && stateCandidates.includes(statePick.state ?? ''), 'a random roundup cut resolves to an eligible state');
ok(resolveRoundupShot(game, { kind: 'board', board: 'stateRoundup', state: 'OH' }).kind === 'board' && (resolveRoundupShot(game, { kind: 'board', board: 'stateRoundup', state: 'OH' }) as { state?: string }).state === 'OH', 'a picked state is never replaced');
let stateRun = startRandomRun(null, 'feed-state', game.t);
const seenStates: string[] = [];
for (let i = 0; i < stateCandidates.length; i++) {
  const pick = nextRandomPick(game, 'state', stateRun);
  if (!pick) break;
  seenStates.push(pick.id);
  stateRun = pick.run;
}
ok(seenStates.length === stateCandidates.length && new Set(seenStates).size === stateCandidates.length, 'every eligible state has a turn before any repeats');
ok(!seenStates.some((code, i) => i > 0 && code === seenStates[i - 1]), 'a state never plays twice in a row');

// Primary night: any state with a race tonight, closed or not. Later nights are not previewed.
const primaryGame = new Game(generateScenario({ seed: 'BCR-STATE-PRIMARY', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {}, primary: defaultPrimaryOptions() }));
const firstNight = primaryNights(primaryGame)[0]!;
const primaryStates = [...firstNight.states].sort();
ok(JSON.stringify(randomStateCandidates(primaryGame)) === JSON.stringify(primaryStates) && primaryStates.length > 0, 'primary night: states with a race tonight, whether or not their polls closed');
// Called races: a race the desk has called gets only an occasional check-in (1 in 5 picks by default). It never airs
// back to back while an uncalled race is ready. Three uncalled races and the rest called.
const callable = randomRaceCandidates(game);
ok(callable.length >= 4, 'the called-race check has several closed races to choose from');
const uncalledRaces = new Set(callable.slice(0, 3));
for (const id of callable.slice(3)) game.calls.set(id, { contestId: id, cand: 0, t: game.t, pctIn: 1, verdict: 'confirmed', points: 0 });
let callRun = startRandomRun(null, 'feed-called', game.t);
let calledShown = 0;
let previousCalled = false;
let calledBackToBack = false;
const CALL_PICKS = 2000;
for (let i = 0; i < CALL_PICKS; i++) {
  const pick = nextRandomRace(game, callRun)!;
  const called = !uncalledRaces.has(pick.contestId);
  if (called) calledShown++;
  if (called && previousCalled) calledBackToBack = true;
  previousCalled = called;
  callRun = pick.run;
}
ok(!calledBackToBack, 'a called race never airs back to back while an uncalled race is ready');
const calledShare = calledShown / CALL_PICKS;
ok(calledShare > 0.16 && calledShare < 0.24, `about one pick in five is a called race by default (got ${calledShare.toFixed(3)})`);
for (const id of callable.slice(3)) game.calls.delete(id);

// Random races filters: each one is a preference, widened only when nothing better is ready.
const defaults = RANDOM_RACE_DEFAULTS;
const pickNext = nextRandomPick;
ok(JSON.stringify(randomRaceOptionsOf({})) === JSON.stringify(defaults) && defaults.calledChance === 'occasional', 'a saved random races item without filters loads the defaults');
ok(JSON.stringify(randomRaceOptionsOf({ randomRaces: { ...defaults, closeWithin: 5 } })) === JSON.stringify({ ...defaults, closeWithin: 5 }), 'saved filters are read back');
ok(JSON.stringify(addFeedItem(emptyAutoFeed(), { kind: 'slot', slot: 'random' }).items[0]?.randomRaces) === JSON.stringify(defaults), 'a new random races item starts on the defaults');
ok(addFeedItem(emptyAutoFeed(), { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup' } }).items[0]?.randomRaces === undefined, 'a random state period has no race filters');
const patched = updateFeedItem(addFeedItem(emptyAutoFeed(), { kind: 'slot', slot: 'random' }), 'feed-1', { randomRaces: { minVoteIn: 25 } });
ok(patched.items[0]?.randomRaces?.minVoteIn === 25 && patched.items[0]?.randomRaces?.calledChance === 'occasional', 'a filter update changes only its own setting');
ok(updateFeedItem(addFeedItem(emptyAutoFeed(), source('race-a')), 'feed-1', { randomRaces: { minVoteIn: 25 } }).items[0]?.randomRaces === undefined, 'a plain race item takes no race filters');

const pickRun = startRandomRun(null, 'feed-filters', game.t);
const eligibleNow = randomRaceCandidates(game);
const closeTwo = eligibleNow.filter(id => isCloseRace(game.byId.get(id)!, 2));
const senate = eligibleNow.filter(id => officeOf(game.byId.get(id)!.kind) === 'SEN');
let filterRun = pickRun;
let closeOnly = true;
let widenedWithClose = false;
for (let i = 0; i < 200; i++) {
  const pick = randomRacePick(game, { ...defaults, closeWithin: 2 }, filterRun, seededRandom(`close-${i}`))!;
  if (pick.tier === 1 && !isCloseRace(game.byId.get(pick.contestId)!, 2)) closeOnly = false;
  if (pick.tier > 1) widenedWithClose = true;
  filterRun = pick.run;
}
ok(closeOnly, 'close races only: a pick that stays on the first tier is within 2 points');
ok(closeTwo.length > 0 || widenedWithClose, 'close races only: with none close, the pick widens instead of stopping');
const noClose = pickNext(game, 'race', pickRun, { ...defaults, closeWithin: 2 });
ok(noClose !== null && (closeTwo.length > 0 ? noClose.tier === 1 : noClose.tier > 1 && noClose.note !== null), 'close races only: the note names the widening only when it happens');
const senOnly = pickNext(game, 'race', pickRun, { ...defaults, offices: ['SEN'] });
ok(senOnly !== null && (senate.length > 0 ? officeOf(game.byId.get(senOnly.id)!.kind) === 'SEN' && senOnly.tier === 1 : senOnly.tier >= 3 && senOnly.note !== null), 'an office filter keeps to its offices, or widens to any office with a note');
const frequent = Array.from({ length: 1500 }, (_, i) => i);
let frequentRun = startRandomRun(null, 'feed-frequent', game.t);
let frequentCalled = 0;
for (const _ of frequent) {
  const pick = pickNext(game, 'race', frequentRun, { ...defaults, calledChance: 'frequent' })!;
  if (!randomRaceCandidates(game).length) break;
  if (isCalledRaceForTest(game, pick.id)) frequentCalled++;
  frequentRun = pick.run;
}
const frequentShare = frequentCalled / frequent.length;
ok(frequentShare > 0.28 && frequentShare < 0.38, `frequent check-ins are about one pick in three (got ${frequentShare.toFixed(3)})`);
function isCalledRaceForTest(g: Game, id: string): boolean { return g.calls.has(id) || g.deskCallFor(id) !== null; }
// Off: called races are only cut when no uncalled race is ready at all.
const offRun = { ...startRandomRun(null, 'feed-off', game.t) };
for (let i = 0; i < 300; i++) {
  const pick = pickNext(game, 'race', offRun, { ...defaults, calledChance: 'off' });
  if (!pick) break;
  if (pick.tier < 4 && isCalledRaceForTest(game, pick.id)) { ok(false, 'off: a called race only airs when nothing uncalled is ready'); }
  Object.assign(offRun, pick.run);
}
// Every race called: the last tier still shows one, with a note.
for (const id of eligibleNow) game.calls.set(id, { contestId: id, cand: 0, t: game.t, pctIn: 1, verdict: 'confirmed', points: 0 });
const allCalled = pickNext(game, 'race', startRandomRun(null, 'feed-all-called', game.t), { ...defaults, calledChance: 'off' });
ok(allCalled !== null && allCalled.tier === 4 && allCalled.note !== null && isCalledRaceForTest(game, allCalled.id), 'with every race called, one still shows and says so');
for (const id of eligibleNow) game.calls.delete(id);
// Nothing closed yet: no pick, so the feed can skip the item.
const earlyGame = new Game(generateScenario({ seed: 'BCR-AUTO-EARLY', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
ok(nextRandomRace(earlyGame, startRandomRun(null, 'feed-early', 0)) === null, 'with nothing to show, no race is picked');
// Back to back: with several races ready, the same race never airs twice in a row.
let repeatRun = startRandomRun(null, 'feed-repeat', game.t);
let repeated = false;
for (let i = 0; i < 300; i++) {
  const pick = pickNext(game, 'race', repeatRun);
  if (!pick) break;
  if (pick.id === repeatRun.last && eligibleNow.length > 1) repeated = true;
  repeatRun = pick.run;
}
ok(!repeated, 'the race that just aired is not cut again while another race is ready');
console.log(`broadcaster autofeed tests passed (${checks} checks)`);
