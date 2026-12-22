import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { deskMarkReason, deskMarksFor, updateDeskMarks, type DeskMarks } from '../src/ui/desk-marks';
import { deskWatchIds, preShowSummaryEvent, preShowWatch, watchlist } from '../src/ui/broadcast-graphics';
import type { Contest } from '../src/sim/types';

let checks = 0;
function ok(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
  checks++;
}

const makePrimary = (seed: string) => new Game(generateScenario({
  seed, network: 'x', modes: { pres: true, sen: false, hou: false }, assist: 'analyst', observer: {},
  primary: { version: 3, party: 'D', candidates: ['Avery Lane', 'Jordan Bell', 'Morgan Reed', 'Casey Park'] },
}));

// 1. A primary night must get desk labels, the same as a general race.
{
  const game = makePrimary('PRIMARY-DESK-LABELS-1');
  const primaries = game.contests.filter(c => c.primary);
  ok(primaries.length > 0, 'the primary season has primary contests');
  let marks: DeskMarks = {};
  // Labels clear once the desk calls a race, so record every race that is labelled at any point in its night.
  const labelledEver = new Set<string>();
  let steps = 0;
  while (!game.isFinished() && steps++ < 500000) {
    game.stepNextBatch();
    marks = updateDeskMarks(marks, game);
    for (const id of Object.keys(marks)) labelledEver.add(id);
  }
  ok(labelledEver.size > 0, `at least one primary race gets a desk label during its night (labelled ${labelledEver.size} of ${primaries.length})`);
}

// 2. The pre-night watchlist lists primary races, never fewer than five while any remain, and the summary counts them.
{
  const game = makePrimary('PRIMARY-DESK-LABELS-2');
  game.t = 0;
  const preShow = preShowWatch(game).map(race => race.contestId);
  const watch = deskWatchIds({}, game, { preShow, game });
  ok(watch.length >= 5, `the desk watches at least five primary races before the night (watching ${watch.length})`);
  ok(watch.every(id => game.byId.get(id)?.primary), 'the pre-night desk watchlist holds only primary races in a primary season');
  ok(preShowSummaryEvent(game, watch).headline === `THE DESK IS WATCHING ${watch.length} RACES TONIGHT`, 'the pre-night summary counts the races the desk watches');
}

// 3. A race the user stars is on the watchlist board, primary or not.
{
  const game = makePrimary('PRIMARY-DESK-LABELS-3');
  const star = game.contests.find(c => c.primary)!;
  const rows = watchlist(game, game, [star.id]).rows;
  ok(rows.some(row => row.contestId === star.id && row.flaggedBy?.includes('you')), 'a starred primary race appears on the watchlist board');
}

// 4. A primary whose leader is not the pre-night favourite is labelled surprise, with both names in the reason.
{
  const game = makePrimary('PRIMARY-DESK-LABELS-4');
  const c = game.contests.find(c => c.primary)! as Contest;
  game.t = c.closeT + 1;
  c.preExpect = c.cands.map((_, i) => (i === 0 ? 0.6 : i === 1 ? 0.4 : 0));
  c.votes = c.cands.map((_, i) => (i === 1 ? 500 : i === 0 ? 300 : 100));
  c.total = c.votes.reduce((sum, v) => sum + v, 0);
  c.pctIn = 0.5;
  const marks = deskMarksFor(game, c);
  ok(marks.includes('surprise'), 'a primary led by someone other than its pre-night favourite gets the surprise label');
  const reason = deskMarkReason(game, c, 'surprise');
  ok(reason.includes(c.cands[0]!.last) && reason.includes(c.cands[1]!.last), `the surprise reason names both candidates (got "${reason}")`);
}

console.log(`primary desk label tests passed (${checks} checks)`);
