import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { deskMarksFor, updateDeskMarks, type DeskMarks } from '../src/ui/desk-marks';
import type { MarkKind } from '../src/ui/race-notes';

function ok(value: unknown, message: string) { if (!value) throw new Error(message); checks++; }
let checks = 0;
const options = (seed: string) => ({
  seed, network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst' as const, observer: {},
});
const kinds: MarkKind[] = ['close', 'long', 'almost', 'waiting', 'flip', 'eday', 'counties', 'doubt'];

function run(seed: string, withMarks: boolean) {
  const game = new Game(generateScenario(options(seed)));
  let marks: DeskMarks = {};
  const seen = new Set<MarkKind>();
  const firstCounts: Partial<Record<MarkKind, number>> = {};
  let marksBeforeClose = false;
  let marksAfterCall = false;
  let timestampChangedWhilePresent = false;
  let failedIdentityReuse = false;
  let steps = 0;
  while (!game.isFinished() && steps++ < 500000) {
    game.stepNextBatch();
    if (!withMarks) continue;
    const before = marks;
    marks = updateDeskMarks(marks, game);
    for (const contest of game.contests) {
      const active = marks[contest.id] ?? {};
      if (game.t < contest.closeT && Object.keys(active).length > 0) marksBeforeClose = true;
      if (game.deskCallFor(contest.id) && Object.keys(active).length > 0) marksAfterCall = true;
      for (const [kind, time] of Object.entries(active) as [MarkKind, number][]) {
        seen.add(kind);
        const previousTime = before[contest.id]?.[kind];
        if (previousTime === undefined) {
          firstCounts[kind] = (firstCounts[kind] ?? 0) + 1;
        } else if (previousTime !== time) timestampChangedWhilePresent = true;
      }
    }
    if (before === marks && updateDeskMarks(marks, game) !== marks) failedIdentityReuse = true;
  }
  if (!game.isFinished()) {
    game.finishAll();
    if (withMarks) marks = updateDeskMarks(marks, game);
  }
  ok(game.isFinished(), `${seed} observer night finishes`);
  ok(!marksBeforeClose, `${seed} has no marks before polls close`);
  ok(!marksAfterCall, `${seed} has no marks on desk-called races`);
  ok(!timestampChangedWhilePresent, `${seed} preserves timestamps while marks persist`);
  ok(!failedIdentityReuse, `${seed} returns the same object when marks are unchanged`);
  return { game, marks, seen, firstCounts };
}

const first = run('BCR-MARKS-1', true);
const second = run('BCR-MARKS-2', true);
const seen = new Set([...first.seen, ...second.seen]);
for (const kind of kinds) ok(seen.has(kind), `mark kind '${kind}' appears in one of the two observer nights`);

const baseline = run('BCR-MARKS-1', false);
ok(JSON.stringify([...first.game.calls]) === JSON.stringify([...baseline.game.calls]), 'desk calls match with and without display mark updates');

const counts: Partial<Record<MarkKind, number>> = {};
for (const kind of kinds) counts[kind] = (first.firstCounts[kind] ?? 0) + (second.firstCounts[kind] ?? 0);
console.log(`desk marks tests passed (${checks} checks); first-set marks across two nights: ${JSON.stringify(counts)}`);
