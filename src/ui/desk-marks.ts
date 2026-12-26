import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { fmtCloseHour, fmtPct, leaderIdx, leadMargin, partyColor } from './format';
import type { MarkKind } from './race-notes';

/** Contest id to the display marks and the sim minute when each first appeared. */
export type DeskMarks = Record<string, Partial<Record<MarkKind, number>>>;

/** Shared display thresholds. Probabilities are fractions, margins are vote share. */
/** The desk status' own lines (display only). */
export const DESK_STATUS = {
  /** Too close to call needs this share counted, a margin under this (fraction, 0.02 = 2 points) and a model below this. */
  tooCloseMinCounted: 0.5, tooCloseMargin: 0.02, tooCloseMaxConfidence: 0.75,
  /** Below this share counted, an unsure model reads "Too early"; above it, "Close race". */
  earlyMaxCounted: 0.3,
};

export const DESK_MARK_THRESHOLDS = {
  closeMargin: 0.03,
  longMargin: 0.015,
  longMinCounted: 0.5,
  longOutstandingShare: 0.3,
  almostMinConfidence: 0.85,
  callThreshold: 0.995,
  waitingUnitShare: 0.15,
  waitingMinCounted: 0.7,
  countiesMaxReportedShare: 0.5,
  edayMinEarlyVotes: 0.1,
  edayMaxReportedShare: 0.25,
  edayMinExpectedShare: 0.15,
  doubtMinCounted: 0.7,
  doubtMinConfidence: 0.8,
  /** Primaries only: share counted before the surprise label can fire, and how far under expectation the favourite must be. */
  surpriseMinCounted: 0.2,
  surpriseUnderShare: 0.1,
} as const;

const confidenceFor = (contest: Contest): number => contest.model?.callConfidence ?? contest.model?.p ?? 0;
const currentLeader = (contest: Contest): number => leaderIdx(contest);
const modelLeader = (contest: Contest): number | null => {
  const model = contest.model;
  if (!model) return null;
  return model.pLeader !== undefined ? (model.pLeader >= 0.5 ? model.a : model.b) : model.winner;
};

export interface DeskStatus {
  key: 'closedPolls' | 'awaiting' | 'early' | 'leaning' | 'almost' | 'close' | 'tooClose' | 'deskCalled' | 'called';
  label: string;
  detail: string;
  tone: string;
}

/** The AI desk's current read, including calls waiting to air. */
export function deskStatus(game: Game, contest: Contest, isAired: (id: string) => boolean): DeskStatus {
  const grey = '#aab5c4';
  const amber = '#ffab57';
  const deskCall = game.deskCallFor(contest.id);
  if (isAired(contest.id)) {
    const call = game.calls.get(contest.id) ?? deskCall;
    if (call && !('verdict' in call && call.verdict === 'retracted')) {
      const winner = contest.cands[call.cand];
      return { key: 'called', label: `Called · ${winner.last}`, detail: `The projection for ${winner.name} has aired.`, tone: '#62cd91' };
    }
  }
  if (deskCall) {
    return { key: 'deskCalled', label: 'Desk called · not aired', detail: `The desk projects ${contest.cands[deskCall.cand].name} to win.`, tone: '#ffd664' };
  }
  if (game.t < contest.closeT) {
    return { key: 'closedPolls', label: 'Polls open', detail: `Polls close at ${fmtCloseHour(contest.closeT)} ET.`, tone: grey };
  }
  if (contest.total === 0) {
    return { key: 'awaiting', label: 'Awaiting first votes', detail: 'Polls have closed and no votes have been reported.', tone: grey };
  }

  // Match the probability used to schedule house desk calls.
  const confidence = contest.model?.pLeader ?? contest.model?.p ?? 0;
  const pct = fmtPct(confidence, 0);
  const margin = leadMargin(contest);
  // Too close to call: plenty counted, a tiny margin, and a model that can't separate them.
  if (contest.pctIn >= DESK_STATUS.tooCloseMinCounted && margin < DESK_STATUS.tooCloseMargin && confidence < DESK_STATUS.tooCloseMaxConfidence) {
    return { key: 'tooClose', label: 'Too close to call', detail: `${fmtPct(contest.pctIn, 0)} counted, under ${DESK_STATUS.tooCloseMargin * 100} points apart, and the model is only at ${pct}.`, tone: amber };
  }
  // "Too early" means exactly that: hardly anything counted, or an unsure model with little counted.
  if (contest.pctIn < 0.05) {
    return { key: 'early', label: 'Too early', detail: 'Less than 5% of the vote has been counted.', tone: grey };
  }
  if (confidence < 0.6 && contest.pctIn < DESK_STATUS.earlyMaxCounted) {
    return { key: 'early', label: 'Too early', detail: `Only ${fmtPct(contest.pctIn, 0)} counted and the model is at ${pct}.`, tone: grey };
  }
  if (margin < DESK_MARK_THRESHOLDS.closeMargin || confidence < 0.6) {
    return { key: 'close', label: 'Close race', detail: margin < DESK_MARK_THRESHOLDS.closeMargin ? 'The counted vote has a margin of less than 3 points.' : `The model is only at ${pct} with ${fmtPct(contest.pctIn, 0)} counted.`, tone: amber };
  }

  const leader = contest.cands[contest.model?.winner ?? currentLeader(contest)];
  const tone = partyColor(leader.party);
  const threshold = game.deskCallThreshold ?? DESK_MARK_THRESHOLDS.callThreshold;
  if (confidence >= threshold || confidence >= DESK_MARK_THRESHOLDS.almostMinConfidence) {
    const detail = confidence >= threshold
      ? `The model is at ${pct} confidence and the desk has yet to issue a call.`
      : `The model is at ${pct} confidence, below the desk's ${fmtPct(threshold, 1)} call threshold.`;
    return { key: 'almost', label: `Almost ready · ${pct}`, detail, tone };
  }
  return { key: 'leaning', label: `Leaning ${leader.last} · ${pct}`, detail: `The model favors ${leader.name} at ${pct} confidence.`, tone };
}

