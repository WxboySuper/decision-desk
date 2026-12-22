import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { buildMpGame, replayLog } from '../src/ui/mp/replay';
import type { Scenario } from '../src/sim/types';
import type { PlayerInfo, RoomOptions, TurnResolution } from '../src/shared/protocol';

function scenario(version: 3 | 4, mode: 'live' | 'turn' = 'live'): Scenario {
  const result = generateScenario({
    generationVersion: version, seed: `uncertainty-${version}-${mode}`,
    modes: { pres: true, sen: false, hou: false, gov: false }, network: 'Desk',
    assist: 'rookie', playMode: mode, turnMinutes: 2, aiRivalCount: 0,
  });
  result.rivals = [];
  return result;
}

function gameFor(version: 3 | 4) {
  const game = new Game(scenario(version));
  const race = game.contests[0];
  game.jumpTo(race.closeT);
  return { game, race };
}

for (const [confidence, correctMultiplier, wrongMultiplier] of [
  [0, 1.5, 1.4], [0.3, 1.23, 1.22], [0.9, 0.69, 0.86], [1, 0.6, 0.8],
] as const) {
  const { game, race } = gameFor(4);
  race.total = 1;
  race.forecast = { margin: 0, sd: 100, volatility: 1 };
  race.model!.callConfidence = confidence;
  race.model!.p = confidence;
  assert.equal(game.call(race.id, race.winner).ok, true);
  const call = game.calls.get(race.id)!;
  assert.equal(call.confidence, confidence);
  assert.equal(game.callScoreBreakdown(call).uncertainty, correctMultiplier);
  assert.equal(game.callScoreBreakdown(call).total, race.weight * 1.5 * correctMultiplier);
  game.finishAll();
  assert.equal(game.score().points, race.weight * 1.5 * correctMultiplier);

  const wrong = gameFor(4);
  wrong.race.total = 1;
  wrong.race.forecast = { margin: 0, sd: 100, volatility: 1 };
  wrong.race.model!.callConfidence = confidence;
  wrong.race.model!.p = confidence;
  const wrongCand = (wrong.race.winner + 1) % wrong.race.cands.length;
  assert.equal(wrong.game.call(wrong.race.id, wrongCand).ok, true);
  wrong.game.finishAll();
  assert.equal(wrong.game.score().points, -(150 + 3 * wrong.race.weight) * wrongMultiplier);
}

// With no counted votes, prior forecast decidedness prevents safe races earning toss-up multipliers.
{
  const safe = gameFor(4);
  safe.race.total = 0;
  safe.race.forecast = { margin: 15, sd: 10, volatility: 1 };
  safe.race.model!.callConfidence = 0.3;
  assert.equal(safe.game.call(safe.race.id, safe.race.winner).ok, true);
  const safeCall = safe.game.calls.get(safe.race.id)!;
  const safeBreakdown = safe.game.callScoreBreakdown(safeCall);
  assert.equal(safeCall.confidenceModel, 0);
  assert.ok(safeCall.confidencePrior! > 0.85 && safeCall.confidencePrior! < 0.9);
  assert.ok(safeBreakdown.uncertainty >= 0.6 && safeBreakdown.uncertainty <= 0.8);
  assert.equal(safeBreakdown.confidenceUsed, safeCall.confidencePrior);

  const tossup = gameFor(4);
  tossup.race.total = 0;
  tossup.race.forecast = { margin: 0, sd: 10, volatility: 1 };
  tossup.race.model!.callConfidence = 0.3; // model-v4's no-evidence floor is not evidence.
  assert.equal(tossup.game.call(tossup.race.id, tossup.race.winner).ok, true);
  const tossupCall = tossup.game.calls.get(tossup.race.id)!;
  assert.equal(tossupCall.confidence, 0);
  assert.equal(tossup.game.callScoreBreakdown(tossupCall).uncertainty, 1.5);

  const miscall = gameFor(4);
  miscall.race.total = 0;
  miscall.race.forecast = { margin: 0, sd: 10, volatility: 1 };
  miscall.race.model!.callConfidence = 0.3;
  miscall.game.call(miscall.race.id, (miscall.race.winner + 1) % miscall.race.cands.length);
  miscall.game.finishAll();
  assert.equal(miscall.game.score().points, -(150 + 3 * miscall.race.weight) * 1.4);
}

// Once any votes are counted, the model score can raise effective confidence above the prior.
{
  const { game, race } = gameFor(4);
  race.total = 1;
  race.forecast = { margin: 0, sd: 10, volatility: 1 };
  race.model!.callConfidence = 0.98;
  race.model!.p = 0.98;
  assert.equal(game.call(race.id, race.winner).ok, true);
  const call = game.calls.get(race.id)!;
  assert.ok(call.confidenceModel! > call.confidencePrior!);
  assert.equal(call.confidence, call.confidenceModel);
  const breakdown = game.callScoreBreakdown(call);
  assert.equal(breakdown.confidenceModel, call.confidenceModel);
  assert.equal(breakdown.confidencePrior, call.confidencePrior);
  assert.equal(breakdown.confidenceUsed, call.confidence);
}

