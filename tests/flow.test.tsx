// Vote-flow data: every reported batch is recorded, adds up exactly to the race totals and to the by-type breakdown,
// survives a save/restore, and the screens that show it render with sane numbers.
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Ctx } from '../src/ui/store';
import { TurnReportModal } from '../src/ui/TurnReport';
import { biggestDrops, LatestDrops, VoteTypes } from '../src/ui/VoteFlow';

let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  if (!cond) throw new Error('FAILED: ' + msg);
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const FULL = { pres: true, sen: true, hou: true };
const setup = (seed: string) => ({ seed, playMode: 'turn' as const, turnMinutes: 10, modes: FULL, network: 'T', assist: 'rookie' as const });

// ---------------------------------------------------------------------------------------------
// 1. Ground truth: drops reproduce the totals exactly (for every race whose log was not truncated)
// ---------------------------------------------------------------------------------------------
{
  const g = new Game(generateScenario(setup('FLOW')));
  g.finishAll();
  let full = 0;
  let truncated = 0;
  for (const c of g.contests) {
    const drops = c.drops ?? [];
    ok(drops.length > 0, `${c.id} has drops`);
    for (let i = 1; i < drops.length; i++) ok(drops[i].t >= drops[i - 1].t, `${c.id} drops are in time order`);
    for (const d of drops) {
      ok(d.unit >= 0 && d.unit < c.units.length, `${c.id} drop unit index valid`);
      ok(d.type === 0 || d.type === 1 || d.type === 2, `${c.id} drop type valid`);
      ok(d.votes.length === c.cands.length, `${c.id} drop has a vote count per candidate`);
      ok(d.t >= c.closeT, `${c.id} drop is not before polls close`);
    }
    const totalBatches = c.units.reduce((n, u) => n + u.batches.length, 0);
    if (totalBatches <= 150) {
      full++;
      ok(drops.length === totalBatches, `${c.id} recorded every batch (${drops.length}/${totalBatches})`);
      for (let k = 0; k < c.cands.length; k++) ok(drops.reduce((n, d) => n + d.votes[k], 0) === c.votes[k], `${c.id} drops add up to candidate ${k}'s votes`);
      for (const type of [0, 1, 2]) {
        for (let k = 0; k < c.cands.length; k++) {
          const fromDrops = drops.filter((d) => d.type === type).reduce((n, d) => n + d.votes[k], 0);
          const fromUnits = c.units.reduce((n, u) => n + (u.repT[type]?.[k] ?? 0), 0);
          ok(fromDrops === fromUnits, `${c.id} type ${type}: drops (${fromDrops}) match the by-type breakdown (${fromUnits})`);
        }
      }
    } else {
      truncated++;
      ok(drops.length === 150, `${c.id} keeps the latest 150 drops`);
    }
  }
  console.log(`  drops checked: ${full} races fully reconciled, ${truncated} large races capped at 150`);
  ok(full > 400, 'most races are fully reconciled');
}

