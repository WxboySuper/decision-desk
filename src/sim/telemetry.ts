import type { Game } from './engine';
import type { Contest, Difficulty, ModelOut, Party, SituationModifier } from './types';

export const TELEMETRY_SCHEMA_VERSION = 1;

type ModelReading = Pick<ModelOut, 'p' | 'projMargin' | 'sd' | 'remaining' | 'a' | 'b'> & {
  pLeader?: number;
  callConfidence?: number;
};

type RaceReading = {
  id: string;
  total: number;
  pctIn: number;
  countedMarginPts: number;
  leader: number | null;
  leaderParty: Party | null;
  model: ModelReading | null;
};

type Snapshot = { t: number; contests: RaceReading[] };
type EventKind = 'playerCall' | 'retract' | 'rivalCall' | 'alert' | 'turnEnd' | 'speed' | 'ui' | 'status';
type EventRecord = { t: number; kind: EventKind; [key: string]: unknown };
type CallRecord = {
  contestId: string;
  candidate: number;
  t: number;
  confidenceAtCall: number | null;
  pctIn: number;
  verdict?: string;
  correct?: boolean;
  scoop?: boolean;
  retracted?: boolean;
};

export interface TelemetryReport {
  schema: number;
  build: { label: string; timestamp: string };
  setup: Record<string, unknown>;
  snapshots: Snapshot[];
  events: EventRecord[];
  reveal?: {
    contests: Record<string, {
      finalVotes: number[];
      winner: number;
      winnerParty: string;
      finalMarginPts: number;
    }>;
    scenario: { env: Record<string, unknown>; lab?: unknown; modifiers: { difficulty: Difficulty; night: SituationModifier[]; contests: Record<string, SituationModifier[]> } };
    playerCalls: CallRecord[];
    score: ReturnType<Game['score']>;
  };
}

export interface TelemetryOptions {
  buildLabel?: string;
  contests?: (contest: Contest) => boolean;
  maxSnapshots?: number;
  timestamp?: string | (() => Date);
}

type PriorReading = { pctIn: number; confidence: number; complete: boolean };

function confidenceOf(contest: Contest): number | null {
  const model = contest.model as (ModelOut & { callConfidence?: number }) | null;
  return model ? model.callConfidence ?? model.p : null;
}

function countedLeader(contest: Contest): number | null {
  if (!contest.total) return null;
  return contest.votes.reduce((best, votes, index) =>
    votes > (contest.votes[best] ?? -1) ? index : best, 0);
}

function countedMargin(contest: Contest): number {
  const democrat = contest.cands.findIndex(candidate => candidate.party === 'D');
  const republican = contest.cands.findIndex(candidate => candidate.party === 'R');
  if (democrat < 0 || republican < 0 || !contest.total) return 0;
  return 100 * ((contest.votes[democrat] ?? 0) - (contest.votes[republican] ?? 0)) / contest.total;
}

function roundedModel(contest: Contest): ModelReading | null {
  const model = contest.model as (ModelOut & {
    pLeader?: number;
    callConfidence?: number;
  }) | null;
  if (!model) return null;

  const round = (value: number) => Number(value.toFixed(4));
  return {
    p: round(model.p),
    ...(model.pLeader === undefined ? {} : { pLeader: round(model.pLeader) }),
    ...(model.callConfidence === undefined ? {} : { callConfidence: round(model.callConfidence) }),
    projMargin: round(model.projMargin),
    sd: round(model.sd),
    remaining: round(model.remaining),
    a: model.a,
    b: model.b,
  };
}

function readContest(contest: Contest): RaceReading {
  const leader = countedLeader(contest);
  return {
    id: contest.id,
    total: contest.total,
    pctIn: Number(contest.pctIn.toFixed(4)),
    countedMarginPts: Number(countedMargin(contest).toFixed(4)),
    leader,
    leaderParty: leader === null ? null : contest.cands[leader]?.party ?? null,
    model: roundedModel(contest),
  };
}

function materiallyChanged(current: RaceReading, prior?: PriorReading): boolean {
  if (!prior) return true;
  if (current.pctIn === 1 && !prior.complete) return true;
  if (current.pctIn - prior.pctIn >= 0.01) return true;
  const confidence = current.model?.callConfidence ?? current.model?.p ?? 0;
  return Math.abs(confidence - prior.confidence) >= 0.05;
}

/** Records observed game state without advancing or changing the game. */
export class TelemetryRecorder {
  private readonly select: (contest: Contest) => boolean;
  private readonly snapshotLimit: number;
  private unsubscribe?: () => void;
  private readonly report: TelemetryReport;
  private readonly priorReadings = new Map<string, PriorReading>();
  private readonly pendingReadings = new Map<string, RaceReading>();
  private readonly playerCalls: CallRecord[] = [];
  private readonly activePlayerCalls = new Set<string>();
  private readonly knownRivalCalls = new Set<string>();
  private readonly knownStatuses = new Set<string>();
  private lastSnapshotAt = -Infinity;
  private lastSnapshotMinute = -1;
  private lastAlertId = 0;
  private lastTurn: number;
  private lastSpeed: number;
  private finalized = false;

