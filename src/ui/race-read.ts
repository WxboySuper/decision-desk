import type { Contest, Unit } from '../sim/types';
import { fmtCloseHour, fmtPct, leaderIdx, leadMargin } from './format';
import { DESK_MARK_THRESHOLDS, primarySurprise } from './desk-marks';
import type { MarkKind } from './race-notes';

/**
 * Plain facts about each race for the producer's race list (display only).
 *
 * Everything here reads what the desk can see: reported votes, reporting units, the desk's own pre-night
 * expectations (prior shares, pre-election expected shares, ratings, the incumbent party) and the desk's model
 * confidence. It never reads the hidden truth (finalVotes, winner, modifiers).
 */
export const RACE_READ = {
  /** Sim minutes of drops that make up "recent" for lead change and pace. */
  windowMinutes: 30,
  /** Share of expected turnout counted before margin, expectation and model labels are judged. */
  judgeCounted: 0.1,
  /** Share counted before pace is judged at all. */
  earlyCounted: 0.05,
  /** Points of share above the pre-night expectation for the counted areas before a race reads as running ahead. */
  expectGap: 0.02,
  /** Margin under this is "Close"; under runningAwayMargin is "Competitive"; at or above is "Running away". */
  closeMargin: DESK_MARK_THRESHOLDS.closeMargin,
  runningAwayMargin: 0.1,
  /** Model call confidence from this level up is "Call confidence". */
  nearCallConfidence: 0.85,
  /** Pace is "fast" or "slow" against the night's typical share per window, at this ratio. */
  fastRatio: 1.5,
  slowRatio: 0.5,
  /** Candidates below this expected share of the counted areas are left out of the expectation read. */
  minExpectedShare: 0.05,
  /** Races that must be in progress before a typical pace exists. */
  minRacesForTypical: 3,
  /** The engine keeps only the newest drops per race (see the drop recording in engine.ts). */
  keptDrops: 150,
} as const;

export type ReadKey =
  | 'rival' | 'leadChange' | 'flip' | 'upset' | 'primarySurprise' | 'nearCall'
  | 'close' | 'competitive' | 'runningAway' | 'ahead' | 'onExpected'
  | 'stalled' | 'fast' | 'slow'
  | 'waitEday' | 'waitCounties' | 'waitBatch'
  | 'early' | 'pollsOpen';

/** Colour family, mapped to explicit text and background colours in the stylesheet. */
export type ReadTone = 'alert' | 'call' | 'close' | 'ahead' | 'pace' | 'wait' | 'neutral';

export interface ReadChip {
  key: ReadKey;
  label: string;
  /** One plain sentence, shown on hover. */
  reason: string;
  tone: ReadTone;
  /** Lower ranks show first when a race has more chips than fit. */
  rank: number;
}

export interface RaceRead {
  /** At most three chips, most specific first. */
  chips: ReadChip[];
  /** A lead changed in the window, the leader is from another party than the previous holder, an upset, or a near call. */
  changed: boolean;
  /** Largest gap from the pre-night expectation for the counted areas, in points, or null when not judged. */
  gapPts: number | null;
}

export interface RaceReadInput {
  contest: Contest;
  /** Sim minutes (the game clock). */
  now: number;
  /** A call is out (ours or the desk's): the race list keeps the call badge and no reads are shown. */
  settled: boolean;
  /** Marks the desk shows on this race now (its waiting and Election Day flags). */
  marks?: readonly MarkKind[];
  /** The night's typical share counted per window, from typicalCountingRate, or null. */
  typicalRate: number | null;
  /** Desk call threshold (the game's own when it has one). */
  callThreshold?: number;
}

const MAX_CHIPS = 3;
const pts = (share: number) => (share * 100).toFixed(1);
const pct = (share: number, digits = 0) => fmtPct(share, digits);
const modelConfidence = (c: Contest): number | null => (c.model ? c.model.callConfidence ?? c.model.pLeader ?? c.model.p : null);
const partyOrName = (c: Contest, cand: number): string => {
  const candidate = c.cands[cand]!;
  return c.primary ? candidate.last : candidate.party;
};

