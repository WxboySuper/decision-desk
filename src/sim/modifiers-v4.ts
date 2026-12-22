import type { Contest, Difficulty, Scenario, SituationModifier, Unit } from './types';
import { hashSeed, makeRng } from './rng';

type ModifierId = SituationModifier['id'];
const MODIFIERS: { id: ModifierId; label: string }[] = [
  { id: 'slow-awkward-race', label: 'Slow, awkward race' },
  { id: 'reversing-mirage', label: 'Reversing mirage' },
  { id: 'large-county-mail-dump', label: 'Large-county mail dump' },
  { id: 'polls-early-disagree', label: 'Polls and early returns disagree' },
  { id: 'recount-margin', label: 'Recount-margin race' },
  { id: 'central-count-last', label: 'Central-count city reports last' },
];

const SETTINGS: Record<Exclude<Difficulty, 'normal'>, { chance: number; strength: number }> = {
  // High-profile races get a 1.1x draw weight; House seats retain the base rate.
  calm: { chance: 1 / 60, strength: .55 },
  wild: { chance: 1 / 10, strength: .85 },
  chaos: { chance: 1 / 4, strength: 1 },
};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const officeOf = (contest: Contest) => contest.kind === 'PRES' || contest.kind === 'PRES_CD' ? 'PRES' : contest.kind;
const totalVotes = (unit: Unit) => sum(unit.batches.map(batch => sum(batch.votes)));

function latestTime(contest: Contest): number {
  return Math.max(0, ...contest.units.flatMap(unit => unit.batches.map(batch => batch.t)));
}

function delayBatch(unit: Unit, batchIndex: number, time: number): void {
  unit.batches[batchIndex].t = Math.max(time, ...unit.batches.map(batch => batch.t));
  unit.batches.sort((a, b) => a.t - b.t);
}

function topPair(contest: Contest): [number, number] | null {
  if (contest.primary) {
    const [first, second] = contest.finalVotes.map((votes, index) => ({ votes, index }))
      .sort((a, b) => b.votes - a.votes).slice(0, 2);
    return first && second ? [first.index, second.index] : null;
  }
  const d = contest.cands.findIndex(candidate => candidate.party === 'D');
  const r = contest.cands.findIndex(candidate => candidate.party === 'R');
  return d < 0 || r < 0 ? null : [d, r];
}

/** Transfer votes between the top two candidates without changing the batch size. */
function transfer(batch: { votes: number[] }, pair: [number, number], deltaD: number): number {
  const [d, r] = pair;
  if (deltaD > 0) {
    const moved = Math.min(Math.floor(deltaD), batch.votes[r]);
    batch.votes[d] += moved;
    batch.votes[r] -= moved;
    return moved;
  }
  const moved = Math.min(Math.floor(-deltaD), batch.votes[d]);
  batch.votes[d] -= moved;
  batch.votes[r] += moved;
  return -moved;
}

function transferCapacity(batch: { votes: number[] }, pair: [number, number], deltaD: number): number {
  return batch.votes[deltaD >= 0 ? pair[1] : pair[0]] ?? 0;
}

/** Shift the early aggregate toward a requested margin and offset it in late batches. */
function tiltEarly(contest: Contest, pair: [number, number], desiredMargin: number): number {
  const early = contest.units.flatMap(unit => unit.batches.filter(batch => batch.type === 0))
    .sort((a, b) => sum(b.votes) - sum(a.votes));
  const late = contest.units.flatMap(unit => unit.batches.filter(batch => batch.type !== 0))
    .sort((a, b) => sum(b.votes) - sum(a.votes));
  const [d, r] = pair;
  const currentMargin = sum(early.map(batch => batch.votes[d] - batch.votes[r]));
  const earlyTotal = sum(early.map(batch => sum(batch.votes)));
  let requested = Math.round((desiredMargin / 100 * earlyTotal - currentMargin) / 2);
  if (!requested) return 0;
  const direction = Math.sign(requested);
  let availableEarly = sum(early.map(batch => transferCapacity(batch, pair, requested)));
  let availableLate = sum(late.map(batch => transferCapacity(batch, pair, -requested)));
  requested = direction * Math.min(Math.abs(requested), availableEarly, availableLate);
  let remaining = Math.abs(requested);
  for (const batch of early) {
    if (!remaining) break;
    remaining -= Math.abs(transfer(batch, pair, direction * remaining));
  }
  const moved = Math.abs(requested) - remaining;
  remaining = moved;
  for (const batch of late) {
    if (!remaining) break;
    remaining -= Math.abs(transfer(batch, pair, -direction * remaining));
  }
  return moved;
}

function updateFinal(contest: Contest): void {
  contest.finalVotes = contest.cands.map((_, index) => contest.units.reduce((total, unit) =>
    total + unit.batches.reduce((subtotal, batch) => subtotal + (batch.votes[index] ?? 0), 0), 0));
  contest.winner = contest.finalVotes.reduce((winner, votes, index) => votes > contest.finalVotes[winner] ? index : winner, 0);
}

