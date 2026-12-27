import { clamp, hashSeed, makeRng, phi } from './rng';
import { generateScenario } from './generate';
import { applyPresidentialNames, normalizePresidentialNames } from './candidate-names';
import { cachedCyclePartyStandings, cachedPrimaryStandings, isPresidentialPrimary, normalizePrimaryOptions, primaryModelFor } from './primary';
import { downBallotScoreWeight } from './cycle-downballot';
import { canModelProjectTooClose } from './desk-status';
import { modelV4 } from './model-v4';
import { deskPersonality, deskTier, HouseDesk } from './house-desk';
import { ObserverEventLog, pollsClosingWeight } from './observer-events';
import type { DeskObservation, ObserverEvent } from './observer-types';
import { TOO_CLOSE_CALL, type Alert, type Call, type Contest, type GameSnapshot, type ModelOut, type Party, type Scenario, type Tally, type ScoreSummary, type TooCloseCall, type TurnReport } from './types';

/**
 * AI networks never call a race on polls/exit polls alone: they wait until real votes are in (at least this share
 * of the expected vote), so a new player always gets to see some count before the networks start calling.
 */
export const RIVAL_MIN_PCT_IN = 0.1;
/** ...and that vote must already have been on the board this many sim-minutes, so you always get time to react first. */
export const RIVAL_MIN_VOTE_AGE = 20;
function firstVoteT(c: Contest): number {
  let m = Infinity;
  for (const u of c.units) if (u.done > 0 && u.batches[0].t < m) m = u.batches[0].t;
  return m;
}
const rivalsMayCall = (c: Contest, now: number) => c.total > 0 && c.pctIn >= RIVAL_MIN_PCT_IN && now - firstVoteT(c) >= RIVAL_MIN_VOTE_AGE;

// sim-minutes per real second. The low end is deliberately slow so individual county drops are easy to follow.
/** Observer nights start this many sim minutes before the first poll closing (6:00 PM). */
export const OBSERVER_PREROLL_MINUTES = 5;
/** The polls-closing countdown starts this many sim minutes (five seconds) before the polls actually close. */
export const POLLS_COUNTDOWN_MINUTES = 5 / 60;
export const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 15, 60, 300] as const;
/** Speeds below 0.1x, for watching a night as slowly as it happened. Reached with negative indexes (-1, -2, -3) so
 *  every existing speed index, save and room keeps its meaning. Observer nights only. 1/60 is real time. */
export const SLOW_SPEEDS = [0.05, 0.025, 1 / 60] as const;
/** Election-minutes per real second for a speed index. */
export const speedValue = (idx: number): number => idx >= 0 ? SPEEDS[Math.min(idx, SPEEDS.length - 1)] : SLOW_SPEEDS[Math.min(-idx, SLOW_SPEEDS.length) - 1];

export interface Standing {
  name: string; you: boolean; human: boolean; points: number; correct: number;
  miscalls: number; scoops: number; calls: number; pending: number;
}

type Event = { t: number; ci: number; ui: number; bi: number };
export interface GamePreparedData {
  events: Event[];
  closeTList: number[];
  closeGroups: Map<number, number[]>;
  closeOrder: Map<number, number>;
  countdownTList: number[];
  pendingRivals: number;
}
/** Final tallies, close lists and models a Game constructor would otherwise build in one synchronous loop. */
export function* prepareGameDataSteps(scenario: Scenario): Generator<void, GamePreparedData, void> {
  const contests = scenario.contests;
  const events: Event[] = [];
  for (let ci = 0; ci < contests.length; ci++) {
    const c = contests[ci];
    c.units.forEach((u, ui) => u.batches.forEach((b, bi) => events.push({ t: b.t, ci, ui, bi })));
    c.model = modelFor(c, scenario.generationVersion);
    yield;
  }
  events.sort((x, y) => x.t - y.t || x.ci - y.ci || x.ui - y.ui || x.bi - y.bi);
  yield;
  const closeGroups = new Map<number, number[]>(), closeOrder = new Map<number, number>();
  contests.forEach((c, ci) => {
    const group = closeGroups.get(c.closeT);
    if (group) group.push(ci);
    else { closeGroups.set(c.closeT, [ci]); closeOrder.set(c.closeT, ci); }
  });
  const closeTList = [...closeGroups.keys()].sort((a, b) => a - b);
  const countdownTList = closeTList.map(t => t - POLLS_COUNTDOWN_MINUTES);
  let pendingRivals = 0;
  for (const c of contests) for (const p of c.rivalPending) if (p) pendingRivals++;
  yield;
  return { events, closeTList, closeGroups, closeOrder, countdownTList, pendingRivals };
}
function completeSteps<T>(steps: Iterator<void, T, void>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
const partyIndex = (p: Party | undefined): number => p === 'D' ? 0 : p === 'R' ? 1 : 2;
const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);
const margin = (v: readonly number[], a: number, b: number) => (v[a] ?? 0) - (v[b] ?? 0);