  constructor(private readonly game: Game, opts: TelemetryOptions = {}) {
    this.select = opts.contests ?? (contest =>
      contest.kind === 'PRES' || contest.kind === 'PRES_CD');
    this.snapshotLimit = Math.max(1, Math.floor(opts.maxSnapshots ?? 4000));
    this.lastTurn = game.turn;
    this.lastSpeed = game.speedIdx;

    const timestamp = typeof opts.timestamp === 'function'
      ? opts.timestamp()
      : opts.timestamp ? new Date(opts.timestamp) : new Date();
    const scenario = game.scenario;
    this.report = {
      schema: TELEMETRY_SCHEMA_VERSION,
      build: { label: opts.buildLabel ?? 'local-lab', timestamp: timestamp.toISOString() },
      setup: {
        seed: scenario.seed,
        generationVersion: scenario.generationVersion ?? 1,
        difficulty: scenario.difficulty ?? 'normal',
        houseGeographyVersion: scenario.houseGeographyVersion ?? 1,
        assist: scenario.assist,
        playMode: scenario.playMode,
        turnMinutes: scenario.turnMinutes,
        modes: { ...scenario.modes },
        network: scenario.network,
        ...(scenario.presidentialCandidates
          ? { presidentialCandidates: { ...scenario.presidentialCandidates } }
          : {}),
      },
      snapshots: [],
      events: [],
    };
  }

  /** Begin observing game notifications. Calling this more than once is harmless. */
  attach(): void {
    if (!this.unsubscribe) {
      this.unsubscribe = this.game.subscribe(() => this.observe());
      this.observe();
    }
  }

  /** Stop observing without changing the game or its listeners other than this subscription. */
  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  /** Record an optional UI action without adding user or browser identity. */
  noteUiEvent(name: string, data: Record<string, unknown> = {}): void {
    this.report.events.push({ t: this.game.t, kind: 'ui', name, data: { ...data } });
  }

  /** Return the current export object. Truth remains absent until finalize is called. */
  toJSON(): TelemetryReport {
    return this.report;
  }

  /** Add final outcomes and scoring after a game ends, or when the caller explicitly requests it. */
  finalize(): TelemetryReport {
    if (this.finalized) return this.report;

    const contests: NonNullable<TelemetryReport['reveal']>['contests'] = {};
    for (const contest of this.trackedContests()) {
      const totalVotes = contest.finalVotes.reduce((sum, votes) => sum + votes, 0);
      const runnerUp = Math.max(
        ...contest.finalVotes.filter((_, index) => index !== contest.winner),
        0,
      );
      contests[contest.id] = {
        finalVotes: [...contest.finalVotes],
        winner: contest.winner,
        winnerParty: contest.cands[contest.winner]?.party ?? 'O',
        finalMarginPts: 100 * ((contest.finalVotes[contest.winner] ?? 0) - runnerUp)
          / Math.max(1, totalVotes),
      };
    }

    const calls = this.playerCalls.map(call => ({ ...call }));
    for (const contest of this.trackedContests()) {
      const gameCall = this.game.calls.get(contest.id);
      const record = calls.find(call => call.contestId === contest.id && !call.retracted);
      if (record && gameCall) {
        record.verdict = gameCall.verdict;
        record.correct = gameCall.cand === contest.winner;
        record.scoop = record.correct && contest.rivalCalls.every(rivalCall =>
          !rivalCall || gameCall.t < rivalCall.t);
      }
    }

    const env = this.game.scenario.env;
    const lab = (this.game.scenario as unknown as { lab?: unknown }).lab;
    this.report.reveal = {
      contests,
      scenario: {
        env: {
          nat: env.nat,
          archetype: env.archetype,
          headline: env.headline,
          pollBias: env.pollBias,
          exitBias: env.exitBias,
          earlyShift: env.earlyShift,
        },
        modifiers: {
          difficulty: this.game.scenario.difficulty ?? 'normal',
          night: (this.game.scenario.modifiers ?? []).map(modifier => ({ ...modifier })),
          contests: Object.fromEntries(this.game.scenario.contests
            .filter(contest => contest.modifiers?.length)
            .map(contest => [contest.id, contest.modifiers!.map(modifier => ({ ...modifier }))])),
        },
        ...(lab === undefined ? {} : { lab }),
      },
      playerCalls: calls,
      score: this.game.score(),
    };
    this.finalized = true;
    return this.report;
  }

  private trackedContests(): Contest[] {
    return this.game.contests.filter(this.select);
  }