/** Votes counted in the last window, and how many drops that was. */
export function recentCounting(c: Contest, now: number): { drops: number; share: number } {
  const start = now - RACE_READ.windowMinutes;
  let drops = 0;
  let votes = 0;
  for (const drop of c.drops ?? []) {
    if (drop.t <= start || drop.t > now) continue;
    drops++;
    for (const v of drop.votes) votes += v;
  }
  const expectedTurnout = c.units.reduce((sum, unit) => sum + unit.expected, 0);
  return { drops, share: expectedTurnout > 0 ? votes / expectedTurnout : 0 };
}

/** Races still counting: polls closed, call not made here, and at least one unit not finished. */
export function inProgress(c: Contest, now: number, settled: boolean): boolean {
  return !settled && now >= c.closeT && c.unitsDone < c.units.length;
}

/** The night's typical share counted per window: the median across races counting now, or null when too few. */
export function typicalCountingRate(contests: readonly Contest[], now: number, settled: (c: Contest) => boolean): number | null {
  const rates = contests
    .filter(c => inProgress(c, now, settled(c)) && c.total > 0 && c.pctIn >= RACE_READ.earlyCounted)
    .map(c => recentCounting(c, now).share)
    .sort((a, b) => a - b);
  if (rates.length < RACE_READ.minRacesForTypical) return null;
  const mid = rates.length >> 1;
  return rates.length % 2 ? rates[mid]! : (rates[mid - 1]! + rates[mid]!) / 2;
}

/** The lead changed in the last window: the leader at the window's start differs from the leader now. */
export function leadChangedInWindow(c: Contest, now: number): boolean {
  const start = now - RACE_READ.windowMinutes;
  const drops = c.drops ?? [];
  // Without the drops back to the window's start, the earlier count cannot be rebuilt.
  const complete = drops.length < RACE_READ.keptDrops || (drops[0]?.t ?? Infinity) <= start;
  if (!complete) return false;
  const recent = drops.filter(d => d.t > start && d.t <= now);
  const atStart = c.votes.map((v, i) => v - recent.reduce((sum, d) => sum + (d.votes[i] ?? 0), 0));
  if (atStart.reduce((a, b) => a + b, 0) <= 0) return false;
  const before = leaderIdx({ ...c, votes: atStart });
  const leader = leaderIdx(c);
  return before >= 0 && leader >= 0 && before !== leader;
}

/** The share each candidate was expected to take in one reporting unit before the night. */
function preNightShares(c: Contest, unit: Unit): number[] | null {
  const raw = c.cands.map((_, i) => Math.max(0, (unit.prior[i] ?? 0) + (c.preExpect[i] ?? 0) - (c.priorState?.[i] ?? 0)));
  const total = raw.reduce((a, b) => a + b, 0);
  return total > 0 ? raw.map(v => v / total) : null;
}

export interface CandidateGap { cand: number; actual: number; expected: number; gap: number }

/**
 * Counted vote against the pre-night expectation for the same counted units. The expectation for each unit is
 * its prior share moved by the statewide pre-night shift (the poll-driven difference between preExpect and
 * priorState), weighted by how many votes that unit has counted. Early partial counts are judged only past
 * judgeCounted, and only candidates expected at least minExpectedShare are compared.
 */
export function expectationGaps(c: Contest): CandidateGap[] | null {
  if (c.total <= 0 || c.pctIn < RACE_READ.judgeCounted) return null;
  const counted = c.units.reduce((sum, unit) => sum + unit.total, 0);
  if (counted <= 0) return null;
  const expected = c.cands.map(() => 0);
  let weight = 0;
  for (const unit of c.units) {
    if (unit.total <= 0) continue;
    const shares = preNightShares(c, unit);
    if (!shares) continue;
    weight += unit.total;
    shares.forEach((share, i) => { expected[i] = (expected[i] ?? 0) + unit.total * share; });
  }
  if (weight <= 0) return null;
  const actual = c.cands.map((_, i) => c.units.reduce((sum, unit) => sum + (unit.rep[i] ?? 0), 0) / counted);
  return c.cands.map((_, i) => ({ cand: i, actual: actual[i] ?? 0, expected: (expected[i] ?? 0) / weight }))
    .map(row => ({ ...row, gap: row.actual - row.expected }))
    .filter(row => row.expected >= RACE_READ.minExpectedShare);
}