/** The pre-night favourite of a primary: the candidate with the largest expected share (index), or -1. */
function expectedFavourite(contest: Contest): number {
  const expected = contest.preExpect ?? [];
  let best = -1;
  expected.forEach((share, i) => { if (best < 0 || share > (expected[best] ?? 0)) best = i; });
  return best;
}

export interface PrimarySurprise {
  leader: number;
  favourite: number;
  /** The leader is someone other than the pre-night favourite, or the favourite is well under its pre-night share. */
  kind: 'leader' | 'under';
}

/** The primary surprise read (primaries only): who leads against who was expected, once enough is counted. */
export function primarySurprise(contest: Contest): PrimarySurprise | null {
  if (!contest.primary || contest.total <= 0 || contest.pctIn < DESK_MARK_THRESHOLDS.surpriseMinCounted) return null;
  const favourite = expectedFavourite(contest);
  const leader = currentLeader(contest);
  if (favourite < 0 || leader < 0) return null;
  if (leader !== favourite) return { leader, favourite, kind: 'leader' };
  const expected = contest.preExpect[favourite] ?? 0;
  const counted = (contest.votes[favourite] ?? 0) / contest.total;
  return counted < expected - DESK_MARK_THRESHOLDS.surpriseUnderShare ? { leader, favourite, kind: 'under' } : null;
}

/** Return the current producer-facing marks for an unresolved, closed race. */
export function deskMarksFor(game: Game, contest: Contest): MarkKind[] {
  if (game.t < contest.closeT || game.deskCallFor(contest.id)) return [];

  const marks: MarkKind[] = [];
  const leader = currentLeader(contest);
  const margin = leadMargin(contest);
  const confidence = confidenceFor(contest);
  const projectedLeader = modelLeader(contest);
  const expectedTotal = contest.units.reduce((sum, unit) => sum + unit.expected, 0);
  const outstanding = contest.units.filter(unit => unit.done < unit.batches.length);
  const remainingShare = expectedTotal > 0
    ? outstanding.reduce((sum, unit) => sum + Math.max(0, unit.expected - unit.total), 0) / expectedTotal
    : 0;

  if (contest.total > 0 && margin < DESK_MARK_THRESHOLDS.closeMargin) marks.push('close');
  if ((contest.total > 0 && margin < DESK_MARK_THRESHOLDS.longMargin && contest.pctIn >= DESK_MARK_THRESHOLDS.longMinCounted)
    || (contest.total > 0 && margin < DESK_MARK_THRESHOLDS.closeMargin && remainingShare >= DESK_MARK_THRESHOLDS.longOutstandingShare)) marks.push('long');

  if (confidence >= DESK_MARK_THRESHOLDS.almostMinConfidence && confidence < DESK_MARK_THRESHOLDS.callThreshold) marks.push('almost');

  const largeOutstandingUnit = outstanding.some(unit => expectedTotal > 0
    && Math.max(0, unit.expected - unit.total) / expectedTotal >= DESK_MARK_THRESHOLDS.waitingUnitShare);
  if (largeOutstandingUnit && contest.pctIn >= DESK_MARK_THRESHOLDS.waitingMinCounted && confidence >= DESK_MARK_THRESHOLDS.almostMinConfidence) marks.push('waiting');

  if (leader >= 0 && projectedLeader !== null && projectedLeader !== leader) marks.push('flip');
  if (primarySurprise(contest)) marks.push('surprise');

  // Batch types explicitly distinguish early/mail (0) from Election Day (1).
  // Mark when early votes have arrived but most expected Election Day votes remain.
  const earlyVotes = contest.units.reduce((sum, unit) => sum + unit.repT[0].reduce((n, votes) => n + votes, 0), 0);
  const reportedEday = contest.units.reduce((sum, unit) => sum + unit.repT[1].reduce((n, votes) => n + votes, 0), 0);
  const expectedEday = contest.units.reduce((sum, unit) => sum + unit.expected * unit.expShare[1], 0);
  if (earlyVotes / Math.max(1, contest.total) >= DESK_MARK_THRESHOLDS.edayMinEarlyVotes
    && expectedEday / Math.max(1, expectedTotal) >= DESK_MARK_THRESHOLDS.edayMinExpectedShare
    && reportedEday / Math.max(1, expectedEday) < DESK_MARK_THRESHOLDS.edayMaxReportedShare) marks.push('eday');

  const reportedUnits = contest.units.filter(unit => unit.done > 0).length;
  if (contest.units.length > 0 && reportedUnits / contest.units.length < DESK_MARK_THRESHOLDS.countiesMaxReportedShare) marks.push('counties');

  if (contest.pctIn >= DESK_MARK_THRESHOLDS.doubtMinCounted && leader >= 0
    && projectedLeader !== null && projectedLeader !== leader && confidence >= DESK_MARK_THRESHOLDS.doubtMinConfidence) marks.push('doubt');

  return marks;
}