  private recordCalls(): void {
    for (const contest of this.trackedContests()) {
      const playerCall = this.game.calls.get(contest.id);
      if (playerCall && !this.activePlayerCalls.has(contest.id)) {
        this.activePlayerCalls.add(contest.id);
        const confidence = confidenceOf(contest);
        const record: CallRecord = {
          contestId: contest.id,
          candidate: playerCall.cand,
          t: playerCall.t,
          confidenceAtCall: playerCall.confidence ?? confidence,
          pctIn: playerCall.pctIn,
        };
        this.playerCalls.push(record);
        this.report.events.push({
          kind: 'playerCall',
          ...record,
          model: roundedModel(contest),
        });
      }

      if (!playerCall && this.activePlayerCalls.has(contest.id)) {
        this.activePlayerCalls.delete(contest.id);
        const record = [...this.playerCalls].reverse()
          .find(call => call.contestId === contest.id && !call.retracted);
        if (record) record.retracted = true;
        this.report.events.push({ t: this.game.t, kind: 'retract', contestId: contest.id });
      }

      contest.rivalCalls.forEach((rivalCall, rivalIndex) => {
        if (!rivalCall) return;
        const key = `${contest.id}:${rivalIndex}`;
        if (this.knownRivalCalls.has(key)) return;
        this.knownRivalCalls.add(key);
        this.report.events.push({
          t: rivalCall.t,
          kind: 'rivalCall',
          contestId: contest.id,
          rival: this.game.scenario.rivals[rivalIndex]?.name ?? `rival-${rivalIndex}`,
          candidate: rivalCall.cand,
          confidenceAtCall: rivalCall.confidence ?? confidenceOf(contest),
          model: roundedModel(contest),
          pctIn: contest.pctIn,
        });
      });
    }
  }

  private recordStatuses(): void {
    for (const status of this.game.tooCloseCalls.values()) {
      const key = `player:${status.contestId}`;
      if (this.knownStatuses.has(key)) continue;
      this.knownStatuses.add(key);
      this.report.events.push({
        t: status.t,
        kind: 'status',
        contestId: status.contestId,
        pctIn: status.pctIn,
      });
    }

    this.game.rivalTooCloseCalls.forEach((statuses, rivalIndex) => {
      for (const status of statuses.values()) {
        const key = `rival:${rivalIndex}:${status.contestId}`;
        if (this.knownStatuses.has(key)) continue;
        this.knownStatuses.add(key);
        this.report.events.push({
          t: status.t,
          kind: 'status',
          contestId: status.contestId,
          rival: this.game.scenario.rivals[rivalIndex]?.name ?? `rival-${rivalIndex}`,
          pctIn: status.pctIn,
        });
      }
    });
  }

  private recordAlerts(): void {
    for (const alert of this.game.alerts) {
      if (alert.id <= this.lastAlertId) continue;
      this.lastAlertId = Math.max(this.lastAlertId, alert.id);
      if (alert.kind === 'verdict' || alert.kind === 'rival' || alert.kind === 'call') continue;
      this.report.events.push({
        t: alert.t,
        kind: 'alert',
        alertKind: alert.kind,
        contestId: alert.contestId,
        text: alert.text,
      });
    }
  }

  private recordSnapshots(): void {
    for (const contest of this.trackedContests()) {
      const current = readContest(contest);
      const prior = this.priorReadings.get(contest.id);
      if (!materiallyChanged(current, prior) && !this.pendingReadings.has(contest.id)) continue;
      this.pendingReadings.set(contest.id, current);
    }

    if (!this.pendingReadings.size) return;
    if (this.report.snapshots.length >= this.snapshotLimit) return;

    const contests = [...this.pendingReadings.values()];
    const minute = Math.floor(this.game.t);
    const priorSnapshot = this.report.snapshots.at(-1);
    if (priorSnapshot && minute === this.lastSnapshotMinute) {
      const latest = new Map(priorSnapshot.contests.map(reading => [reading.id, reading]));
      for (const current of contests) latest.set(current.id, current);
      priorSnapshot.contests = [...latest.values()];
    } else {
      if (this.game.t - this.lastSnapshotAt < 1) return;
      this.report.snapshots.push({ t: this.game.t, contests });
      this.lastSnapshotAt = this.game.t;
      this.lastSnapshotMinute = minute;
    }
    this.pendingReadings.clear();
    for (const current of contests) {
      this.priorReadings.set(current.id, {
        pctIn: current.pctIn,
        confidence: current.model?.callConfidence ?? current.model?.p ?? 0,
        complete: current.pctIn === 1,
      });
    }
  }

  private observe(): void {
    if (this.game.turn !== this.lastTurn) {
      this.report.events.push({ t: this.game.t, kind: 'turnEnd', turn: this.game.turn - 1 });
      this.lastTurn = this.game.turn;
    }
    if (this.game.speedIdx !== this.lastSpeed) {
      this.report.events.push({ t: this.game.t, kind: 'speed', speedIdx: this.game.speedIdx });
      this.lastSpeed = this.game.speedIdx;
    }

    this.recordCalls();
    this.recordStatuses();
    this.recordAlerts();
    this.recordSnapshots();
  }
}
