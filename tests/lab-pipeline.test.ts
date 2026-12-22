// End-to-end check of the local lab pipeline: a generation-4 president-only night, the v4 desk model inside
// the Game, the telemetry recorder, and the post-game reveal.
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { TelemetryRecorder } from '../src/sim/telemetry';

let checks = 0;
function ok(condition: unknown, message: string): asserts condition {
  checks++;
  if (!condition) throw new Error('FAILED: ' + message);
}

const scenario = generateScenario({
  seed: 'LABPIPE1', generationVersion: 4, modes: { pres: true, sen: false, hou: false, gov: false },
  network: 'Lab', assist: 'rookie', playMode: 'live', turnMinutes: 10,
});
ok(scenario.generationVersion === 4, 'the night is generation 4');
ok(scenario.env.archetype.startsWith('Prior world v4'), 'v4 report label comes from the v4 inputs');

const game = new Game(scenario);
const recorder = new TelemetryRecorder(game, { timestamp: '2026-01-01T00:00:00.000Z', buildLabel: 'pipeline-test' });
recorder.attach();

// Before any vote is counted the desk may not look decided, and v4 fields must exist once votes arrive.
let sawCallConfidence = false;
let maxPreVote = 0;
let calls = 0;
while (!game.isFinished()) {
  game.stepNextBatch();
  for (const contest of game.contests) {
    const model = contest.model;
    if (contest.total === 0 && model) maxPreVote = Math.max(maxPreVote, model.callConfidence ?? model.p);
    if (contest.total > 0 && model) {
      ok(typeof model.callConfidence === 'number' && typeof model.pLeader === 'number', 'v4 model fields are present');
      ok(model.p === model.callConfidence, 'in v4 the UI-facing p is the call confidence');
      sawCallConfidence = true;
      if (!game.calls.has(contest.id) && game.t >= contest.closeT && model.callConfidence! >= 0.97) {
        game.call(contest.id, model.winner);
        calls++;
      }
    }
  }
}
ok(sawCallConfidence, 'the v4 model ran during the night');
ok(maxPreVote <= 0.3 + 1e-9, `no race exceeds the 30% cap before its first vote (max ${maxPreVote.toFixed(3)})`);
ok(calls > 0, 'a confidence-driven player made calls');

const report = recorder.finalize();
const tracked = game.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD');
ok(report.setup.generationVersion === 4, 'telemetry records the generation version');
ok(report.snapshots.some(s => s.contests.some(c => typeof c.model?.callConfidence === 'number')), 'snapshots carry call confidence');
ok(report.reveal && Object.keys(report.reveal.contests).length === tracked.length, 'the reveal covers every tracked race');
ok(JSON.stringify(report.reveal!.scenario).includes('Prior world v4'), 'the reveal explains how the night was generated');
for (const c of tracked) {
  const last = [...report.snapshots].reverse().flatMap(s => s.contests).find(x => x.id === c.id);
  ok(last && last.pctIn === 1, `${c.id} has a final 100% reading`);
}
ok(report.reveal!.score.correct + report.reveal!.score.miscalls === calls, 'every confident call was scored');
console.log(`Lab pipeline test passed (${checks} checks, ${calls} calls, ${report.snapshots.length} snapshots).`);