/** Recompute the marks of every closed race, retaining first-set sim times. */
export function updateDeskMarks(prev: DeskMarks, game: Game, isCalled: (contestId: string) => boolean = id => Boolean(game.deskCallFor(id))): DeskMarks {
  const next: DeskMarks = {};
  for (const contest of game.contests) {
    if (game.t < contest.closeT) continue;
    // A call still waiting to air keeps its earlier marks: losing them would drop the race from the on-air watch
    // board and tell viewers the desk has decided.
    const current = isCalled(contest.id) ? []
      : game.deskCallFor(contest.id) ? Object.keys(prev[contest.id] ?? {}) as MarkKind[]
      : deskMarksFor(game, contest);
    if (!current.length) continue;
    const prior = prev[contest.id] ?? {};
    const marks: Partial<Record<MarkKind, number>> = {};
    for (const kind of current) marks[kind] = prior[kind] ?? game.t;
    next[contest.id] = marks;
  }
  const same = Object.keys(prev).length === Object.keys(next).length
    && Object.keys(next).every(id => {
      const a = prev[id] ?? {}, b = next[id] ?? {};
      const keys = Object.keys(b) as MarkKind[];
      return Object.keys(a).length === keys.length && keys.every(kind => a[kind] === b[kind]);
    });
  return same ? prev : next;
}

/** One line naming the candidates behind a primary surprise. */
function primarySurpriseReason(contest: Contest): string {
  const surprise = primarySurprise(contest);
  if (!surprise) return 'The primary result is running against the pre-night expectation.';
  const favourite = contest.cands[surprise.favourite]!;
  const leader = contest.cands[surprise.leader]!;
  const expectedPct = Math.round((contest.preExpect[surprise.favourite] ?? 0) * 100);
  if (surprise.kind === 'leader') return `${leader.name} leads, but ${favourite.name} was the pre-night favourite at ${expectedPct}%.`;
  const countedPct = Math.round(((contest.votes[surprise.favourite] ?? 0) / contest.total) * 100);
  return `${favourite.name} has ${countedPct}% of the counted vote, well under the ${expectedPct}% expected before the night.`;
}

/** One short explanation for a visible desk mark. */
export function deskMarkReason(_game: Game, contest: Contest, mark: MarkKind): string {
  const leader = currentLeader(contest);
  const name = leader >= 0 ? contest.cands[leader].last : 'either candidate';
  const confidence = Math.round(confidenceFor(contest) * 100);
  switch (mark) {
    case 'close': return `The counted vote has ${name} ahead by less than 3 points.`;
    case 'long': return `The race is tight and about ${Math.round((1 - contest.pctIn) * 100)}% remains uncounted.`;
    case 'almost': return `The desk is at ${confidence}% confidence, below its call threshold.`;
    case 'waiting': return 'A large unit is still outstanding while the desk waits for more returns.';
    case 'flip': return 'The model projects a different winner from the current vote leader.';
    case 'eday': return 'Early votes are in, but most expected Election Day ballots have not arrived.';
    case 'counties': return "Fewer than half of the race's reporting units have started reporting.";
    case 'doubt': return 'The model and reported vote disagree late in the count.';
    case 'surprise': return primarySurpriseReason(contest);
  }
}
