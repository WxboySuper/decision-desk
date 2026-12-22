// Verifies every claim the tutorial makes against the real engine: point values, penalties, timing multipliers,
// rival rules, and that the guided practice night can actually be completed in order.
import { renderToStaticMarkup } from 'react-dom/server';
import { Game, RIVAL_MIN_PCT_IN, RIVAL_MIN_VOTE_AGE, SPEEDS } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';
import { miscallPenalty, pages, PRACTICE_SETUP, PRACTICE_STEPS, raceWeight, retractPenalty } from '../src/ui/Tutorial';

let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  if (!cond) throw new Error('FAILED: ' + msg);
}
const near = (a: number, b: number, msg: string) => ok(Math.abs(a - b) < 1e-6, `${msg} (got ${a}, expected ${b})`);

const FULL = { pres: true, sen: true, hou: true };

// ---------------------------------------------------------------------------------------------
// 1. Base values in the tutorial match the generator for every contest, across seeds
// ---------------------------------------------------------------------------------------------
for (const seed of ['T1', 'T2', 'T3']) {
  const sc = generateScenario({ seed, modes: FULL, network: 'T', assist: 'rookie' });
  for (const c of sc.contests) {
    const expected = c.kind === 'PRES' ? raceWeight.PRES(c.ev) : c.kind === 'PRES_CD' ? raceWeight.PRES_CD() : c.kind === 'SEN' ? raceWeight.SEN() : raceWeight.HOU();
    ok(c.weight === expected, `${c.id} weight ${c.weight} vs tutorial ${expected}`);
  }
  const ev = sc.contests.filter((c) => c.kind === 'PRES' || c.kind === 'PRES_CD').reduce((a, c) => a + c.ev, 0);
  ok(ev === 538, `electoral votes sum to 538 (${ev})`);
  ok(sc.contests.filter((c) => c.kind === 'HOU').length === 435, '435 House districts');
  ok(sc.contests.filter((c) => c.kind === 'PRES_CD').map((c) => c.id).sort().join() === 'PRES_CD-ME-1,PRES_CD-ME-2,PRES_CD-NE-1,PRES_CD-NE-2,PRES_CD-NE-3', 'ME/NE district contests');
  ok(sc.contests.find((c) => c.id === 'PRES-ME')!.ev === 2 && sc.contests.find((c) => c.id === 'PRES-NE')!.ev === 2, 'ME and NE statewide are worth 2');
  ok(sc.contests.filter((c) => c.kind === 'PRES' && c.ev > 0).length === 51, '50 states + DC');
}

// ---------------------------------------------------------------------------------------------
// 2. Scoring numbers: miscall, retract, no-other-network bonus
// ---------------------------------------------------------------------------------------------
function game(opts: { playMode?: 'live' | 'turn'; turnMinutes?: number; ai?: number; seed?: string } = {}) {
  return new Game(
    generateScenario({ seed: opts.seed ?? 'SCORE', playMode: opts.playMode ?? 'turn', turnMinutes: opts.turnMinutes ?? 5, modes: FULL, network: 'T', assist: 'rookie', aiRivalCount: opts.ai ?? 3 }),
  );
}

{
  // no networks at all -> correct call is x1.5, miscall is -(150+3w), retract is -(30+w/2)
  const g = game({ ai: 0 });
  const wins = g.contests.find((c) => c.kind === 'PRES' && c.ev === 10) ?? g.contests.find((c) => c.kind === 'PRES')!;
  const loser = g.contests.find((c) => c.kind === 'PRES' && c.id !== wins.id && c.ev >= 8)!;
  const retr = g.contests.find((c) => c.kind === 'PRES' && c.id !== wins.id && c.id !== loser.id && c.ev >= 5)!;
  const hou = g.contests.find((c) => c.kind === 'HOU')!;
  while (g.t < Math.max(wins.closeT, loser.closeT, retr.closeT, hou.closeT)) g.endTurn();
  ok(g.call(wins.id, wins.winner).ok, 'call winner');
  ok(g.call(loser.id, loser.cands.findIndex((_, i) => i !== loser.winner && i < 2)).ok, 'call loser');
  ok(g.call(hou.id, hou.cands.findIndex((_, i) => i !== hou.winner && i < 2)).ok, 'call wrong house');
  ok(g.call(retr.id, retr.winner).ok, 'call to retract');
  g.retract(retr.id);
  g.finishAll();
  const s = g.score();
  const exp = 1.5 * wins.weight - miscallPenalty(loser.weight) - miscallPenalty(hou.weight) - retractPenalty(retr.weight);
  near(s.points, exp, 'score = 1.5*correct - miscalls - retraction');
  ok(s.correct === 1 && s.miscalls === 2 && s.retracted === 1, `counts ${JSON.stringify(s)}`);
  near(miscallPenalty(25), 225, 'a House miscall costs 225 (matches the screenshot text)');
  near(raceWeight.PRES(10), 70, '10-EV state is worth 70');
  near(miscallPenalty(70), 360, '10-EV miscall is 360');
  near(retractPenalty(70), 65, '10-EV retraction is 65');
}