function applyModifier(contest: Contest, id: ModifierId, strength: number, rngSeed: string): SituationModifier {
  const r = makeRng(hashSeed(rngSeed));
  const pair = topPair(contest);
  const allBatches = contest.units.flatMap((unit, ui) => unit.batches.map((batch, bi) => ({ unit, ui, bi, batch })));
  let detail = '';

  if (id === 'slow-awkward-race') {
    const largest = allBatches.slice().sort((a, b) => sum(b.batch.votes) - sum(a.batch.votes));
    const held = [] as typeof largest;
    let heldVotes = 0;
    const holdTarget = sum(allBatches.map(item => sum(item.batch.votes))) * .93;
    for (const item of largest) {
      if (heldVotes >= holdTarget) break;
      held.push(item); heldVotes += sum(item.batch.votes);
    }
    const heldAt = latestTime(contest) + 45 + r.int(0, 20);
    for (const item of held) item.batch.t = heldAt;
    for (const unit of contest.units) unit.batches.sort((a, b) => a.t - b.t);
    detail = `The largest batches, led by ${held[0].unit.name}, hold over nine-tenths of the vote until the end of the count.`;
  } else if (id === 'central-count-last') {
    const city = contest.units.reduce((best, unit) => unit.urban > best.urban ? unit : best);
    const last = city.batches.length - 1;
    delayBatch(city, last, latestTime(contest) + 45 + r.int(0, 30));
    detail = `${city.name} reports its final batch after the rest of the race.`;
  } else if (id === 'large-county-mail-dump') {
    const unit = contest.units.reduce((best, item) => totalVotes(item) > totalVotes(best) ? item : best);
    const mail = unit.batches.filter(batch => batch.type === 0).sort((a, b) => a.t - b.t);
    const dump = mail[mail.length - 1];
    if (dump) {
      dump.t = Math.max(dump.t, latestTime(contest) - 15 + r.int(0, 10));
      unit.batches.sort((a, b) => a.t - b.t);
      detail = `A large mail batch from ${unit.name} arrives in one late report.`;
    } else detail = `The largest reporting unit, ${unit.name}, releases its mail batch late.`;
  } else if ((id === 'reversing-mirage' || id === 'polls-early-disagree') && pair) {
    const [d, rep] = pair;
    const finalSign = Math.sign(contest.finalVotes[d] - contest.finalVotes[rep]) || 1;
    const sign = id === 'polls-early-disagree' && contest.pollAvg
      ? (contest.pollAvg[d] >= contest.pollAvg[rep] ? -1 : 1)
      : -finalSign;
    const targetMargin = (id === 'reversing-mirage' ? 16 : 12) * strength;
    const moved = tiltEarly(contest, pair, sign * targetMargin);
    detail = id === 'reversing-mirage'
      ? `The early-vote margin is tilted about ${targetMargin.toFixed(0)} points toward the eventual losing side; later reports offset it.`
      : `Early returns oppose the prior poll average by about ${targetMargin.toFixed(0)} margin points; later reports offset them.`;
    if (!moved) detail = 'Early returns lean against the prior direction; later reports preserve the final result.';
  } else if (id === 'recount-margin' && pair) {
    const [d, rep] = pair;
    const margin = contest.finalVotes[d] - contest.finalVotes[rep];
    const target = Math.max(1, Math.floor((contest.finalVotes[d] + contest.finalVotes[rep]) * (.001 + .003 * strength)));
    const needed = margin > 0 ? Math.max(0, Math.floor((margin - target) / 2)) : Math.max(0, Math.floor((-margin - target) / 2));
    let left = needed;
    for (const { batch } of allBatches.sort((a, b) => sum(b.batch.votes) - sum(a.batch.votes))) {
      if (!left) break;
      const moved = transfer(batch, pair, margin > 0 ? -left : left);
      left -= Math.abs(moved);
    }
    updateFinal(contest);
    detail = 'The final margin lands within recount range.';
  } else detail = 'Reporting timing differs from the usual pattern.';

  return { id, label: MODIFIERS.find(modifier => modifier.id === id)!.label, detail };
}

/** Add truth-side modifiers after ordinary v4 generation so baseline draws and desk priors stay fixed. */
export function applyV4SituationModifiers(scenario: Scenario, difficulty: Difficulty): Scenario {
  if ((scenario.generationVersion ?? 1) < 4 || difficulty === 'normal') return scenario;
  const settings = SETTINGS[difficulty];
  if (!settings) throw new Error(`Unsupported scenario difficulty: ${difficulty}`);
  const summary: SituationModifier[] = [];
  for (const contest of scenario.contests) {
    const office = officeOf(contest);
    const officeWeight = office === 'HOU' ? 1 : 1.1;
    const draw = makeRng(hashSeed(`${scenario.seed}:modifiers:4:${office}:${contest.id}:draw`));
    if (draw.next() >= Math.min(.95, settings.chance * officeWeight)) continue;
    const modifierRng = makeRng(hashSeed(`${scenario.seed}:modifiers:4:${office}:${contest.id}:kind`));
    let modifier = modifierRng.pick(MODIFIERS);
    if (contest.primary && modifier.id === 'recount-margin') {
      const prior = contest.pollAvg ?? contest.preExpect;
      const pair = prior.map((share, index) => ({ share, index })).sort((a, b) => b.share - a.share).slice(0, 2);
      const priorGap = pair.length === 2 ? Math.abs(pair[0].share - pair[1].share) * 100 : Infinity;
      // A recount result is appropriate when the prior already describes a close contest.
      // In a prior-safe primary, make it a late report instead of overriding that desk evidence.
      if (priorGap > 8) modifier = MODIFIERS.find(item => item.id === 'central-count-last')!;
    }
    const active = applyModifier(contest, modifier.id, settings.strength, `${scenario.seed}:modifiers:4:${office}:${contest.id}`);
    (contest.modifiers ??= []).push(active);
    summary.push({ ...active, detail: `${contest.label}: ${active.detail}` });
  }
  scenario.difficulty = difficulty;
  scenario.modifiers = summary;
  scenario.endT = Math.max(0, ...scenario.contests.flatMap(item => item.units.flatMap(unit => unit.batches.map(batch => batch.t))));
  return scenario;
}