/** Build the chips and sort flags for one race. Pure: reads only the contest, the clock and the inputs given. */
export function raceRead(input: RaceReadInput): RaceRead {
  const { contest: c, now, settled, typicalRate } = input;
  const none: RaceRead = { chips: [], changed: false, gapPts: null };
  if (settled) return none;
  if (now < c.closeT) {
    return { chips: [chip('pollsOpen', 'Polls open', `Polls close at ${fmtCloseHour(c.closeT)} ET.`, 'neutral', 13)], changed: false, gapPts: null };
  }

  const chips: ReadChip[] = [];
  const confidence = modelConfidence(c);
  const callThreshold = input.callThreshold ?? DESK_MARK_THRESHOLDS.callThreshold;
  const judged = c.total > 0 && c.pctIn >= RACE_READ.judgeCounted;
  const leader = leaderIdx(c);
  const margin = c.total > 0 ? leadMargin(c) : 0;
  const leaderName = leader >= 0 ? c.cands[leader]!.name : 'The leader';
  const leaderParty = leader >= 0 ? c.cands[leader]!.party : null;

  const rivals = c.rivalCalls.filter(Boolean).length;
  if (rivals > 0) chips.push(chip('rival', rivals === 1 ? '1 rival call' : `${rivals} rival calls`, 'A rival network has already called this race.', 'alert', 4));

  if (c.total === 0) chips.push(chip('early', 'Awaiting first votes', 'Polls have closed and no votes are in yet.', 'neutral', 12));
  else if (!judged) chips.push(chip('early', `Too early · ${pct(c.pctIn)} in`, `Under ${pct(RACE_READ.judgeCounted)} counted, so margin and expectation are not judged yet.`, 'neutral', 12));

  let changed = false;
  let gapPts: number | null = null;

  if (judged && leader >= 0) {
    if (leadChangedInWindow(c, now)) {
      changed = true;
      chips.push(chip('leadChange', `Lead changed in last ${RACE_READ.windowMinutes} min`, `${leaderName} took the lead in the last ${RACE_READ.windowMinutes} minutes.`, 'alert', 1));
    }
    if (c.primary) {
      const surprise = primarySurprise(c);
      if (surprise) {
        changed = true;
        const favourite = c.cands[surprise.favourite]!;
        const expectedPct = pct(c.preExpect[surprise.favourite] ?? 0);
        if (surprise.kind === 'leader') {
          chips.push(chip('primarySurprise', 'Leader not the pre-night favourite', `${leaderName} leads; ${favourite.name} was the pre-night favourite at ${expectedPct}.`, 'alert', 3));
        } else {
          const countedPct = pct((c.votes[surprise.favourite] ?? 0) / c.total);
          chips.push(chip('primarySurprise', 'Favourite well under expected', `${favourite.name} has ${countedPct} of the counted vote; ${expectedPct} was expected before the night.`, 'alert', 3));
        }
      }
    } else {
      if (c.incumbentParty && leaderParty && leaderParty !== c.incumbentParty) {
        changed = true;
        chips.push(chip('flip', `Flip from ${c.incumbentParty}`, `${c.incumbentParty} held this seat before; ${leaderName} (${leaderParty}) leads.`, 'alert', 2));
      }
      if ((c.rating === 'Safe' || c.rating === 'Likely') && c.ratingParty && leaderParty && leaderParty !== c.ratingParty && margin >= RACE_READ.closeMargin) {
        changed = true;
        chips.push(chip('upset', `Against ${c.rating} ${c.ratingParty} rating`, `Pre-election rating: ${c.rating} ${c.ratingParty}. ${leaderName} (${leaderParty}) leads by ${pts(margin)} points.`, 'alert', 3));
      }
    }
  }

  if (confidence !== null && judged && confidence >= RACE_READ.nearCallConfidence && !settled) {
    changed = true;
    chips.push(chip('nearCall', `Call confidence ${pct(confidence)}`, confidence < callThreshold
      ? `The desk calls at ${pct(callThreshold, 1)}; the model is at ${pct(confidence)}.`
      : 'The model is at the desk call threshold and no call is out yet.', 'call', 4));
  }

  if (judged && leader >= 0) {
    const marginText = pts(margin);
    if (margin < RACE_READ.closeMargin) chips.push(chip('close', `Close · ${marginText} pts`, `${leaderName} leads by ${marginText} points in the counted vote.`, 'close', 5));
    else if (margin < RACE_READ.runningAwayMargin) chips.push(chip('competitive', `Competitive · ${marginText} pts`, `${leaderName} leads by ${marginText} points in the counted vote.`, 'neutral', 10));
    else chips.push(chip('runningAway', `Running away · ${marginText} pts`, `${leaderName} leads by ${marginText} points with ${pct(c.pctIn)} counted.`, 'neutral', 10));
  }

  const gaps = expectationGaps(c);
  if (gaps) {
    gapPts = Math.max(...gaps.map(g => Math.abs(g.gap))) * 100;
    const ahead = gaps.filter(g => g.gap >= RACE_READ.expectGap).sort((a, b) => b.gap - a.gap)[0];
    if (ahead) {
      const who = partyOrName(c, ahead.cand);
      chips.push(chip('ahead', `${who} running ahead of expected by ${Math.round(ahead.gap * 100)} pts`,
        `In the counted areas, ${who} has ${pct(ahead.actual, 1)} against ${pct(ahead.expected, 1)} expected for the same areas before the night.`, 'ahead', 6));
    } else {
      chips.push(chip('onExpected', 'On expected', `The counted areas are within ${RACE_READ.expectGap * 100} points of the pre-night expectation for those areas.`, 'neutral', 11));
    }
  }

  // Desk marks that name the missing vote. They show only when a missing batch is what stands between the race and a call.
  if (judged && input.marks) {
    const informative = margin < RACE_READ.closeMargin || (confidence ?? 0) >= RACE_READ.nearCallConfidence;
    if (informative) {
      if (input.marks.includes('eday')) chips.push(chip('waitEday', 'Waiting on Election Day vote', 'Most expected Election Day ballots have not been counted.', 'wait', 8));
      if (input.marks.includes('counties')) chips.push(chip('waitCounties', 'Waiting on more counties', 'Fewer than half of the reporting units have started reporting.', 'wait', 8));
      if (input.marks.includes('waiting')) chips.push(chip('waitBatch', 'Waiting on a large batch', 'A unit worth at least 15% of the expected vote is still out.', 'wait', 8));
    }
  }

  if (c.total > 0 && c.pctIn >= RACE_READ.earlyCounted && inProgress(c, now, settled)) {
    const counting = recentCounting(c, now);
    const windowMin = RACE_READ.windowMinutes;
    if (counting.drops === 0) {
      chips.push(chip('stalled', `Stalled · no new votes in ${windowMin} min`, `No batch has come in for ${windowMin} minutes with ${pct(c.pctIn)} counted.`, 'pace', 7));
    } else if (typicalRate !== null && typicalRate > 0) {
      const ratio = counting.share / typicalRate;
      if (ratio >= RACE_READ.fastRatio) chips.push(chip('fast', 'Counting fast', `${pct(counting.share, 1)} of expected turnout came in during the last ${windowMin} min; the night's typical is ${pct(typicalRate, 1)}.`, 'pace', 9));
      else if (ratio <= RACE_READ.slowRatio) chips.push(chip('slow', 'Counting slow', `${pct(counting.share, 1)} of expected turnout came in during the last ${windowMin} min; the night's typical is ${pct(typicalRate, 1)}.`, 'pace', 9));
    }
  }

  chips.sort((a, b) => a.rank - b.rank);
  return { chips: chips.slice(0, MAX_CHIPS), changed, gapPts };
}

function chip(key: ReadKey, label: string, reason: string, tone: ReadTone, rank: number): ReadChip {
  return { key, label, reason, tone, rank };
}

/** Read every race for one list, with the night's typical pace computed once. */
export function raceReads(contests: readonly Contest[], now: number, options: {
  settled: (c: Contest) => boolean;
  marks?: (c: Contest) => readonly MarkKind[];
  callThreshold?: number;
}): Map<string, RaceRead> {
  const typicalRate = typicalCountingRate(contests, now, options.settled);
  return new Map(contests.map(c => [c.id, raceRead({
    contest: c, now, settled: options.settled(c), marks: options.marks?.(c), typicalRate, callThreshold: options.callThreshold,
  })] as const));
}