// ---------------------------------------------------------------------------------------------
// 3. Timing multipliers in turn mode (5-minute turns): same turn = x1.25, next turn = x0.75, a turn earlier = x1.75
// ---------------------------------------------------------------------------------------------
{
  const TM = 5;
  const results: Record<string, number[]> = { same: [], later: [], earlier: [] };
  for (const seed of ['TM1', 'TM2']) {
    const g = game({ seed, turnMinutes: TM, ai: 3 });
    const maxBold = Math.max(...g.scenario.rivals.map((r) => r.boldness));
    const mayCall = (c: Contest) => c.total > 0 && c.pctIn >= RIVAL_MIN_PCT_IN;
    const planned = new Map<string, { when: 'same' | 'later' | 'earlier'; cand: number }>();
    let guard = 0;
    while (!g.isFinished() && guard++ < 400 && planned.size < 9) {
      const fromT = g.t;
      // races every network is about to call at the end of THIS turn (all clear their thresholds)
      const about = g.contests.filter((c) => c.closeT <= fromT && !g.calls.has(c.id) && !c.rivalCalls.some(Boolean) && c.model && mayCall(c) && c.model.p >= maxBold && fromT - Math.min(...c.units.filter((u) => u.done > 0).map((u) => u.batches[0].t)) >= RIVAL_MIN_VOTE_AGE);
      for (const c of about) {
        if (planned.size >= 9) break;
        const when = (['same', 'later', 'earlier'] as const)[planned.size % 3];
        if (when === 'same') {
          g.call(c.id, c.model!.winner); // I act first, in the same turn the networks call
          planned.set(c.id, { when, cand: c.model!.winner });
        } else if (when === 'earlier') {
          // call a full turn before they would: not possible for a race they are about to call now, so handle below
          continue;
        } else {
          planned.set(c.id, { when, cand: c.model!.winner }); // call it AFTER the networks (next turn)
        }
      }
      g.endTurn();
      for (const [id, p] of planned) if (p.when === 'later' && !g.calls.has(id) && g.contests.find((c) => c.id === id)!.rivalCalls.some(Boolean)) g.call(id, p.cand);
    }
    g.finishAll();
    for (const [id, p] of planned) {
      const c = g.byId.get(id)!;
      const call = g.calls.get(id);
      if (!call || call.verdict !== 'confirmed') continue; // only right calls have a multiplier
      results[p.when].push(call.points / c.weight);
    }
  }
  ok(results.same.length > 0 && results.later.length > 0, `got turn-mode samples (same ${results.same.length}, later ${results.later.length})`);
  for (const m of results.same) near(m, 1.25, 'calling in the same turn as the networks is x1.25');
  for (const m of results.later) near(m, 0.75, 'calling one turn after the networks is x0.75');
}