export function fmtClock(t: number, year: number): string {
  const d = new Date(Date.UTC(year, 10, 1));
  const firstMonday = 1 + ((8 - d.getUTCDay()) % 7);
  const electionDay = firstMonday + 1;
  const minutes = 18 * 60 + Math.max(0, Math.floor(t));
  const date = new Date(Date.UTC(year, 10, electionDay, Math.floor(minutes / 60), minutes % 60));
  const days = Math.floor((date.getTime() - Date.UTC(year, 10, electionDay)) / 86400000);
  const hh = date.getUTCHours();
  const mm = date.getUTCMinutes();
  return `${days ? `+${days} ` : ''}${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}

export function outstanding(contest: Contest): { name: string; remaining: number; pct: number }[] {
  return contest.units.filter(u => u.done < u.batches.length)
    .map(u => ({ name: u.name, remaining: Math.max(0, u.expected - u.total), pct: u.expected ? u.total / u.expected : 0 }))
    .sort((a, b) => b.remaining - a.remaining);
}

export function modelFor(contest: Contest, generationVersion = 1): ModelOut {
  if (contest.primary) return primaryModelFor(contest, generationVersion);
  if (generationVersion >= 4) return modelV4(contest);
  const rank = contest.votes.some(v => v > 0) ? contest.votes : contest.preExpect;
  const order = contest.cands.map((_, i) => i).sort((a, b) => (rank[b] ?? 0) - (rank[a] ?? 0));
  const a = order[0] ?? 0;
  const b = order[1] ?? a;
  const priorState = margin(contest.priorState, a, b);
  const preMargin = margin(contest.preExpect, a, b);
  let prior = preMargin - priorState;
  let priorVar = Math.max(0.0004, contest.preSd ** 2);
  let priorDisagreement = 0;
  if (contest.exit && contest.exit.shares.length > Math.max(a, b)) {
    const ex = margin(contest.exit.shares, a, b) - priorState;
    const ev = 0.035 ** 2;
    const p0 = 1 / priorVar;
    const pe = 1 / ev;
    if (generationVersion >= 3) priorDisagreement = p0 * pe / ((p0 + pe) ** 2) * ((prior - ex) ** 2);
    prior = (prior * p0 + ex * pe) / (p0 + pe);
    priorVar = 1 / (p0 + pe);
  }
  let dataNum = 0;
  let dataDen = 0;
  let sumUnitSq = 0;
  for (const u of contest.units) {
    let unitVotes = 0;
    for (let k = 0; k < 3; k++) {
      const n = sum(u.repT[k] ?? []);
      unitVotes += n;
      const dTilt = contest.cands[a]?.party === 'D' ? 0.5 : contest.cands[a]?.party === 'R' ? -0.5 : 0;
      const bTilt = contest.cands[b]?.party === 'D' ? 0.5 : contest.cands[b]?.party === 'R' ? -0.5 : 0;
      const expectedAB = margin(u.prior, a, b) + (contest.shiftHat[k] ?? 0) * (dTilt - bTilt);
      dataNum += margin(u.repT[k] ?? [], a, b) - n * expectedAB;
      dataDen += n;
    }
    sumUnitSq += unitVotes * unitVotes;
  }
  const dataVar = dataDen > 0 ? ((0.045 ** 2) * sumUnitSq / (dataDen ** 2) + 0.022 ** 2) * (contest.preSd >= 0.2 ? 3 : 1) : Infinity;
  let swing = prior;
  let swingVar = priorVar + priorDisagreement;
  if (Number.isFinite(dataVar)) {
    const p0 = 1 / priorVar;
    const pd = 1 / dataVar;
    swing = (prior * p0 + (dataNum / dataDen) * pd) / (p0 + pd);
    swingVar = 1 / (p0 + pd);
    // Pooling disagreeing estimates must retain their between-source variance.
    // Version 3 can strongly break historical geography and polling assumptions;
    // precise-looking priors must not erase contradictory reported votes.
    if (generationVersion >= 3) {
      const priorWeight = p0 / (p0 + pd), dataWeight = pd / (p0 + pd);
      swingVar += priorWeight ** 2 * priorDisagreement + priorWeight * dataWeight * ((prior - dataNum / dataDen) ** 2);
    }
  }
  let remaining = 0;
  let projected = margin(contest.votes, a, b);
  let remVariance = 0;
  for (const u of contest.units) {
    if (u.done >= u.batches.length) continue;
    const rem = Math.max(u.expected - u.total, 0.02 * u.expected);
    remaining += rem;
    const exp = u.expShare.map(x => Math.max(0.001, x));
    const norm = sum(exp);
    let unitRemMargin = 0;
    for (let k = 0; k < 3; k++) {
      const r = rem * exp[k] / norm;
      const dTilt = contest.cands[a]?.party === 'D' ? 0.5 : contest.cands[a]?.party === 'R' ? -0.5 : 0;
      const bTilt = contest.cands[b]?.party === 'D' ? 0.5 : contest.cands[b]?.party === 'R' ? -0.5 : 0;
      const share = margin(u.prior, a, b) + swing + (contest.shiftHat[k] ?? 0) * (dTilt - bTilt);
      unitRemMargin += r * share;
    }
    projected += unitRemMargin;
    remVariance += (rem * 0.04) ** 2;
  }
  const total = Math.max(1, contest.total + remaining);
  const projectedShare = projected / total;
  const sd2 = (remaining * Math.sqrt(swingVar + 0.015 ** 2)) ** 2 + remVariance + (0.025 * remaining) ** 2 + (0.06 * remaining * (Math.abs(projectedShare) + 0.05)) ** 2;
  const sd = Math.max(1, Math.sqrt(sd2) * (contest.kind === 'SEN' || contest.kind === 'GOV' ? 3.5 : 2.0));
  const winner = projected >= 0 ? a : b;
  const rawP = phi(Math.abs(projected) / sd);
  // Wide realignments and third-party nights cannot inherit near-certainty from
  // pre-election priors alone. Build confidence from the same minimum reported
  // vote share required before rival networks may call. Preserve legacy forecasts.
  const evidence = generationVersion >= 3 && remaining > 0 ? Math.min(1, contest.total / total / RIVAL_MIN_PCT_IN) : 1;
  const p = 0.5 + (rawP - 0.5) * evidence;
  const current = margin(contest.votes, a, b);
  return { a, b, projMargin: projected, projTotal: total, sd, winner, p, remaining, needs: remaining < 1 ? null : 0.5 + Math.abs(current) / (2 * remaining) };
}

export class Game {
  scenario: Scenario;
  contests: Contest[];
  byId: Map<string, Contest>;
  t = 0;
  turn = 1;
  turnMinutes: number;
  lastTurn: TurnReport | null = null;
  playing = false;
  speedIdx = 1; // 0.25x by default
  version = 0;
  calls = new Map<string, Call>();
  /** Status declarations are deliberately separate from scored winner calls. */
  tooCloseCalls = new Map<string, TooCloseCall>();
  rivalTooCloseCalls: Map<string, TooCloseCall>[];
  alerts: Alert[] = [];
  starred = new Set<string>();
  autoPause = { ready: false, rival: false, close: false };
  private events: Event[] = [];
  private eventPtr = 0;
  private closeTList: number[] = [];
  private closeGroups = new Map<number, number[]>();
  private closeOrder = new Map<number, number>();
  private countdownTList: number[] = [];
  private closePtr = 0;
  private cdPtr = 0;
  private pendingRivals = 0;
  private chamberTouched = new Set<Contest>();
  private listeners = new Set<() => void>();
  private retractedCalls: Call[] = [];
  private lastNotify = 0;
  /** Extra runTo coalescing for a browser whose time is driven by a linked room clock (0 = solo behavior). */
  private notifyPaceMs = 0;
  private alertSeq = 0;
  private rng: ReturnType<typeof makeRng>;
  private prevLeaders = new Map<string, number>();
  private closedTimes = new Set<number>();
  private countdownSent = new Set<number>();
  private pendingRemoteForReport: TurnReport['rivalCalls'] = [];
  private pendingRemoteTooClose: NonNullable<TurnReport['rivalTooClose']> = [];
  private rivalVerdicts = new Set<string>();
  private rngDraws = 0;
  private primaryNomineeAnnounced: number | null = null;
  private cycleNomineesAnnounced: Partial<Record<'D' | 'R', number>> = {};
  private desk?: HouseDesk;
  private deskRng: ReturnType<typeof makeRng> | null = null;
  private deskRngDraws = 0;
  private observerLog?: ObserverEventLog;
  private observerCursor = 0;
  private deskCalls = new Map<string, { cand: number; t: number; decisionT: number; confidence: number; pctIn: number; tier: ReturnType<typeof deskTier> }>();
  private deskPending = new Map<string, { cand: number; at: number; decisionT: number; confidence: number; pctIn: number; tier: ReturnType<typeof deskTier> }>();

  constructor(scenario: Scenario, prepared?: GamePreparedData) {
    if (scenario.observer) scenario.playMode = 'live';
    this.scenario = scenario;
    this.turnMinutes = scenario.turnMinutes || 2;
    this.contests = scenario.contests;
    this.byId = new Map(this.contests.map(c => [c.id, c]));
    this.rivalTooCloseCalls = scenario.rivals.map(() => new Map());
    this.rng = makeRng(hashSeed(scenario.seed));
    if (scenario.observer) {
      this.deskRng = makeRng(hashSeed(`${scenario.seed}:observer-desk`));
      this.desk = new HouseDesk(deskPersonality(hashSeed(scenario.seed), { reckless: scenario.observer.reckless }), () => {
        this.deskRngDraws++;
        return this.deskRng!.next();
      });
      this.observerLog = new ObserverEventLog();
      // A broadcast opens a few minutes before the first polls close, so the opening closing airs on camera.
      this.t = -OBSERVER_PREROLL_MINUTES;
    }
    const data = prepared ?? completeSteps(prepareGameDataSteps(scenario));
    this.events = data.events;
    this.closeGroups = data.closeGroups;
    this.closeOrder = data.closeOrder;
    this.closeTList = data.closeTList;
    this.countdownTList = data.countdownTList;
    this.pendingRivals = data.pendingRivals;
    if (scenario.playMode === 'turn' && this.contests.length) this.t = Math.min(...this.contests.map(c => c.closeT));
    this.notify(true);
  }

  snapshot(): GameSnapshot {
    const histDownsample = (hist: Contest['hist']) => {
      if (hist.length <= 60) return hist.map(h => [h.t, h.m, h.pct]);
      const chosen = new Set<number>([0, hist.length - 1]);
      for (let i = 0; i < 58; i++) chosen.add(Math.round(i * (hist.length - 1) / 59));
      return [...chosen].sort((a, b) => a - b).slice(0, 60).map(i => [hist[i].t, hist[i].m, hist[i].pct]);
    };
    return {
      v: 1, generationVersion: this.scenario.generationVersion ?? 1, seed: this.scenario.seed, contestCount: this.contests.length,
      houseGeographyVersion: this.scenario.houseGeographyVersion ?? 1,
      ...(this.scenario.presidentialCandidates ? { presidentialCandidates: this.scenario.presidentialCandidates } : {}),
      ...(this.scenario.primary ? { primary: this.scenario.primary.config, primaryNomineeAnnounced: this.primaryNomineeAnnounced } : {}),
      ...(this.scenario.cycleSeason ? { cycleNomineesAnnounced: this.cycleNomineesAnnounced } : {}),
      t: this.t, ptr: this.eventPtr, speed: this.speedIdx, version: this.version,
      calls: [...this.calls.values()], retracted: this.retractedCalls, alerts: this.alerts, alertSeq: this.alertSeq,
      tooCloseCalls: [...this.tooCloseCalls.values()].map(call => ({ ...call, votes: [...call.votes] })),
      rivalTooCloseCalls: this.rivalTooCloseCalls.map(calls => [...calls.values()].map(call => ({ ...call, votes: [...call.votes] }))),
      starred: [...this.starred], autoPause: [this.autoPause.ready, this.autoPause.rival, this.autoPause.close],
      turn: this.turn, lastTurn: this.lastTurn, pendingRemote: this.pendingRemoteForReport,
      pendingRemoteTooClose: this.pendingRemoteTooClose.map(call => ({ ...call })),
      prevLeaders: [...this.prevLeaders], closedTimes: [...this.closedTimes], rivalVerdicts: [...this.rivalVerdicts], rngDraws: this.rngDraws,
      contests: this.contests.map(c => [c.votes, c.total, c.unitsStarted, c.unitsDone, c.pctIn, c.model, histDownsample(c.hist), c.dirty, c.started,
        c.rivalCalls.map(x => x && (x.confidence === undefined ? [x.t, x.cand] : [x.t, x.cand, x.confidence, x.confidenceModel, x.confidencePrior])), c.rivalPending.map(x => x && (x.confidence === undefined ? [x.t, x.cand] : [x.t, x.cand, x.confidence, x.confidenceModel, x.confidencePrior])), c.readyAlerted, c.firstAlerted,
        c.units.map((u, ui) => u.done || u.total ? [ui, u.rep, u.repT, u.done, u.total] : null).filter(Boolean),
        (c.drops ?? []).slice(-8).map(d => [d.t, d.unit, d.type, d.votes])]),
      ...(this.scenario.observer ? { observer: { station: this.scenario.observer.station, stationMode: this.scenario.observer.stationMode ?? 'ai', personality: this.desk?.personality, events: this.observerLog?.toJSON(), cursor: this.observerCursor, calls: [...this.deskCalls], pending: [...this.deskPending], rngDraws: this.deskRngDraws } } : {}),
    } as GameSnapshot;
  }

  static restore(scenario: Scenario, snap: GameSnapshot): Game {
    const s = snap as Record<string, any>;
    if (s.v !== 1 || s.seed !== scenario.seed) throw new Error('Save does not match this scenario');
    const primary = normalizePrimaryOptions(s.primary);
    if ((s.primary && !primary) || JSON.stringify(primary) !== JSON.stringify(scenario.primary?.config)) throw new Error('Save does not match this primary season');
    const generationVersion = s.generationVersion ?? 1;
    const houseGeographyVersion = s.houseGeographyVersion === undefined ? 1 : s.houseGeographyVersion;
    const presidentialCandidates = normalizePresidentialNames(s.presidentialCandidates ?? scenario.presidentialCandidates);
    if (generationVersion !== 1 && generationVersion !== 2 && generationVersion !== 3 && generationVersion !== 4 && generationVersion !== 5 && generationVersion !== 6 && generationVersion !== 7) throw new Error('Save uses an unsupported scenario version');
    if (houseGeographyVersion !== 1 && houseGeographyVersion !== 2 && houseGeographyVersion !== 3) throw new Error('Save uses an unsupported House geography version');
    // Original exports identify contests by array position. Regenerate their exact layout and random stream,
    // even when the current generator happens to produce the same number of differently ordered races.
    if (generationVersion !== (scenario.generationVersion ?? 1) || houseGeographyVersion !== (scenario.houseGeographyVersion ?? 1)) {
      scenario = generateScenario({
        generationVersion, houseGeographyVersion, seed: scenario.seed, modes: scenario.modes, network: scenario.network,
        presidentialCandidates, ...(primary ? { primary } : {}),
        assist: scenario.assist, playMode: scenario.playMode, turnMinutes: scenario.turnMinutes,
        humanRivals: scenario.rivals.filter(r => r.human).map(r => r.name),
        aiRivalCount: scenario.rivals.filter(r => !r.human).length,
        ...(scenario.observer ? { observer: { station: scenario.observer.station, reckless: scenario.observer.reckless, stationMode: scenario.observer.stationMode ?? 'ai' } } : {}),
      });
    }
    if (s.contestCount !== scenario.contests.length) throw new Error('Save does not match this scenario');
    if (presidentialCandidates && !scenario.primary) {
      applyPresidentialNames(scenario.contests, presidentialCandidates);
      scenario.presidentialCandidates = presidentialCandidates;
    }
    const game = new Game(scenario);
    game.loadSnapshot(s);
    game.listeners.clear();
    return game;
  }

  /** Load a snapshot into this existing game without rebuilding the scenario or its prepared data. */
  applySnapshot(snap: GameSnapshot): this {
    const s = snap as Record<string, any>;
    if (s.v !== 1 || s.seed !== this.scenario.seed) throw new Error('Save does not match this scenario');
    if (s.contestCount !== this.contests.length) throw new Error('Save does not match this scenario');
    this.loadSnapshot(s);
    return this;
  }

  private loadSnapshot(s: Record<string, any>) {
    const scenario = this.scenario;
    this.t = s.t; this.eventPtr = s.ptr; this.speedIdx = s.speed; this.version = s.version;
    this.calls = new Map((s.calls as Call[]).map(c => [c.contestId, { ...c }]));
    const restoreStatuses = (records: TooCloseCall[] | undefined) => new Map((records ?? [])
      .filter(call => this.byId.has(call.contestId) && Array.isArray(call.votes))
      .map(call => [call.contestId, { ...call, votes: [...call.votes] }]));
    this.tooCloseCalls = restoreStatuses(s.tooCloseCalls);
    this.rivalTooCloseCalls = scenario.rivals.map((_, index) => restoreStatuses(s.rivalTooCloseCalls?.[index]));
    this.retractedCalls = s.retracted.map((c: Call) => ({ ...c }));
    this.alerts = s.alerts.map((a: Alert) => ({ ...a })); this.alertSeq = s.alertSeq;
    this.starred = new Set(s.starred); this.autoPause = { ready: s.autoPause[0], rival: s.autoPause[1], close: s.autoPause[2] };
    this.turn = s.turn; this.lastTurn = s.lastTurn; this.pendingRemoteForReport = s.pendingRemote;
    this.pendingRemoteTooClose = (s.pendingRemoteTooClose ?? []).map((call: { contestId: string; rival: number }) => ({ ...call }));
    this.prevLeaders = new Map(s.prevLeaders); this.closedTimes = new Set(s.closedTimes);
    this.closePtr = 0; this.cdPtr = 0; this.pendingRivals = 0; this.chamberTouched.clear();
    this.countdownSent = new Set<number>();
    if (this.observerLog) {
      this.observerCursor = 0;
      this.deskCalls = new Map();
      this.deskPending = new Map();
      this.deskRngDraws = 0;
      this.deskRng = this.deskRng ? makeRng(hashSeed(`${scenario.seed}:observer-desk`)) : null;
      this.observerLog = new ObserverEventLog();
      for (const c of this.contests) if (c.closeT - POLLS_COUNTDOWN_MINUTES <= this.t) this.countdownSent.add(c.closeT);
    }
    this.rivalVerdicts = new Set(s.rivalVerdicts);
    this.rngDraws = s.rngDraws;
    this.primaryNomineeAnnounced = Number.isInteger(s.primaryNomineeAnnounced) ? s.primaryNomineeAnnounced : null;
    this.cycleNomineesAnnounced = s.cycleNomineesAnnounced && typeof s.cycleNomineesAnnounced === 'object' ? { ...s.cycleNomineesAnnounced } : {};
    if (scenario.observer && s.observer) {
      const obs = s.observer as { events?: unknown; cursor?: number; calls?: [string, any][]; pending?: [string, any][]; rngDraws?: number };
      if (obs.events) this.observerLog = ObserverEventLog.fromJSON(obs.events as any);
      this.observerCursor = obs.cursor ?? 0;
      this.deskCalls = new Map(obs.calls ?? []);
      this.deskPending = new Map(obs.pending ?? []);
      this.deskRngDraws = obs.rngDraws ?? 0;
      if (this.deskRng) for (let i = 0; i < this.deskRngDraws; i++) this.deskRng.next();
    }
    for (let ci = 0; ci < this.contests.length; ci++) {
      const c = this.contests[ci], x = s.contests[ci];
      // A reused game can carry unit tallies from an older snapshot; reset them before applying the rows.
      for (const u of c.units) {
        u.rep.fill(0);
        for (const row of u.repT) row.fill(0);
        u.done = 0; u.total = 0;
      }
      [c.votes, c.total, c.unitsStarted, c.unitsDone, c.pctIn, c.model, c.hist, c.dirty, c.started] = x.slice(0, 9);
      c.hist = x[6].map((h: number[]) => ({ t: h[0], m: h[1], pct: h[2] }));
      c.rivalCalls = x[9].map((v: number[] | null) => v && ({ t: v[0], cand: v[1], ...(typeof v[2] === 'number' ? { confidence: v[2] } : {}), ...(typeof v[3] === 'number' ? { confidenceModel: v[3] } : {}), ...(typeof v[4] === 'number' ? { confidencePrior: v[4] } : {}) }));
      c.rivalPending = x[10].map((v: number[] | null) => v && ({ t: v[0], cand: v[1], ...(typeof v[2] === 'number' ? { confidence: v[2] } : {}), ...(typeof v[3] === 'number' ? { confidenceModel: v[3] } : {}), ...(typeof v[4] === 'number' ? { confidencePrior: v[4] } : {}) }));
      c.readyAlerted = x[11]; c.firstAlerted = x[12];
      for (const row of x[13]) { const u = c.units[row[0]]; u.rep = row[1]; u.repT = row[2]; u.done = row[3]; u.total = row[4]; }
      c.drops = ((x[14] ?? []) as any[][]).map(d => ({ t: d[0], unit: d[1], type: d[2], votes: d[3] }));
      // Older saves recorded zero here even after results arrived; reported totals are authoritative.
      c.unitsStarted = c.units.filter(u => u.total > 0).length;
    }
    for (const c of this.contests) for (const p of c.rivalPending) if (p) this.pendingRivals++;
    this.rng = makeRng(hashSeed(scenario.seed));
    for (let i = 0; i < this.rngDraws; i++) this.rng.next();
    this.playing = false;
  }

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  getVersion = (): number => this.version;
  setNotifyPace(ms: number) { this.notifyPaceMs = Math.max(0, ms); }
  private notify(immediate = false) {
    const now = Date.now();
    const pace = this.playing ? 200 : this.notifyPaceMs;
    if (!immediate && pace > 0 && now - this.lastNotify < pace) return;
    this.lastNotify = now;
    this.version++;
    for (const fn of this.listeners) fn();
  }
  private alert(kind: Alert['kind'], text: string, major: boolean, contestId?: string) {
    const a: Alert = { id: ++this.alertSeq, t: this.t, kind, text, major, ...(contestId ? { contestId } : {}) };
    this.alerts.unshift(a);
    if (this.alerts.length > 250) this.alerts.length = 250;
    if (major && ((kind === 'ready' && this.autoPause.ready) || (kind === 'rival' && this.autoPause.rival) || (kind === 'close' && this.autoPause.close))) this.playing = false;
  }
  setPlaying(b: boolean) { this.playing = this.scenario.playMode !== 'turn' && b && !this.isFinished(); this.notify(true); }
  setSpeed(i: number) { this.speedIdx = clamp(Math.floor(i), this.observerLog ? -SLOW_SPEEDS.length : 0, SPEEDS.length - 1); this.notify(true); }
  tick(realDtSec: number) {
    if (this.scenario.playMode === 'turn') { this.playing = false; return; }
    if (!this.playing || realDtSec <= 0) return;
    const observerHorizon = this.observerHorizon();
    const target = Math.min(observerHorizon, this.t + realDtSec * speedValue(this.speedIdx));
    this.advance(target);
    if (this.isFinished()) this.playing = false;
    this.notify();
  }
  runTo(target: number): { t: number; blocked: boolean } {
    const requested = Math.max(this.t, target);
    const horizon = this.scenario.observer ? Math.min(requested, this.observerHorizon()) : requested;
    if (!this.isFinished()) this.advance(horizon);
    const finished = this.isFinished();
    this.notify();
    return { t: this.t, blocked: !finished && this.t < requested };
  }
  fastForward(target: number): void {
    while (this.t < target && !this.isFinished()) {
      const before = this.t;
      this.runTo(target);
      if (this.t === before) break;
    }
  }
  private isPrimaryPresidential(c: Contest): boolean {
    return this.scenario.cycleSeason ? isPresidentialPrimary(c) && !!c.primary?.cycle : !!c.primary;
  }
  private primaryNomineesSettled(): boolean {
    if (this.scenario.cycleSeason) return this.scenario.cycleSeason.parties.every(party => this.cycleNomineesAnnounced[party] !== undefined);
    return this.primaryNomineeAnnounced !== null;
  }
  private syncPointers() {
    while (this.closePtr < this.closeTList.length && this.closedTimes.has(this.closeTList[this.closePtr])) this.closePtr++;
    while (this.cdPtr < this.countdownTList.length && (this.closedTimes.has(this.countdownTList[this.cdPtr] + POLLS_COUNTDOWN_MINUTES) || this.countdownSent.has(this.countdownTList[this.cdPtr] + POLLS_COUNTDOWN_MINUTES))) this.cdPtr++;
  }
  private advance(target: number) {
    if (this.observerLog) target = Math.min(target, this.nextObserverBoundary(target) ?? target);
    this.syncPointers();
    const touched = new Set<Contest>();
    let primaryCompleted = false;
    while (this.eventPtr < this.events.length && this.events[this.eventPtr].t <= target) {
      const e = this.events[this.eventPtr++];
      const c = this.contests[e.ci];
      const u = c.units[e.ui];
      const batch = u.batches[e.bi];
      batch.votes.forEach((v, i) => { u.rep[i] = (u.rep[i] ?? 0) + v; u.repT[batch.type][i] = (u.repT[batch.type][i] ?? 0) + v; c.votes[i] = (c.votes[i] ?? 0) + v; });
      const total = sum(batch.votes);
      (c.drops ??= []).push({ t: batch.t, unit: e.ui, type: batch.type, votes: batch.votes.slice() });
      if (c.drops.length > 150) c.drops.splice(0, c.drops.length - 150);
      if (u.total === 0 && total > 0) c.unitsStarted++;
      u.total += total; c.total += total; u.done++;
      if (u.done === u.batches.length) c.unitsDone++;
      c.started = c.total > 0;
      c.dirty = true; touched.add(c);
      if (this.scenario.primary && this.isPrimaryPresidential(c) && c.unitsDone === c.units.length) { primaryCompleted = true; this.chamberTouched.add(c); }
    }
    this.t = target;
    if (this.observerLog) {
      while (this.cdPtr < this.countdownTList.length && this.countdownTList[this.cdPtr] <= target) {
        const ct = this.countdownTList[this.cdPtr++] + POLLS_COUNTDOWN_MINUTES;
        if (this.closedTimes.has(ct) || this.countdownSent.has(ct)) continue;
        this.countdownSent.add(ct);
        const units = this.closeGroups.get(ct)!.map(ci => this.contests[ci]);
        this.observerLog.push({ t: ct - POLLS_COUNTDOWN_MINUTES, kind: 'pollsCountdown', closeT: ct, units: units.map(x => x.id), weight: pollsClosingWeight(units.map(x => ({ ev: x.ev, seats: x.kind === 'PRES' || x.kind === 'PRES_CD' ? 0 : 1 }))) });
      }
    }
    const dueCloses: number[] = [];
    while (this.closePtr < this.closeTList.length && this.closeTList[this.closePtr] <= target) {
      const ct = this.closeTList[this.closePtr++];
      if (!this.closedTimes.has(ct)) dueCloses.push(ct);
    }
    if (dueCloses.length > 1) dueCloses.sort((a, b) => this.closeOrder.get(a)! - this.closeOrder.get(b)!);
    for (const ct of dueCloses) {
      this.closedTimes.add(ct);
      const idxs = this.closeGroups.get(ct)!;
      const n = idxs.length;
      this.alert('close', `Polls close in ${n} ${n === 1 ? 'contest' : 'contests'}`, true);
      for (const ci of idxs) touched.add(this.contests[ci]);
      if (this.observerLog) {
        const units = idxs.map(ci => this.contests[ci]);
        this.observerLog.push({ t: ct, kind: 'pollsClosing', units: units.map(x => x.id), weight: pollsClosingWeight(units.map(x => ({
          ev: x.primary ? x.primary.delegates : x.ev,
          seats: x.primary || x.kind === 'PRES' || x.kind === 'PRES_CD' ? 0 : 1,
        }))) });
      }
    }
    let rivalCalled = false;
    if (this.pendingRivals > 0 && this.scenario.playMode !== 'turn') {
      for (const c of this.contests) {
        for (let ri = 0; ri < c.rivalPending.length; ri++) {
          const p = c.rivalPending[ri];
          if (p && p.t <= target && !c.rivalCalls[ri]) {
            const captured = this.callConfidenceComponents(c);
            c.rivalCalls[ri] = { t: p.t, cand: p.cand, confidence: p.confidence ?? captured.confidence, confidenceModel: p.confidenceModel ?? captured.confidenceModel, confidencePrior: p.confidencePrior ?? captured.confidencePrior }; c.rivalPending[ri] = null; this.pendingRivals--; touched.add(c);
            rivalCalled = true;
            const rival = this.scenario.rivals[ri];
            if (this.observerLog && !rival?.human) this.observerLog.push({ t: p.t, kind: 'rivalCall', contestId: c.id, cand: p.cand, network: rival?.name ?? 'A network', tier: deskTier(c.kind) });
            this.alert('rival', `${rival?.name ?? 'A network'} calls ${c.label} for ${c.cands[p.cand]?.name ?? 'a candidate'}`, c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV', c.id);
          }
        }
      }
    }
    // The model and observers consume reporting after the batch window, not between its individual drops.
    // Reduce each race's counties once here; busy windows can contain hundreds of batches for one race.
    for (const c of touched) {
      c.pctIn = c.unitsDone === c.units.length ? 1 : Math.min(0.99, c.units.reduce((n, unit) => n + (unit.done === unit.batches.length ? unit.expected : Math.min(unit.total, 0.99 * unit.expected)), 0) / expectedOf(c));
      this.recompute(c);
      if (this.observerLog && this.scenario.observer?.stationMode !== 'human') this.observeDesk(c);
    }
    if (this.observerLog && this.scenario.observer?.stationMode !== 'human') this.fireDeskCalls(target);
    if (this.observerLog && this.scenario.observer?.stationMode !== 'human' && this.eventPtr >= this.events.length) this.completeDeskCalls();
    if (rivalCalled || (this.scenario.primary && primaryCompleted && !this.primaryNomineesSettled())) this.checkChambers();
  }
  private nextObserverBoundary(target: number): number | undefined {
    this.syncPointers();
    let best = Infinity;
    const consider = (t: number | undefined | null) => { if (typeof t === 'number' && t > this.t && t <= target && t < best) best = t; };
    consider(this.events[this.eventPtr]?.t);
    consider(this.closeTList[this.closePtr]);
    consider(this.countdownTList[this.cdPtr]);
    for (const p of this.deskPending.values()) consider(p.at);
    if (this.pendingRivals > 0) for (const c of this.contests) for (const p of c.rivalPending) consider(p?.t);
    return best === Infinity ? undefined : best;
  }
  private observerHorizon(): number {
    let horizon = this.scenario.primary ? this.scenario.endT : 30000;
    for (const pending of this.deskPending.values()) horizon = Math.max(horizon, pending.at);
    if (this.pendingRivals > 0) for (const c of this.contests) for (const p of c.rivalPending) if (p) horizon = Math.max(horizon, p.t);
    return horizon;
  }
  private observeDesk(c: Contest) {
    if (!this.desk || !this.observerLog || this.deskPending.has(c.id) || !c.model) return;
    const tier = deskTier(c.kind);
    const confidence = clamp(c.model.pLeader ?? c.model.p, 0, 1);
    const observation: DeskObservation = { t: this.t, contestId: c.id, leader: c.model.winner, confidence, pctIn: c.pctIn, tier };
    const current = this.deskCalls.get(c.id);
    if (current) {
      const followup = this.desk.observe(observation, { cand: current.cand, calledAt: current.t });
      if (followup.type === 'retract') {
        this.deskCalls.delete(c.id); this.calls.delete(c.id); this.checkChambers();
        this.observerLog.push({ t: this.t, kind: 'deskRetraction', contestId: c.id, cand: current.cand, tier: current.tier });
      }
      return;
    }
    const action = this.desk.observe(observation);
    if (action.type === 'call') this.deskPending.set(c.id, { cand: action.cand, at: action.at, decisionT: observation.t, confidence, pctIn: observation.pctIn, tier });
  }
  private fireDeskCalls(now: number) {
    if (!this.desk || !this.observerLog) return;
    for (const [contestId, pending] of this.deskPending) {
      if (pending.at > now) continue;
      this.deskPending.delete(contestId);
      const first = !this.hasEarlierObserverRivalCall(contestId, pending.at);
      this.deskCalls.set(contestId, { cand: pending.cand, t: pending.at, decisionT: pending.decisionT, confidence: pending.confidence, pctIn: pending.pctIn, tier: pending.tier });
      this.mirrorDeskCall(contestId, pending.cand, pending.at, pending.pctIn, pending.confidence);
      this.observerLog.push({ t: pending.at, kind: 'deskCall', contestId, cand: pending.cand, tier: pending.tier, first, confidence: pending.confidence });
    }
  }
  private completeDeskCalls() {
    if (!this.observerLog) return;
    for (const c of this.contests) {
      if (this.deskCalls.has(c.id) || this.deskPending.has(c.id) || !c.model) continue;
      const cand = c.model.winner;
      const tier = deskTier(c.kind);
      const confidence = clamp(c.model.pLeader ?? c.model.p, 0, 1);
      const first = !this.hasEarlierObserverRivalCall(c.id, this.t);
      this.deskCalls.set(c.id, { cand, t: this.t, decisionT: this.t, confidence, pctIn: c.pctIn, tier });
      this.mirrorDeskCall(c.id, cand, this.t, c.pctIn, confidence);
      this.observerLog.push({ t: this.t, kind: 'deskCall', contestId: c.id, cand, tier, first, confidence });
    }
  }
  /** Observer nights show the desk's projection everywhere a player's call would appear (maps, tallies, chambers). */
  private mirrorDeskCall(contestId: string, cand: number, t: number, pctIn: number, confidence: number) {
    this.calls.set(contestId, { contestId, cand, t, pctIn, verdict: 'pending', points: 0, confidence });
    this.checkChambers();
  }
  private hasEarlierObserverRivalCall(contestId: string, t: number): boolean {
    const contest = this.byId.get(contestId);
    return !!contest?.rivalCalls.some((call, index) => !!call && !this.scenario.rivals[index]?.human && call.t < t);
  }
  observerEvents(fromIndex = this.observerCursor): { events: ObserverEvent[]; next: number } {
    const result = this.observerLog?.from(fromIndex) ?? { events: [], next: 0 };
    this.observerCursor = result.next;
    return result;
  }
  deskCallFor(contestId: string) { const call = this.deskCalls.get(contestId); return call ? { ...call, callId: (call as any).callId ?? contestId } : null; }
  applyStationDecision(decisionId: string, decision: { contestId: string; cand: number } | { contestId: string; tooClose: true } | { contestId: string; retractCallId: string }): { ok: true } | { ok: false; reason: string } {
    if (!this.observerLog || this.scenario.observer?.stationMode !== 'human') return { ok: false, reason: 'Human station mode is not enabled' };
    const c = this.byId.get(decision.contestId);
    if (!c) return { ok: false, reason: 'Unknown contest' };
    if ('retractCallId' in decision) {
      const current = this.deskCalls.get(c.id) as any;
      if (!current || current.callId !== decision.retractCallId || !this.calls.get(c.id) || this.calls.get(c.id)!.verdict !== 'pending') return { ok: false, reason: 'Call cannot be retracted' };
      this.retract(c.id); this.deskCalls.delete(c.id);
      this.observerLog.push({ t: this.t, kind: 'deskRetraction', contestId: c.id, cand: current.cand, tier: current.tier });
      return { ok: true };
    }
    if ('tooClose' in decision) {
      const result = this.projectTooClose(c.id); if (!result.ok) return { ok: false, reason: result.reason ?? 'Invalid too-close projection' };
      this.observerLog.push({ t: this.t, kind: 'deskTooClose', contestId: c.id }); return { ok: true };
    }
    const result = this.callHumanStation(c.id, decision.cand);
    if (!result.ok) return { ok: false, reason: result.reason ?? 'Invalid call' };
    const tier = deskTier(c.kind), confidence = clamp(c.model?.pLeader ?? c.model?.p ?? 0, 0, 1);
    const first = !this.hasEarlierObserverRivalCall(c.id, this.t);
    this.deskCalls.set(c.id, { cand: decision.cand, t: this.t, decisionT: this.t, confidence, pctIn: c.pctIn, tier, callId: decisionId } as any);
    this.observerLog.push({ t: this.t, kind: 'deskCall', contestId: c.id, cand: decision.cand, tier, first, confidence });
    return { ok: true };
  }
  private callHumanStation(contestId: string, cand: number): { ok: boolean; reason?: string } {
    if (cand === TOO_CLOSE_CALL) return this.projectTooClose(contestId);
    const c = this.byId.get(contestId); if (!c) return { ok: false, reason: 'Unknown contest' };
    if (this.t < c.closeT) return { ok: false, reason: 'Polls have not closed' };
    if (!Number.isInteger(cand) || cand < 0 || cand >= c.cands.length) return { ok: false, reason: 'Unknown candidate' };
    if (this.calls.has(contestId)) return { ok: false, reason: 'Contest already called' };
    const call: Call = { contestId, cand, t: this.t, pctIn: c.pctIn, verdict: 'pending', points: 0, ...this.callConfidenceComponents(c) };
    this.calls.set(contestId, call); this.checkChambers(); return { ok: true };
  }
  get deskCallThreshold(): number | undefined { return this.desk?.personality.boldness; }
  /** When the next batch of votes lands (read-only; for UI fast-forward stops). */
  nextVoteTime(): number | null { return this.events[this.eventPtr]?.t ?? null; }
  /** When the observer desk's next pending call fires, if it has decided one (read-only). */
  nextDeskCallTime(): number | null {
    let next = Infinity;
    for (const pending of this.deskPending.values()) next = Math.min(next, pending.at);
    return Number.isFinite(next) ? next : null;
  }
  nextObserverEventTime(): number | null {
    if (!this.observerLog) return null;
    this.syncPointers();
    let best = Infinity;
    const consider = (t: number | undefined | null) => { if (typeof t === 'number' && t > this.t && t < best) best = t; };
    consider(this.observerLog.nextEventTime(this.t));
    for (const p of this.deskPending.values()) consider(p.at);
    if (this.pendingRivals > 0) for (const c of this.contests) for (const p of c.rivalPending) consider(p?.t);
    consider(this.closeTList[this.closePtr]);
    consider(this.countdownTList[this.cdPtr]);
    consider(this.events[this.eventPtr]?.t);
    return best === Infinity ? null : best;
  }
  private recompute(c: Contest) {
    const before = c.model;
    const next = modelFor(c, this.scenario.generationVersion); c.model = next; c.dirty = false;
    if (!c.hist.length || this.t - c.hist[c.hist.length - 1].t >= 10) {
      const d = c.cands.findIndex(x => x.party === 'D');
      const r = c.cands.findIndex(x => x.party === 'R');
      const histMargin = d >= 0 && r >= 0 ? margin(c.votes, d, r) : margin(c.votes, next.a, next.b);
      c.hist.push({ t: this.t, m: histMargin, pct: c.pctIn });
      if (c.hist.length > 400) c.hist.splice(0, c.hist.length - 400);
    }
    if (c.total > 0 && !c.firstAlerted) {
      c.firstAlerted = true;
      this.alert('first', `First votes reported in ${c.label}`, c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV', c.id);
    }
    // "Ready to call" only fires once real votes are in; a pre-vote model reading is not a reason to call.
    if (c.closeT <= this.t && c.total > 0 && next.p >= 0.995 && !c.readyAlerted) {
      c.readyAlerted = true;
      this.alert('ready', `${c.label} is ready to call`, c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV', c.id);
    }
    const leader = margin(c.votes, next.a, next.b) >= 0 ? next.a : next.b;
    const old = this.prevLeaders.get(c.id);
    if (old !== undefined && old !== leader && c.pctIn >= 0.2 && (c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV')) this.alert('flip', `Lead changes in ${c.label}`, false, c.id);
    this.prevLeaders.set(c.id, leader);
    if (this.scenario.playMode !== 'turn' && c.closeT <= this.t) this.scheduleRivals(c);
    if (before?.winner !== next.winner || c.unitsDone === c.units.length) this.settle(c);
  }
  private scheduleRivals(c: Contest) {
    const m = c.model!;
    if (!rivalsMayCall(c, this.t)) return;
    for (let i = 0; i < this.scenario.rivals.length; i++) {
      if (!this.scenario.rivals[i].human && !c.rivalCalls[i] && !c.rivalPending[i] && canModelProjectTooClose(c, this.t)) this.recordRivalTooClose(c, i);
      const confidence = m.pLeader ?? m.p;
      if (c.rivalCalls[i] || c.rivalPending[i] || confidence < this.scenario.rivals[i].boldness) continue;
      const delay = this.scenario.rivals[i].delay * this.rng.range(0.5, 1.5);
      this.rngDraws++;
      c.rivalPending[i] = { t: this.t + delay, cand: m.winner, ...this.callConfidenceComponents(c) };
      this.pendingRivals++;
    }
  }
  private settle(c: Contest) {
    if (c.unitsDone !== c.units.length) return;
    for (let ri = 0; ri < this.scenario.rivals.length; ri++) this.settleRival(c, ri);
    const call = this.calls.get(c.id);
    if (!call || call.verdict !== 'pending') return;
    call.verdict = call.cand === c.winner ? 'confirmed' : 'miscall';
    if (call.verdict === 'confirmed') {
      call.points = this.correctPoints(c, -1, call.t, call.confidence);
      this.alert('verdict', `Correct call: ${c.label}`, false, c.id);
    } else {
      call.points = this.miscallPoints(c, call.confidence);
      this.alert('verdict', `Miscall: ${c.label}`, false, c.id);
    }
  }
  private settleRival(c: Contest, rivalIdx: number) {
    const call = c.rivalCalls[rivalIdx];
    const rival = this.scenario.rivals[rivalIdx];
    const key = `${rivalIdx}:${c.id}`;
    if (!rival?.human || !call || c.unitsDone !== c.units.length || this.rivalVerdicts.has(key)) return;
    this.rivalVerdicts.add(key);
    const correct = call.cand === c.winner;
    this.alert('verdict', `${correct ? 'Correct call' : 'Miscall'} by ${rival.name}: ${c.label}`, false, c.id);
  }
  private callConfidenceComponents(c: Contest): { confidence: number; confidenceModel: number; confidencePrior: number } {
    const generation = this.scenario.generationVersion ?? 1;
    // model-v4's F0=.30 floor is deliberately nonzero before evidence; it must not turn a true toss-up into a confident call.
    const confidenceModel = clamp(c.total > 0 ? (c.model?.callConfidence ?? c.model?.p ?? 0) : 0, 0, 1);
    let confidencePrior = 0;
    if (generation >= 4) {
      let forecast = c.forecast;
      if (!forecast || !Number.isFinite(forecast.margin) || !Number.isFinite(forecast.sd)) {
        const d = Math.max(0, c.cands.findIndex(candidate => candidate.party === 'D'));
        const r = Math.max(0, c.cands.findIndex(candidate => candidate.party === 'R'));
        const margin = ((c.preExpect[d] ?? 0) - (c.preExpect[r] ?? 0)) * 100;
        forecast = { margin, sd: c.polls.length === 0 ? 12 : 9.5, volatility: 1 };
      }
      confidencePrior = clamp(2 * phi(Math.abs(forecast.margin) / Math.max(0.1, forecast.sd)) - 1, 0, 1);
    }
    return { confidence: Math.max(confidenceModel, confidencePrior), confidenceModel, confidencePrior };
  }
  private callConfidence(c: Contest): number { return this.callConfidenceComponents(c).confidence; }
  callScoreBreakdown(call: Pick<Call, 'contestId' | 't' | 'confidence' | 'confidenceModel' | 'confidencePrior'>, network = -1): { base: number; timing: number; uncertainty: number; total: number; confidenceModel: number; confidencePrior: number; confidenceUsed: number } {
    const c = this.byId.get(call.contestId);
    if (!c) return { base: 0, timing: 1, uncertainty: 1, total: 0, confidenceModel: call.confidenceModel ?? 0, confidencePrior: call.confidencePrior ?? 0, confidenceUsed: call.confidence ?? 0 };
    const otherTimes = [network === -1 ? null : this.calls.get(c.id)?.t, ...c.rivalCalls.map((r, i) => i === network ? null : r?.t ?? null)]
      .filter((t): t is number => t !== null && t !== undefined);
    const first = otherTimes.length ? Math.min(...otherTimes) : null;
    const denominator = this.scenario.playMode === 'turn' ? this.turnMinutes * 2 : 120;
    const timing = first === null ? 1.5 : 1 + clamp((first - call.t) / denominator, -0.5, 1);
    const useUncertainty = (this.scenario.generationVersion ?? 1) >= 4 && call.confidence !== undefined;
    const confidence = useUncertainty ? clamp(call.confidence!, 0, 1) : 0;
    const uncertainty = useUncertainty ? clamp(0.6 + 0.9 * (1 - confidence), 0.6, 1.5) : 1;
    const base = c.weight * downBallotScoreWeight(c);
    return { base, timing, uncertainty, total: base * timing * uncertainty, confidenceModel: call.confidenceModel ?? 0, confidencePrior: call.confidencePrior ?? 0, confidenceUsed: call.confidence ?? 0 };
  }
  private correctPoints(c: Contest, network: number, callT: number, confidence?: number): number {
    return this.callScoreBreakdown({ contestId: c.id, t: callT, confidence }, network).total;
  }
  private miscallPoints(c: Contest, confidence?: number): number {
    const useUncertainty = (this.scenario.generationVersion ?? 1) >= 4 && confidence !== undefined;
    const clamped = useUncertainty ? clamp(confidence!, 0, 1) : 0;
    const multiplier = useUncertainty ? clamp(0.8 + 0.6 * (1 - clamped), 0.8, 1.4) : 1;
    return -(150 + 3 * c.weight) * multiplier * downBallotScoreWeight(c);
  }
  stepNextBatch() {
    if (this.scenario.playMode === 'turn') return;
    if (this.eventPtr >= this.events.length) return;
    const t = this.events[this.eventPtr].t;
    this.advance(t); this.notify(true);
  }
  skipToNextClose() {
    if (this.scenario.playMode === 'turn') return;
    const t = this.contests.map(c => c.closeT).filter(x => x > this.t).sort((a, b) => a - b)[0];
    if (t !== undefined) { this.advance(t); this.notify(true); }
  }
  jumpTo(t: number) { if (this.scenario.playMode === 'turn') return; this.advance(Math.max(this.t, Math.min(this.observerLog ? this.observerHorizon() : this.scenario.primary ? this.scenario.endT : 30000, t))); if (this.isFinished()) this.playing = false; this.notify(true); }
  finishAll() {
    let end = Math.max(this.t, this.scenario.endT);
    const hasPendingRivals = () => this.contests.some(c => c.rivalPending.some(Boolean));
    while (this.t < end || this.eventPtr < this.events.length || this.deskPending.size > 0 || (this.observerLog && hasPendingRivals())) {
      end = Math.max(end, ...[...this.deskPending.values()].map(p => p.at), ...this.contests.flatMap(c => c.rivalPending.map(p => p?.t ?? 0)));
      const before = this.t;
      this.advance(end);
      if (this.t === before && this.eventPtr >= this.events.length && !this.deskPending.size && !hasPendingRivals()) break;
    }
    if (this.observerLog && this.scenario.observer?.stationMode !== 'human') this.completeDeskCalls();
    this.playing = false; this.notify(true);
  }
  /** Finish a solo night once the player has made an active call in every race. */
  finishIfAllCalled(activeHumanRivals?: string[]): boolean {
    if (this.isFinished() || !this.contests.length) return false;
    // In a room, every human must have called every race too: that state is identical on every client, so all finish together.
    const humans: number[] = [];
    this.scenario.rivals.forEach((r, i) => { if (r.human && (!activeHumanRivals || activeHumanRivals.includes(r.name))) humans.push(i); });
    if (!this.contests.every(c => {
      const call = this.calls.get(c.id);
      return call && call.verdict !== 'retracted' && humans.every(i => !!c.rivalCalls[i]);
    })) return false;
    this.finishAll();
    return true;
  }
  /**
   * End the current turn: rivals decide on the current data, then the clock advances by exactly `turnMinutes`
   * (even if nothing reports in that window). With `skipQuiet`, the turn is instead stretched to reach the next
   * batch of votes. `skipCalledRaces` targets a batch in a race without an active call when one is available.
   */
  endTurn(opts: { skipQuiet?: boolean; skipCalledRaces?: boolean } = {}): TurnReport | null {
    if (this.scenario.playMode !== 'turn' || this.isFinished()) return null;
    const fromT = this.t;
    const turnEnded = this.turn;
    const rivalCalls: TurnReport['rivalCalls'] = this.pendingRemoteForReport.splice(0);
    const rivalTooClose: NonNullable<TurnReport['rivalTooClose']> = this.pendingRemoteTooClose.splice(0);
    for (const c of this.contests) {
      if (c.closeT > fromT || !c.model || !rivalsMayCall(c, fromT)) continue;
      for (let ri = 0; ri < this.scenario.rivals.length; ri++) {
        const rival = this.scenario.rivals[ri];
        if (!rival.human && !c.rivalCalls[ri] && canModelProjectTooClose(c, fromT) && this.recordRivalTooClose(c, ri)) rivalTooClose.push({ contestId: c.id, rival: ri });
        const confidence = c.model.pLeader ?? c.model.p;
        if (rival.human || c.rivalCalls[ri] || confidence < rival.boldness) continue;
        const cand = c.model.winner;
        // Turn-mode networks all decide from the shared state at `fromT`; the report window advances only afterward.
        const confidenceAtCall = this.callConfidenceComponents(c);
        c.rivalCalls[ri] = { t: fromT + this.turnMinutes / 2, cand, ...confidenceAtCall };
        if (c.rivalPending[ri]) this.pendingRivals--;
        c.rivalPending[ri] = null;
        rivalCalls.push({ contestId: c.id, rival: ri, cand });
      }
    }

    let nextBatch = this.events[this.eventPtr];
    if (opts.skipCalledRaces) {
      for (let i = this.eventPtr; i < this.events.length; i++) {
        const event = this.events[i];
        const contest = this.contests[event.ci];
        if (!this.calls.has(contest.id) && !contest.rivalCalls.some(Boolean)) {
          nextBatch = event;
          break;
        }
      }
    }
    const nextBatchT = nextBatch?.t ?? Infinity;
    // Turns always end on a multiple of turnMinutes (so a 5-minute game reads 6:00, 6:05, 6:10 …). A skip rounds up
    // to the first boundary at or after the next batch; an off-grid clock (e.g. an older save) snaps back onto the grid.
    const tm = this.turnMinutes;
    const nextBoundary = (Math.floor(fromT / tm) + 1) * tm;
    let toT = opts.skipQuiet ? Math.max(nextBoundary, Math.ceil(nextBatchT / tm) * tm) : nextBoundary;
    if (opts.skipQuiet && this.scenario.primary) {
      const openUnfinished = this.contests.filter(c => c.closeT <= fromT && c.pctIn < 1);
      const humans = this.scenario.rivals.flatMap((rival, index) => rival.human ? [index] : []);
      if (openUnfinished.some(c => c.total > 0) && openUnfinished.every(c => {
        const call = this.calls.get(c.id);
        return call && call.verdict !== 'retracted' && humans.every(index => !!c.rivalCalls[index]);
      })) {
        // Every desk has decided every unfinished race whose polls have closed, including
        // those still waiting on their first returns. Never bypass an uncalled open state.
        const nextClose = this.nextCloseT();
        toT = nextClose ?? this.scenario.endT;
      }
    }
    const beforeReady = new Set(this.contests.filter(c => c.readyAlerted).map(c => c.id));
    const beforeFirst = new Set(this.contests.filter(c => c.firstAlerted).map(c => c.id));
    const beforePtr = this.eventPtr;
    this.t = toT;
    for (const entry of rivalCalls) {
      const c = this.byId.get(entry.contestId)!;
      const rival = this.scenario.rivals[entry.rival];
      this.alert('rival', `${rival?.name ?? 'A network'} calls ${c.label} for ${c.cands[entry.cand]?.name ?? 'a candidate'}`, c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV', c.id);
    }
    if (rivalCalls.length) this.checkChambers();
    this.advance(toT);
    const report: TurnReport = {
      turn: turnEnded, fromT, toT, skipped: Math.max(0, toT - fromT - this.turnMinutes), rivalCalls,
      ...(rivalTooClose.length ? { rivalTooClose } : {}),
      newlyReady: this.contests.filter(c => c.readyAlerted && !beforeReady.has(c.id)).map(c => c.id),
      batches: this.eventPtr - beforePtr,
      firstVotes: this.contests.filter(c => c.firstAlerted && !beforeFirst.has(c.id)).map(c => c.id),
    };
    this.lastTurn = report;
    this.turn++;
    this.playing = false;
    this.notify(true);
    return report;
  }
  call(contestId: string, cand: number): { ok: boolean; reason?: string } {
    if (this.observerLog) return { ok: false, reason: 'Observer mode has no player calls' };
    if (cand === TOO_CLOSE_CALL) return this.projectTooClose(contestId);
    const c = this.byId.get(contestId);
    if (!c) return { ok: false, reason: 'Unknown contest' };
    if (this.t < c.closeT) return { ok: false, reason: 'Polls have not closed' };
    if (!Number.isInteger(cand) || cand < 0 || cand >= c.cands.length) return { ok: false, reason: 'Unknown candidate' };
    if (this.calls.has(contestId)) return { ok: false, reason: 'Contest already called' };
    const call: Call = { contestId, cand, t: this.t, pctIn: c.pctIn, verdict: 'pending', points: 0, ...this.callConfidenceComponents(c) };
    this.calls.set(contestId, call); this.alert('call', `You call ${c.label} for ${c.cands[cand].name}`, false, c.id);
    if (c.unitsDone === c.units.length) this.settle(c);
    this.checkChambers(); this.notify(true); return { ok: true };
  }
  private tooCloseRejection(c: Contest | undefined): string | undefined {
    if (!c) return 'Unknown contest';
    if (this.scenario.primary || c.primary) return 'This status is available for general-election races';
    if (this.t < c.closeT) return 'Polls have not closed';
    if (c.total <= 0) return 'Wait for the first reported votes';
    if (c.pctIn >= 1 || c.unitsDone === c.units.length) return 'The count is complete';
    return undefined;
  }
  private captureTooClose(c: Contest): TooCloseCall {
    return { contestId: c.id, t: this.t, pctIn: c.pctIn, total: c.total, votes: [...c.votes] };
  }
  projectTooClose(contestId: string): { ok: boolean; reason?: string } {
    const c = this.byId.get(contestId);
    const reason = this.tooCloseRejection(c);
    if (reason || !c) return { ok: false, reason };
    if (this.calls.has(contestId)) return { ok: false, reason: 'Contest already called' };
    if (this.tooCloseCalls.has(contestId)) return { ok: false, reason: 'Already projected too close to call' };
    this.tooCloseCalls.set(contestId, this.captureTooClose(c));
    this.alert('call', `You project ${c.label} too close to call`, false, c.id);
    this.notify(true);
    return { ok: true };
  }
  private recordRivalTooClose(c: Contest, rivalIdx: number): boolean {
    if (this.tooCloseRejection(c) || c.rivalCalls[rivalIdx] || this.rivalTooCloseCalls[rivalIdx].has(c.id)) return false;
    this.rivalTooCloseCalls[rivalIdx].set(c.id, this.captureTooClose(c));
    if (this.observerLog && !this.observerLog.from(0).events.some(e => e.kind === 'raceTooClose' && e.contestId === c.id)) this.observerLog.push({ t: this.t, kind: 'raceTooClose', contestId: c.id, tier: deskTier(c.kind) });
    this.alert('rival', `${this.scenario.rivals[rivalIdx].name} projects ${c.label} too close to call`, false, c.id);
    return true;
  }
  applyRemoteCalls(rivalIdx: number, calls: { contestId: string; cand: number }[]): void {
    if (this.observerLog) return;
    const rival = this.scenario.rivals[rivalIdx];
    if (!rival?.human) return;
    for (const call of calls) {
      const c = this.byId.get(call.contestId);
      if (call.cand === TOO_CLOSE_CALL) {
        if (c && this.recordRivalTooClose(c, rivalIdx)) this.pendingRemoteTooClose.push({ contestId: c.id, rival: rivalIdx });
        continue;
      }
      if (!c || c.closeT > this.t || !Number.isInteger(call.cand) || call.cand < 0 || call.cand >= c.cands.length || c.rivalCalls[rivalIdx]) continue;
      c.rivalCalls[rivalIdx] = { t: this.t, cand: call.cand, ...this.callConfidenceComponents(c) };
      this.settleRival(c, rivalIdx);
      const localCall = this.calls.get(c.id);
      if (localCall?.verdict === 'confirmed') localCall.points = this.correctPoints(c, -1, localCall.t, localCall.confidence);
      this.pendingRemoteForReport.push({ contestId: c.id, rival: rivalIdx, cand: call.cand });
      this.alert('rival', `${rival.name} calls ${c.label} for ${c.cands[call.cand].last}`, c.kind === 'PRES' || c.kind === 'SEN' || c.kind === 'GOV', c.id);
      this.checkChambers();
    }
    this.notify(true);
  }
  retract(contestId: string) {
    const c = this.byId.get(contestId); const call = this.calls.get(contestId);
    if (!call || call.verdict !== 'pending') return;
    call.verdict = 'retracted'; call.points = -(30 + (c?.weight ?? 0) / 2);
    this.retractedCalls.push({ ...call });
    this.calls.delete(contestId);
    this.alert('call', `Call retracted: ${c?.label ?? contestId}`, false, contestId); this.notify(true);
  }
  toggleStar(id: string) { this.starred.has(id) ? this.starred.delete(id) : this.starred.add(id); this.notify(true); }
  isFinished(): boolean { return this.eventPtr >= this.events.length && (!this.observerLog || (this.deskPending.size === 0 && this.pendingRivals === 0 && (this.scenario.observer?.stationMode === 'human' || this.deskCalls.size >= this.contests.length))); }
  nextCloseT(): number | null { return this.contests.map(c => c.closeT).filter(t => t > this.t).sort((a, b) => a - b)[0] ?? null; }
  tally(kind: 'PRES' | 'SEN' | 'HOU' | 'GOV'): Tally {
    if (this.scenario.cycleSeason) {
      const party = this.scenario.cycleSeason.parties[0];
      const pool = party ? this.scenario.cycleSeason.pools[party] : undefined;
      return { called: [0, 0, 0], leading: [0, 0, 0], needed: pool?.needed ?? 0, total: pool?.total ?? 0 };
    }
    if (this.scenario.primary) return { called: [0, 0, 0], leading: [0, 0, 0], needed: this.scenario.primary.needed, total: this.scenario.primary.totalDelegates };
    const tally: Tally = { called: [0, 0, 0], leading: [0, 0, 0], needed: kind === 'PRES' ? 270 : kind === 'SEN' ? 50 : kind === 'HOU' ? 218 : 0, total: 0 };
    const add = (into: [number, number, number], party: Party | undefined, n: number) => { into[partyIndex(party)] += n; };
    if (kind === 'SEN') {
      tally.called[0] = this.scenario.senBase.dHold + this.scenario.senBase.iHoldD;
      tally.called[1] = this.scenario.senBase.rHold + this.scenario.senBase.iHoldR;
      tally.called[2] = 0; tally.total = 100;
    }
    for (const c of this.contests.filter(c => c.kind === kind || (kind === 'PRES' && c.kind === 'PRES_CD'))) {
      const seats = kind === 'PRES' ? c.ev : 1;
      tally.total += kind === 'PRES' ? seats : kind === 'SEN' ? 0 : 1;
      const call = this.calls.get(c.id);
      if (call) {
        if (kind === 'SEN') {
          const candidate = c.cands[call.cand];
          const index = candidate.party === 'I' && candidate.caucus ? partyIndex(candidate.caucus) : partyIndex(candidate.party);
          tally.called[index] += 1;
        } else add(tally.called, c.cands[call.cand]?.party, seats);
      } else if (c.total > 0) {
        // "Leading" = whoever is ahead in the votes counted so far. Never derived from the model or the hidden result,
        // and nothing is "leading" before the first votes are reported.
        let win = 0;
        for (let i = 1; i < c.votes.length; i++) if (c.votes[i] > c.votes[win]) win = i;
        if (kind === 'SEN') {
          const candidate = c.cands[win]; const index = candidate.party === 'I' && candidate.caucus ? partyIndex(candidate.caucus) : partyIndex(candidate.party);
          tally.leading[index] += 1;
        } else add(tally.leading, c.cands[win]?.party, seats);
      }
    }
    if (kind === 'SEN') {
      tally.total = Math.max(tally.total, tally.called[0] + tally.called[1] + tally.called[2] + tally.leading[0] + tally.leading[1] + tally.leading[2]);
    }
    return tally;
  }
  score(): ScoreSummary {
    if (this.observerLog) return { points: 0, correct: 0, miscalls: 0, retracted: 0, pending: 0, scoops: 0, uncalled: 0 };
    const s: ScoreSummary = { points: 0, correct: 0, miscalls: 0, retracted: 0, pending: 0, scoops: 0, uncalled: this.contests.length - this.calls.size };
    for (const call of [...this.retractedCalls, ...this.calls.values()]) {
      s.points += call.verdict === 'confirmed' ? this.correctPoints(this.byId.get(call.contestId)!, -1, call.t, call.confidence) : call.points;
      if (call.verdict === 'pending') s.pending++;
      if (call.verdict === 'confirmed') { s.correct++; const c = this.byId.get(call.contestId)!; if (c.rivalCalls.every(r => !r || call.t < r.t)) s.scoops++; }
      if (call.verdict === 'miscall') s.miscalls++;
      if (call.verdict === 'retracted') s.retracted++;
    }
    return s;
  }
  standings(): Standing[] {
    if (this.observerLog) return [];
    const networks: { name: string; you: boolean; human: boolean; idx: number }[] = [
      { name: this.scenario.network, you: true, human: true, idx: -1 },
      ...this.scenario.rivals.map((r, idx) => ({ name: r.name, you: false, human: !!r.human, idx })),
    ];
    return networks.map(network => {
      const standing: Standing = { name: network.name, you: network.you, human: network.human, points: 0, correct: 0, miscalls: 0, scoops: 0, calls: 0, pending: 0 };
      for (const c of this.contests) {
        const record = network.you ? this.calls.get(c.id) : c.rivalCalls[network.idx];
        if (!record) continue;
        standing.calls++;
        if (c.unitsDone !== c.units.length) { standing.pending++; continue; }
        if (record.cand === c.winner) {
          standing.correct++;
          standing.points += this.correctPoints(c, network.idx, record.t, record.confidence);
          const others = [network.you ? null : this.calls.get(c.id)?.t, ...c.rivalCalls.map((r, i) => i === network.idx ? null : r?.t ?? null)].filter((t): t is number => t !== null && t !== undefined);
          if (others.every(t => record.t < t)) standing.scoops++;
        } else {
          standing.miscalls++;
          standing.points += this.miscallPoints(c, record.confidence);
        }
      }
      if (network.you) standing.points += this.retractedCalls.reduce((sum, call) => sum + call.points, 0);
      return standing;
    }).sort((a, b) => b.points - a.points);
  }
  private checkChambers() {
    const touched = this.chamberTouched; this.chamberTouched = new Set();
    if (this.scenario.cycleSeason) {
      const standings = cachedCyclePartyStandings(this, touched);
      for (const party of ['D', 'R'] as const) {
        const result = standings[party];
        if (!result || this.cycleNomineesAnnounced[party] !== undefined) continue;
        const nominee = result.nominee ?? (result.complete ? this.scenario.cycleSeason!.conventions[party].nominee : null);
        if (nominee === null) continue;
        this.cycleNomineesAnnounced[party] = nominee;
        const name = result.rows[nominee]?.candidate.name ?? 'A candidate';
        const partyName = party === 'D' ? 'Democratic' : 'Republican';
        const announcement = result.nominee !== null
          ? `${partyName} nominee: ${name} reaches ${result.needed} pledged delegates`
          : `${partyName} nominee: ${name} wins the convention`;
        this.alert('chamber', announcement, true);
      }
      return;
    }
    if (this.scenario.primary) {
      const standings = cachedPrimaryStandings(this, undefined, touched);
      if (standings.nominee !== null && this.primaryNomineeAnnounced === null) {
        this.primaryNomineeAnnounced = standings.nominee;
        this.alert('chamber', `${standings.rows[standings.nominee].candidate.name} reaches ${standings.needed} delegates and wins the nomination`, true);
      }
      return;
    }
    for (const k of ['PRES', 'SEN', 'HOU'] as const) {
      const t = this.tally(k);
      const testCounts = (counts: [number, number, number]) => {
        for (let i = 0; i < 2; i++) {
          const party = i === 0 ? 'D' : 'R';
          const threshold = k === 'SEN' && party !== this.scenario.senBase.vpParty ? 51 : t.needed;
          if (counts[i] >= threshold && !this.alerts.some(a => a.kind === 'chamber' && a.text.includes(k) && a.text.includes(party))) this.alert('chamber', `${k}: ${party} reaches ${threshold}`, k !== 'HOU');
        }
      };
      const networks = [
        { name: this.scenario.network, you: true, ri: -1 },
        ...this.scenario.rivals.map((r, ri) => ({ name: r.name, you: false, ri })),
      ].sort((a, b) => a.name.localeCompare(b.name));
      for (const network of networks) {
        const counts: [number, number, number] = [0, 0, 0];
        if (k === 'SEN') {
          counts[0] += this.scenario.senBase.dHold + this.scenario.senBase.iHoldD;
          counts[1] += this.scenario.senBase.rHold + this.scenario.senBase.iHoldR;
        }
        for (const c of this.contests) {
          if (!(c.kind === k || (k === 'PRES' && c.kind === 'PRES_CD'))) continue;
          const call = network.you ? this.calls.get(c.id) : c.rivalCalls[network.ri];
          if (!call) continue;
          const candidate = c.cands[call.cand];
          const party = candidate?.party === 'I' && candidate.caucus ? candidate.caucus : candidate?.party;
          counts[partyIndex(party)] += k === 'PRES' ? c.ev : 1;
        }
        testCounts(counts);
      }
    }
  }
}

function expectedOf(c: Contest): number { return Math.max(1, c.units.reduce((n, u) => n + u.expected, 0)); }