// V3 keeps its historical formulas even though new calls record confidence.
for (const correct of [true, false]) {
  const { game, race } = gameFor(3);
  race.model!.p = 0.9;
  assert.equal(game.call(race.id, correct ? race.winner : (race.winner + 1) % race.cands.length).ok, true);
  game.finishAll();
  assert.equal(game.score().points, correct ? race.weight * 1.5 : -(150 + 3 * race.weight));
}

// Snapshot and restore retain the call confidence used for scoring.
{
  const { game, race } = gameFor(4);
  race.model!.callConfidence = 0.3;
  race.total = 1;
  race.forecast = { margin: 0, sd: 100, volatility: 1 };
  assert.equal(game.call(race.id, race.winner).ok, true);
  const restored = Game.restore(game.scenario, game.snapshot());
  assert.equal(restored.calls.get(race.id)?.confidence, 0.3);
  assert.equal(restored.calls.get(race.id)?.confidenceModel, 0.3);
  assert.equal(restored.calls.get(race.id)?.confidencePrior, 0);
  assert.deepEqual(restored.callScoreBreakdown(restored.calls.get(race.id)!), game.callScoreBreakdown(game.calls.get(race.id)!));
}

// Rival confidence components survive the compact contest snapshot representation.
{
  const s = scenario(4);
  s.rivals = [{ name: 'Rival', short: 'R', boldness: 0, delay: 0 }];
  const game = new Game(s);
  const race = game.contests[0];
  game.jumpTo(race.closeT);
  race.total = 1;
  race.forecast = { margin: 0, sd: 100, volatility: 1 };
  race.model!.callConfidence = 0.75;
  race.rivalCalls[0] = { t: game.t, cand: race.winner, confidence: 0.75, confidenceModel: 0.75, confidencePrior: 0 };
  const restored = Game.restore(game.scenario, game.snapshot());
  assert.deepEqual(restored.byId.get(race.id)?.rivalCalls[0], race.rivalCalls[0]);
}

// Turn-mode AI calls are stamped halfway through the turn but use the identical shared state at fromT.
{
  const s = scenario(4, 'turn');
  s.rivals = [{ name: 'AI Rival', short: 'AI', boldness: 0, delay: 0 }];
  const game = new Game(s);
  const fromT = game.t;
  const race = game.contests.find(contest => contest.closeT <= fromT)!;
  assert.ok(race);
  race.total = 100;
  race.pctIn = 0.2;
  race.units[0].done = 1;
  race.units[0].batches[0].t = fromT - 25;
  race.model!.callConfidence = 0.8;
  race.model!.p = 0.8;
  race.model!.pLeader = 1;
  const report = game.endTurn();
  assert.ok(report);
  const call = race.rivalCalls[0];
  assert.ok(call);
  assert.equal(call.t, fromT + game.turnMinutes / 2);
  assert.equal(call.confidenceModel, 0.8);
  assert.equal(call.confidence, Math.max(call.confidenceModel!, call.confidencePrior!));
}

// Two multiplayer clients replaying the same log derive matching points and standings.
{
  const options = {
    seed: 'uncertainty-mp-replay', modes: { pres: true, sen: false, hou: false, gov: false },
    network: 'unused', assist: 'rookie', playMode: 'turn', turnMinutes: 2,
    generationVersion: 4, collectiveReports: false, tooCloseProjections: true,
  } as unknown as RoomOptions;
  const you: PlayerInfo = { id: 'you', name: 'You', host: true, connected: true };
  const other: PlayerInfo = { id: 'other', name: 'Other', host: false, connected: true };
  const left = buildMpGame(options, you, [other]);
  const right = buildMpGame(options, you, [other]);
  const raceId = left.contests[0].id;
  const log: TurnResolution[] = [{ turn: 1, submissions: {
    you: [{ contestId: raceId, cand: left.byId.get(raceId)!.winner }],
    other: [{ contestId: raceId, cand: left.byId.get(raceId)!.winner }],
  } }];
  replayLog(left, log, 0, you.id, [other]);
  replayLog(right, log, 0, you.id, [other]);
  left.finishAll(); right.finishAll();
  assert.deepEqual(left.score(), right.score());
  assert.deepEqual(left.standings(), right.standings());
  assert.equal(left.calls.get(raceId)?.confidence, left.byId.get(raceId)?.rivalCalls[0]?.confidence);
  assert.equal(left.calls.get(raceId)?.confidencePrior, left.byId.get(raceId)?.rivalCalls[0]?.confidencePrior);
}

// Rival standings use the captured confidence too.
{
  const s = scenario(4);
  s.rivals = [{ name: 'Rival', short: 'R', boldness: 0, delay: 0 }];
  const game = new Game(s);
  const race = game.contests[0];
  game.jumpTo(race.closeT);
  race.model!.callConfidence = 0.3;
  race.model!.p = 0.3;
  race.total = 1;
  race.forecast = { margin: 0, sd: 100, volatility: 1 };
  race.rivalCalls[0] = { t: game.t, cand: race.winner, confidence: 0.3, confidenceModel: 0.3, confidencePrior: 0 };
  race.unitsDone = race.units.length;
  assert.equal(game.standings().find(row => row.name === 'Rival')?.points, race.weight * 1.5 * 1.23);
}

console.log('Uncertainty scoring checks passed.');
