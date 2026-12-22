import { performance } from 'node:perf_hooks';
import { Game } from '../src/sim/engine';
import { CycleGame, cycleGeneralGameSteps, cycleGeneralScenario } from '../src/sim/cycle-game';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';
import { cycleBroadcastSetup } from '../src/shared/broadcast-scenario';
import { completePrimarySummary, syncCycleStage } from '../src/ui/cycle-room';
import { runInSlices } from '../src/ui/sliced-task';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }

// runInSlices yields to the scheduler once its time budget is spent and still returns the iterator result.
{
  let clock = 0;
  const seen: number[] = [];
  let schedules = 0;
  const steps = (function* (): Generator<void, string, void> {
    for (let i = 0; i < 5; i++) { seen.push(i); clock += 2; yield; }
    return 'done';
  })();
  const result = await runInSlices(steps, {
    budgetMs: 3, now: () => clock,
    schedule: resume => { schedules++; queueMicrotask(resume); },
  });
  ok(result === 'done', 'sliced task returns its value');
  ok(seen.join() === '0,1,2,3,4', 'sliced task runs every step in order');
  ok(schedules >= 2, 'sliced task yields when the budget is spent');
}

// Cancellation stops the iterator without running more steps.
{
  let clock = 0, cancelled = false, seen = 0, schedules = 0;
  const steps = (function* (): Generator<void, boolean, void> {
    while (!cancelled) { seen++; clock += 2; yield; }
    return true;
  })();
  const result = await runInSlices(steps, {
    budgetMs: 1, now: () => clock, cancelled: () => cancelled,
    schedule: resume => { schedules++; cancelled = true; queueMicrotask(resume); },
  });
  ok(result === undefined, 'cancelled sliced task returns undefined');
  ok(schedules === 1 && seen === 1, 'cancelled sliced task stops after the current slice');
}

// A broadcast cycle projects directly into convention/recap without finishing the primary engine loop.
{
  const fake = {
    stage: 'primaries', conventionIndex: 0, conventionsSeen: [] as ('D' | 'R')[],
    get conventions() { return [{ party: 'D' }, { party: 'R' }]; },
  } as unknown as CycleGame;
  syncCycleStage(fake, 'convention');
  ok(fake.stage === 'convention' && fake.conventionIndex === 0 && fake.conventionsSeen.length === 0, 'primaries project to the first convention');
  syncCycleStage(fake, 'recap');
  ok(fake.stage === 'recap' && fake.conventionIndex === 1 && fake.conventionsSeen.join() === 'D,R', 'recap marks both conventions seen');
  syncCycleStage(fake, 'recap');
  ok(fake.stage === 'recap' && fake.conventionIndex === 1 && fake.conventionsSeen.join() === 'D,R', 'stage sync is idempotent');
}

// Complete summary tallies every batch per unit, including over a partially reported game.
{
  const unit = (time: number, votes: number[], partial: number[]) => ({
    expected: 100, batches: [{ t: time, type: 0, votes }], rep: [...partial], repT: [[...partial], [0, 0], [0, 0]], done: 0, total: 0,
  });
  const contest = {
    id: 'X', cands: [{}, {}], total: 0, unitsStarted: 0, unitsDone: 0, started: false, pctIn: 0, votes: [0, 0],
    units: [unit(1, [10, 5], [3, 1]), unit(2, [20, 1], [7, 2])],
  };
  const game = { scenario: { endT: 30 }, t: -5, contests: [contest] } as unknown as Game;
  completePrimarySummary(game);
  ok(contest.votes.join() === '30,6' && contest.total === 36, 'summary tallies contest votes');
  ok(contest.unitsDone === 2 && contest.unitsStarted === 2 && contest.started && contest.pctIn === 1, 'summary marks every unit complete');
  ok(contest.units[0].rep.join() === '10,5' && contest.units[0].repT[0].join() === '10,5' && contest.units[0].done === 1 && contest.units[0].total === 15, 'summary rebuilds unit totals from batches');
  ok(contest.units[1].rep.join() === '20,1' && contest.units[1].repT[0].join() === '20,1' && contest.units[1].total === 21, 'summary handles each unit');
  ok(game.t === 30, 'summary advances the game to the stage end');
}

// The sliced general-election build produces the same scenario and initial game state as the synchronous build.
{
  const options = {
    ...DEFAULT_ROOM_OPTIONS('STAGEPRELOAD'),
    generationVersion: 5 as const,
    cycle: { version: 1 as const, parties: ['D', 'R'] as ['D', 'R'], newsLevel: 'normal' as const },
    modes: { pres: true, sen: true, hou: true, gov: true },
    broadcast: { version: 1 as const, deskMode: 'ai' as const, observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } },
  };
  const setup = cycleBroadcastSetup(options);
  const cycle = CycleGame.start(setup);
  let schedules = 0;
  const sliced = await runInSlices(cycleGeneralGameSteps(setup, cycle.season), {
    budgetMs: 1, now: () => performance.now(),
    schedule: resume => { schedules++; queueMicrotask(resume); },
  });
  ok(!!sliced && schedules > 2, 'general-election build slices its work');
  if (sliced) {
    const sync = new Game(cycleGeneralScenario(setup, cycle.season));
    ok(JSON.stringify(sliced.scenario) === JSON.stringify(sync.scenario), 'sliced general scenario matches the synchronous build');
    ok(JSON.stringify(sliced.snapshot()) === JSON.stringify(sync.snapshot()), 'sliced general game state matches the synchronous build');
  }
}

console.log(`cycle room stage: ${checks} checks passed`);