// ---------------------------------------------------------------------------------------------
// 2. Mid-night: screens render, "by type" shares add up, the turn-report list is windowed and sorted
// ---------------------------------------------------------------------------------------------
{
  const g = new Game(generateScenario(setup('FLOW2')));
  for (let i = 0; i < 40; i++) g.endTurn();
  const r = g.lastTurn!;
  const noop = () => {};
  const ctx = { game: g, selected: null, select: noop, view: 'overview' as const, setView: noop, openReport: noop, openSaves: noop, openHelp: noop, mp: null };
  const withVotes = g.contests.filter((c) => c.total > 0);
  ok(withVotes.length > 10, 'plenty of races have votes mid-night');
  for (const c of withVotes.slice(0, 40)) {
    const html = renderToStaticMarkup(
      <Ctx.Provider value={ctx}>
        <VoteTypes c={c} />
        <LatestDrops game={g} c={c} />
      </Ctx.Provider>,
    );
    ok(!html.includes('NaN') && !html.includes('undefined'), `${c.id} vote-flow renders cleanly`);
    ok(html.includes('How the votes were cast'), `${c.id} shows the by-type table`);
    ok(html.includes('Latest vote drops'), `${c.id} shows the latest drops`);
    const byType = [0, 1, 2].map((k) => sum(c.units.map((u) => sum(u.repT[k] ?? []))));
    ok(sum(byType) === c.total, `${c.id} by-type counts add up to votes counted`);
  }
  const big = biggestDrops(g, r.fromT, r.toT, 6);
  for (const b of big) ok(b.d.t > r.fromT && b.d.t <= r.toT, 'biggest drops are inside the turn window');
  for (let i = 1; i < big.length; i++) ok(big[i].total <= big[i - 1].total, 'biggest drops are sorted largest first');
  const modal = renderToStaticMarkup(
    <Ctx.Provider value={ctx}>
      <TurnReportModal game={g} watermark={0} onContinue={noop} />
    </Ctx.Provider>,
  );
  ok(!modal.includes('NaN') && !modal.includes('undefined'), 'turn report renders cleanly');
  if (big.length) ok(modal.includes('Biggest new vote drops this turn'), 'turn report lists the biggest new drops');
  ok(modal.includes('Turn recap') && modal.includes('What happened this turn'), 'between-turn report is explicitly a completed-turn recap');
  ok(!modal.includes('Newly look callable') && !modal.includes('called (+leading)'), 'recap does not recommend upcoming calls or count uncalled leads as gains');
  g.alerts.push(
    { id: 900001, t: r.fromT - 1, kind: 'call', text: 'PAST_TURN_SENTINEL', major: false },
    { id: 900002, t: r.fromT, kind: 'call', text: 'THIS_TURN_SENTINEL', major: false },
    { id: 900003, t: r.toT + 1, kind: 'call', text: 'FUTURE_TURN_SENTINEL', major: false },
  );
  const bounded = renderToStaticMarkup(<Ctx.Provider value={ctx}><TurnReportModal game={g} watermark={0} onContinue={noop}/></Ctx.Provider>);
  ok(bounded.includes('THIS_TURN_SENTINEL'), 'calls made at the start of the completed turn belong in its recap');
  ok(!bounded.includes('PAST_TURN_SENTINEL') && !bounded.includes('FUTURE_TURN_SENTINEL'), 'old and later-turn alerts cannot leak into the recap');
  g.alerts = g.alerts.filter(alert => alert.id < 900001);


  // ---------------------------------------------------------------------------------------------
  // 3. Save/restore keeps recent drops and the chart data stays valid and keeps growing
  // ---------------------------------------------------------------------------------------------
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  const g2 = Game.restore(generateScenario(setup('FLOW2')), snap);
  for (const c of withVotes.slice(0, 40)) {
    const c2 = g2.byId.get(c.id)!;
    const want = (c.drops ?? []).slice(-8);
    ok(JSON.stringify(c2.drops) === JSON.stringify(want), `${c.id} last 8 drops survive a save`);
    ok(c2.hist.every((h) => typeof h.t === 'number' && isFinite(h.m) && isFinite(h.pct)), `${c.id} chart points are valid objects after a restore`);
  }
  const probe = withVotes.find((c) => c.hist.length > 3)!;
  const n0 = g2.byId.get(probe.id)!.hist.length;
  for (let i = 0; i < 20; i++) {
    g.endTurn();
    g2.endTurn();
  }
  ok(g2.byId.get(probe.id)!.hist.length > n0, 'chart keeps growing after a restore');
  ok(JSON.stringify(g.contests.map((c) => c.votes)) === JSON.stringify(g2.contests.map((c) => c.votes)), 'restored game stays identical to the original');
}

console.log(`Vote-flow checks passed (${checks} assertions).`);
