import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest, Drop, ModelOut } from '../src/sim/types';
import { expectationGaps, inProgress, leadChangedInWindow, raceRead, raceReads, RACE_READ, recentCounting, typicalCountingRate, type RaceRead } from '../src/ui/race-read';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const game = new Game(generateScenario({ seed: 'RACE-READ-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const base = game.contests.find(c => c.cands.length === 2 && c.units.length >= 6)!;
ok(!!base, 'a two-candidate race with at least six units is available');

const NOW = 500;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const EXPECTED_PER_UNIT = 1000;

interface Options {
  pctIn?: number;
  preExpect?: number[];
  priorState?: number[];
  prior?: number[];
  drops?: Drop[];
  model?: Partial<ModelOut> | null;
  incumbentParty?: Contest['incumbentParty'];
  rating?: Contest['rating'];
  ratingParty?: Contest['ratingParty'];
  primary?: boolean;
  rivals?: number;
  closeT?: number;
  unitsDone?: number;
}

/** A two-candidate race from the given counted units (rep per unit), with the desk's expectations set explicitly. */
function race(counts: number[][], o: Options = {}): Contest {
  const c = structuredClone(base);
  c.cands[0]!.party = 'D';
  c.cands[1]!.party = 'R';
  c.closeT = o.closeT ?? 0;
  c.units = counts.map((rep, i) => ({
    ...c.units[i]!,
    rep: [...rep],
    repT: [[...rep], [0, 0], [0, 0]],
    total: sum(rep),
    expected: EXPECTED_PER_UNIT,
    prior: o.prior ?? [0.5, 0.5],
    done: 1,
  }));
  c.units.forEach(u => { u.batches = u.batches.slice(0, 1); });
  c.votes = [sum(counts.map(r => r[0]!)), sum(counts.map(r => r[1]!))];
  c.total = sum(c.votes);
  const expectedTurnout = c.units.reduce((n, u) => n + u.expected, 0);
  c.pctIn = o.pctIn ?? c.total / expectedTurnout;
  c.unitsDone = o.unitsDone ?? 0;
  c.preExpect = o.preExpect ?? [0.5, 0.5];
  c.priorState = o.priorState ?? [0.5, 0.5];
  // A recent zero-vote drop stands for a count that is still moving, so the default race is not stalled.
  c.drops = o.drops ?? [{ t: NOW - 1, unit: 0, type: 0, votes: [0, 0] }];
  c.model = o.model === undefined || o.model === null ? null : { a: 0, b: 1, projMargin: 0, projTotal: 0, sd: 0, winner: 0, p: 0.5, remaining: 0, needs: null, ...o.model };
  c.rivalCalls = Array.from({ length: 2 }, (_, i) => (i < (o.rivals ?? 0) ? { t: 1, cand: 1 } : null));
  c.incumbentParty = o.incumbentParty ?? null;
  c.rating = o.rating ?? 'Toss-up';
  c.ratingParty = o.ratingParty ?? null;
  if (o.primary) c.primary = { date: '2026-03-03', delegates: 40, allocation: 'proportional', threshold: 0.15 };
  else delete c.primary;
  return c;
}

const read = (c: Contest, extra: Partial<Parameters<typeof raceRead>[0]> = {}): RaceRead => raceRead({ contest: c, now: NOW, settled: false, typicalRate: null, ...extra });
const labels = (r: RaceRead) => r.chips.map(chip => chip.label);
const hasLabel = (r: RaceRead, text: string) => labels(r).some(label => label.includes(text));

// Expectation: prior 50/50, no statewide shift. Counted D 55%, so D is 5 points ahead of expected.
{
  const c = race([[600, 400], [500, 500]], { pctIn: 0.2 });
  const gaps = expectationGaps(c)!;
  ok(Math.abs(gaps[0]!.actual - 0.55) < 1e-9 && Math.abs(gaps[0]!.expected - 0.5) < 1e-9, 'expected and actual shares are for the same counted units');
  const r = read(c);
  ok(hasLabel(r, 'D running ahead of expected by 5 pts'), `a race 5 points above its pre-night expectation says so: ${labels(r)}`);
  ok(r.gapPts !== null && Math.abs(r.gapPts - 5) < 1e-9, 'the largest gap is reported for sorting');
  ok(!hasLabel(r, 'On expected'), 'a race running ahead does not also read "On expected"');
}

// A statewide polling shift is part of the pre-night expectation, so the same counted areas read as on expectation.
{
  const c = race([[540, 460], [540, 460]], { pctIn: 0.2, preExpect: [0.54, 0.46], priorState: [0.5, 0.5] });
  const r = read(c);
  ok(hasLabel(r, 'On expected') && !hasLabel(r, 'running ahead'), `a statewide shift already in the pre-night expectation is not a gap: ${labels(r)}`);
  ok(r.gapPts !== null && r.gapPts < 1e-6, 'the gap is zero when the counted areas match the shifted expectation');
}

// Too little in: no margin, expectation or model reads; only the early label.
{
  const c = race([[60, 40]], { pctIn: 0.03 });
  const r = read(c);
  ok(hasLabel(r, 'Too early'), 'a race under 10% counted says it is too early');
  ok(!hasLabel(r, 'On expected') && !hasLabel(r, 'running ahead') && !hasLabel(r, 'Close') && !hasLabel(r, 'Competitive'), `no judgement is made on too little counted: ${labels(r)}`);
  ok(r.gapPts === null, 'no gap is reported before judgement');
  ok(labels(read(race([], { pctIn: 0 }))).includes('Awaiting first votes'), 'a closed race with no votes says so');
}

// Margins: close under 3 points, competitive under 10, running away at 10 or more.
{
  ok(hasLabel(read(race([[1010, 990], [500, 500]], { pctIn: 0.2 })), 'Close · 0.7 pts'), 'a margin under 3 points is Close');
  const competitive = read(race([[1050, 950], [500, 500]], { pctIn: 0.2 }));
  ok(hasLabel(competitive, 'Competitive'), `a 5-point margin is Competitive: ${labels(competitive)}`);
  const away = read(race([[1200, 800], [500, 500]], { pctIn: 0.2 }));
  ok(hasLabel(away, 'Running away'), `a 20-point margin is Running away: ${labels(away)}`);
}

// Lead change: the leader at the start of the 30-minute window differs from the leader now.
{
  // Now D 1510, R 1490. The drop 5 minutes ago added 110 D votes, so D led at the window's start only by losing that drop.
  const counts = [[1010, 990], [500, 500]];
  const flipped = race(counts, { pctIn: 0.2, drops: [{ t: NOW - 5, unit: 0, type: 1, votes: [110, 0] }] });
  ok(leadChangedInWindow(flipped, NOW), 'a lead taken in the last 30 minutes is a lead change');
  ok(hasLabel(read(flipped), 'Lead changed in last 30 min'), 'the lead change chip names the window');
  ok(read(flipped).changed, 'a lead change flags the race as changed');
  const old = race(counts, { pctIn: 0.2, drops: [{ t: NOW - 60, unit: 0, type: 1, votes: [110, 0] }] });
  ok(!leadChangedInWindow(old, NOW), 'a lead taken before the window is not a recent change');
}

// Flip from the previous holder: the leader is from another party than the incumbent party.
{
  const c = race([[1100, 900], [500, 500]], { pctIn: 0.2, incumbentParty: 'R' });
  const r = read(c);
  ok(hasLabel(r, 'Flip from R'), `a D leader in an R seat reads as a flip: ${labels(r)}`);
  ok(r.changed, 'a flip flags the race as changed');
  ok(!hasLabel(read(race([[1100, 900], [500, 500]], { pctIn: 0.2, incumbentParty: 'D' })), 'Flip'), 'a leader from the incumbent party is not a flip');
}

// Upset: the leader is from the other party than a Safe or Likely pre-election rating.
{
  const r = read(race([[1100, 900], [500, 500]], { pctIn: 0.2, rating: 'Safe', ratingParty: 'R' }));
  ok(hasLabel(r, 'Against Safe R rating'), `a D leader against a Safe R rating reads as an upset: ${labels(r)}`);
  ok(!hasLabel(read(race([[1100, 900], [500, 500]], { pctIn: 0.2, rating: 'Toss-up', ratingParty: 'R' })), 'Against'), 'a Toss-up rating is not an upset');
}

// Near call: the model is at least 85% confident but the desk has not called.
{
  const r = read(race([[1100, 900], [500, 500]], { pctIn: 0.2, model: { callConfidence: 0.9 } }));
  ok(hasLabel(r, 'Call confidence 90%'), `a 90% model reads as a near call: ${labels(r)}`);
  ok(r.changed, 'a near call flags the race as changed');
  ok(!hasLabel(read(race([[1100, 900], [500, 500]], { pctIn: 0.2, model: { callConfidence: 0.5 } })), 'Call confidence'), 'a 50% model is not a near call');
}

// Stalled and pace.
{
  const stalled = race([[540, 460], [540, 460]], { pctIn: 0.2, drops: [{ t: NOW - 80, unit: 0, type: 0, votes: [100, 100] }] });
  const r = read(stalled);
  ok(hasLabel(r, 'Stalled · no new votes in 30 min'), `no drops in the window while counting is stalled: ${labels(r)}`);

  const expectedTurnout = EXPECTED_PER_UNIT * stalled.units.length;
  const fastVotes = Math.round(0.03 * expectedTurnout);
  const fast = race([[540, 460], [540, 460]], { pctIn: 0.2, drops: [{ t: NOW - 5, unit: 0, type: 0, votes: [fastVotes / 2, fastVotes / 2] }] });
  ok(hasLabel(read(fast, { typicalRate: 0.01 }), 'Counting fast'), 'three times the typical share in the window is fast');
  ok(hasLabel(read(fast, { typicalRate: 0.2 }), 'Counting slow'), 'a sixth of the typical share is slow');
  ok(!hasLabel(read(fast, { typicalRate: 0.03 }), 'Counting'), 'a pace at the typical share is not called out');
  ok(!hasLabel(read(fast, { typicalRate: null }), 'Counting'), 'no pace without a typical night rate');
}

// Typical night pace: the median share in a window across races still counting.
{
  const window = (share: number) => race([[540, 460], [540, 460]], { pctIn: 0.2, drops: [{ t: NOW - 5, unit: 0, type: 0, votes: [share * 1000, share * 1000] }] });
  const races = [window(0.02), window(0.04), window(0.06)];
  ok(Math.abs(typicalCountingRate(races, NOW, () => false)! - 0.04) < 1e-9, 'the typical pace is the median of races counting');
  ok(typicalCountingRate(races.slice(0, 2), NOW, () => false) === null, 'no typical pace from too few races');
  ok(!inProgress(races[0]!, NOW, true), 'a settled race is not counting');
  ok(Math.abs(recentCounting(races[1]!, NOW).share - 0.04) < 1e-9, 'share counted in the window is votes over expected turnout');
}

// Desk marks: a missing batch is shown only when it holds up a close race or a near call.
{
  const close = race([[1010, 990], [500, 500]], { pctIn: 0.2 });
  ok(hasLabel(read(close, { marks: ['eday'] }), 'Waiting on Election Day vote'), 'an Election Day wait in a close race is shown');
  const comfortable = race([[1500, 500], [500, 500]], { pctIn: 0.2 });
  ok(!hasLabel(read(comfortable, { marks: ['eday', 'counties'] }), 'Waiting'), 'a wait on a race with a comfortable lead is hidden');
  const nearCall = race([[1500, 500], [500, 500]], { pctIn: 0.2, model: { callConfidence: 0.9 } });
  ok(hasLabel(read(nearCall, { marks: ['counties'] }), 'Waiting on more counties'), 'a county wait in a near call is shown');
}

// Chips: at most three, most specific first.
{
  const busy = race([[1010, 990], [500, 500]], { pctIn: 0.2, incumbentParty: 'R', rivals: 1, model: { callConfidence: 0.9 }, drops: [{ t: NOW - 80, unit: 0, type: 0, votes: [1, 1] }] });
  const r = read(busy, { marks: ['eday'] });
  ok(r.chips.length === 3, `no more than three chips per row: ${labels(r)}`);
  ok(r.chips.every((chip, i, all) => i === 0 || all[i - 1]!.rank <= chip.rank), 'chips are most specific first');
  ok(r.chips[0]!.key === 'rival' || r.chips[0]!.key === 'flip', `the top chip is the most specific fact: ${r.chips[0]!.key}`);
}

// Pre-night primary surprise: the leader is not the pre-night favourite.
{
  const primary = race([[400, 600], [300, 700]], { pctIn: 0.25, primary: true, preExpect: [0.7, 0.3] });
  const r = read(primary);
  ok(hasLabel(r, 'Leader not the pre-night favourite'), `a primary leader who was not the favourite reads as a surprise: ${labels(r)}`);
  ok(r.changed, 'a primary surprise flags the race as changed');
}

// Polls still open: no judgement.
{
  const open = race([[1100, 900]], { pctIn: 0.2, closeT: NOW + 60 });
  const r = read(open);
  ok(r.chips.length === 1 && r.chips[0]!.key === 'pollsOpen', 'a race whose polls are open shows only that');
}

// A called or desk-called race keeps its call badge, not reads.
ok(read(race([[1100, 900]], { pctIn: 0.2 }), { settled: true }).chips.length === 0, 'a settled race has no reads');

// No hidden information: the hidden truth never changes what the desk reads.
{
  const c = race([[1010, 990], [500, 500]], { pctIn: 0.2, incumbentParty: 'R', model: { callConfidence: 0.9 } });
  const before = JSON.stringify(read(c, { marks: ['eday'] }));
  const hidden = structuredClone(c);
  hidden.finalVotes = [1, 9999];
  hidden.winner = 1;
  hidden.modifiers = [];
  ok(JSON.stringify(read(hidden, { marks: ['eday'] })) === before, 'the final result and winner do not change any read');
}

// Every label reads as a fact: no advice about what to air.
{
  const samples = [
    read(race([[1010, 990], [500, 500]], { pctIn: 0.2, incumbentParty: 'R', rivals: 1, model: { callConfidence: 0.9 } }), { marks: ['eday'] }),
    read(race([[1100, 900], [500, 500]], { pctIn: 0.2, rating: 'Safe', ratingParty: 'R' })),
  ];
  for (const sample of samples) for (const chip of sample.chips) ok(!/air|worth|newsworth|priorit/i.test(`${chip.label} ${chip.reason}`), `labels state facts only: ${chip.label}`);
}

// The race list reads every race of a night and keeps the same chips per race.
{
  const second = race([[1010, 990], [500, 500]], { pctIn: 0.2 });
  second.id = 'SEN-TEST-2';
  const contests = [race([[1100, 900], [500, 500]], { pctIn: 0.2 }), second];
  const reads = raceReads(contests, NOW, { settled: () => false });
  ok(reads.size === 2 && reads.has(contests[0]!.id), 'raceReads returns one read per race');
  ok(RACE_READ.windowMinutes === 30 && RACE_READ.judgeCounted === 0.1, 'the thresholds are the documented ones');
}

console.log(`race read: passed (${checks} checks)`);