// "a turn earlier" = x1.75: I call at turn k; networks only qualify at turn k+1
{
  const TM = 5;
  let seen = 0;
  for (const seed of ['TE1', 'TE2', 'TE3']) {
    const g = game({ seed, turnMinutes: TM, ai: 3 });
    const maxBold = Math.max(...g.scenario.rivals.map((r) => r.boldness));
    let guard = 0;
    while (!g.isFinished() && guard++ < 300) {
      const fromT = g.t;
      const firstVoteAge = (c: Contest) => fromT - Math.min(...c.units.filter((u) => u.done > 0).map((u) => u.batches[0].t));
      // look one turn ahead: races whose networks cannot call yet (not enough vote / age) but will have by next turn
      const soon = g.contests.filter((c) => c.closeT <= fromT && !g.calls.has(c.id) && !c.rivalCalls.some(Boolean) && c.model && c.total > 0 && c.model.p >= maxBold && (c.pctIn < RIVAL_MIN_PCT_IN || firstVoteAge(c) < RIVAL_MIN_VOTE_AGE) && firstVoteAge(c) >= RIVAL_MIN_VOTE_AGE - TM);
      if (soon.length) {
        const c = soon[0];
        const cand = c.model!.winner;
        g.call(c.id, cand);
        const callT = g.t;
        // find when the networks call
        let g2 = 0;
        while (!g.isFinished() && !c.rivalCalls.some(Boolean) && g2++ < 200) g.endTurn();
        const rt = Math.min(...c.rivalCalls.filter(Boolean).map((r) => r!.t));
        const diffTurns = (rt - callT) / TM;
        g.finishAll();
        const call = g.calls.get(c.id)!;
        if (call.verdict === 'confirmed') {
          const expected = c.weight * (1 + Math.max(-0.5, Math.min(1, (rt - callT) / (2 * TM))));
          near(call.points, expected, 'earlier-call multiplier follows 1 + clamp(diff / (2 * turn))');
          if (Math.abs(diffTurns - 1.5) < 1e-9) near(call.points / c.weight, 1.75, 'one turn earlier is x1.75');
          seen++;
        }
        break;
      }
      g.endTurn();
    }
  }
  console.log(`  earlier-call samples checked: ${seen}`);
}

// ---------------------------------------------------------------------------------------------
// 4. Rival rules quoted in the tutorial
// ---------------------------------------------------------------------------------------------
{
  const g = game({ seed: 'RULES', turnMinutes: 5 });
  ok(RIVAL_MIN_PCT_IN === 0.1 && RIVAL_MIN_VOTE_AGE === 20, 'tutorial says 10% in and 20 minutes');
  ok(g.scenario.rivals.every((r) => r.boldness >= 0.985 && r.boldness <= 0.9995), 'rival confidence between 98.5% and 99.95%');
  let blind = 0;
  let violations = 0;
  let guard = 0;
  while (!g.isFinished() && guard++ < 600) {
    const before = new Map(g.contests.map((c) => [c.id, { pct: c.pctIn, tot: c.total, ff: Math.min(Infinity, ...c.units.filter((u) => u.done > 0).map((u) => u.batches[0].t)), t: g.t }]));
    const r = g.endTurn()!;
    for (const k of r.rivalCalls) {
      const b = before.get(k.contestId)!;
      if (b.tot === 0) blind++;
      if (b.pct < RIVAL_MIN_PCT_IN || b.t - b.ff < RIVAL_MIN_VOTE_AGE) violations++;
    }
  }
  ok(blind === 0, 'no network ever calls with zero votes');
  ok(violations === 0, 'no network calls below 10% in or before the vote has been up 20 minutes');
}

// ---------------------------------------------------------------------------------------------
// 5. Clock grid + exact turn length + skip lands on boundaries (claims on the "Live clock or turns" page)
// ---------------------------------------------------------------------------------------------
for (const tm of [1, 2, 5, 10]) {
  const g = game({ turnMinutes: tm, seed: 'GRIDX' });
  for (let i = 0; i < 60 && !g.isFinished(); i++) {
    const from = g.t;
    const r = g.endTurn(i % 5 === 4 ? { skipQuiet: true } : {})!;
    ok(r.toT % tm === 0, `${tm}-min turn ends on the grid (${r.toT})`);
    if (i % 5 !== 4) ok(r.toT - from === tm, `${tm}-min turn is exactly ${tm} minutes`);
  }
}
ok(SPEEDS.length === 9 && SPEEDS[1] === 0.25 && new Game(generateScenario({ seed: 'S', modes: FULL, network: 'T', assist: 'rookie' })).speedIdx === 1, 'live clock has 9 speeds and starts at 0.25x');

// ---------------------------------------------------------------------------------------------
// 6. Leading bars never show a lead before votes exist, and never use the hidden result
// ---------------------------------------------------------------------------------------------
{
  const g = game({ seed: 'LEAD', playMode: 'live' });
  for (const k of ['PRES', 'SEN', 'HOU'] as const) {
    const t = g.tally(k);
    ok(t.leading[0] + t.leading[1] + t.leading[2] === 0, `${k}: nothing is "leading" before any votes`);
  }
  ok(g.tally('PRES').needed === 270 && g.tally('HOU').needed === 218 && g.tally('SEN').needed === 50, 'win lines 270 / 50 (tie-break line) / 218');
}

// ---------------------------------------------------------------------------------------------
// 7. Every tutorial page renders with sensible numbers; the page text quotes the right amounts
// ---------------------------------------------------------------------------------------------
{
  const html = pages().map((p) => ({ id: p.id, html: renderToStaticMarkup(<div>{p.body}</div>) }));
  for (const p of html) ok(!p.html.includes('NaN') && !p.html.includes('undefined') && p.html.length > 200, `page ${p.id} renders cleanly`);
  const calling = html.find((p) => p.id === 'calling')!.html;
  ok(calling.includes('>360<') || calling.includes('360'), 'calling page quotes the 360-point miscall');
  ok(/costs 360/.test(calling.replace(/<!-- -->/g, '')), 'calling page: "a miscall costs 360"');
  ok(/\(65 for that same state\)/.test(calling.replace(/<!-- -->/g, '')), 'calling page: retraction 65');
  const networks = html.find((p) => p.id === 'networks')!.html.replace(/<!-- -->/g, '');
  ok(/at least 10% of the expected vote/.test(networks) && /at least 20 election-minutes/.test(networks), 'networks page quotes 10% and 20 minutes');
  const modes = html.find((p) => p.id === 'modes')!.html.replace(/<!-- -->/g, '');
  ok(modes.includes('0.1×') && modes.includes('300×') && modes.includes('0.25×'), 'modes page lists the real speeds');
}

// ---------------------------------------------------------------------------------------------
// 8. The guided practice night can be completed, in order, with the real scenario
// ---------------------------------------------------------------------------------------------
{
  const g = new Game(generateScenario(PRACTICE_SETUP));
  ok(g.scenario.playMode === 'turn' && g.scenario.turnMinutes === 5 && g.scenario.assist === 'rookie', 'practice is turn-based, 5-minute turns, Rookie');
  ok(g.scenario.modes.pres && !g.scenario.modes.sen && !g.scenario.modes.hou, 'practice is presidential only');
  for (const s of ['IN', 'KY']) ok(g.byId.get(`PRES-${s}`)!.closeT === 0, `${s} closes at 6:00 PM`);
  const done = (id: string, selected: string | null, view: string) => PRACTICE_STEPS.find((s) => s.id === id)!.done!(g, selected, view);
  ok(!done('open', null, 'overview') && done('open', 'PRES-IN', 'overview'), 'step: open a race');
  ok(!done('turn', null, 'overview'), 'step: turn not done yet');
  ok(!done('votes', null, 'overview') && !done('ready', null, 'overview') && !done('call', null, 'overview'), 'later steps not pre-completed');
  let turns = 0;
  while (!done('turn', null, 'overview') && turns++ < 5) g.endTurn();
  ok(done('turn', null, 'overview') && g.turn === 2, 'step: end your first turn');
  while (!done('votes', null, 'overview') && turns++ < 60) g.endTurn();
  ok(done('votes', null, 'overview'), 'step: first votes arrive');
  const withVotes = g.contests.find((c) => c.total > 0)!;
  ok(done('panel', withVotes.id, 'overview') && !done('panel', null, 'overview'), 'step: read a race with votes');
  ok(done('map', null, 'president') && !done('map', null, 'overview'), 'step: county map');
  while (!done('ready', null, 'overview') && turns++ < 80) g.endTurn();
  ok(done('ready', null, 'overview'), 'step: a race becomes READY');
  const ready = g.contests.find((c) => c.total > 0 && c.model && c.model.p >= 0.995)!;
  ok(!done('call', null, 'overview'), 'call step not done before calling');
  ok(g.call(ready.id, ready.model!.winner).ok && done('call', null, 'overview'), 'step: make a first call');
  // and there is a window to be ahead of the networks: first rival call happens after the first READY
  const g2 = new Game(generateScenario(PRACTICE_SETUP));
  let firstReady = 0;
  let firstRival = 0;
  let firstVotes = 0;
  for (let i = 1; i <= 80; i++) {
    g2.endTurn();
    if (!firstVotes && g2.contests.some((c) => c.total > 0)) firstVotes = i;
    if (!firstReady && g2.contests.some((c) => c.total > 0 && c.model && c.model.p >= 0.995)) firstReady = i;
    if (!firstRival && g2.contests.some((c) => c.rivalCalls.some(Boolean))) firstRival = i;
  }
  ok(firstReady > 0 && firstRival > firstReady, `practice window: READY on turn ${firstReady}, first network call on turn ${firstRival}`);
  console.log(`  practice night: first votes turn ${firstVotes}, READY turn ${firstReady}, first network call turn ${firstRival}`);
}

console.log(`Tutorial checks passed (${checks} assertions).`);
