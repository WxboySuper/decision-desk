import {
  BROADCAST_CREW_GRACE_MS, BROADCAST_JOBS, BROADCAST_LANE_OWNER, CONVENTION_STAGE_MS, RECAP_STAGE_MS, lanesForBroadcastOp,
  type BroadcastAcceptedOp, type BroadcastCredentials, type BroadcastCrew, type BroadcastDelta,
  type BroadcastJob, type BroadcastLane, type BroadcastLaneRevisions, type BroadcastNotice, type BroadcastOpMsg,
  type BroadcastOpResult, type BroadcastProduction, type BroadcastProgram, type BroadcastStage,
} from '../shared/broadcast';
import type { RoomOptions } from '../shared/protocol';
import { CLOSING_CARD_MS, POLL_COUNTDOWN_MS, RoomClock, type ClockOracle, type RoomClockJSON } from '../shared/broadcast-clock';
import { OBSERVER_PREROLL_MINUTES } from '../sim/engine';

const DEDUPE_LIMIT = 64;
/** Accepted program ops per night. Every client rebuilds the broadcast by replaying this log. */
export const BROADCAST_LOG_LIMIT = 4096;
export const BROADCAST_CREW_LIMIT = 5;
export const BROADCAST_VIEWER_LIMIT = 50;

interface CrewMember {
  id: string;
  name: string;
  credentialHash: string;
  absentSince: number | null;
  epoch: string;
  results: BroadcastOpResult[];
}

/** Persist with the enclosing room so authorization, revisions and retry results commit together. */
export interface StoredBroadcast {
  version: 1;
  revision: number;
  publicRevision: number;
  lanes: BroadcastLaneRevisions;
  directorId: string;
  backupDirectorId: string | null;
  clockControllerId: string | null;
  jobs: BroadcastCrew['jobs'];
  members: CrewMember[];
  inviteHashes: { crew: string; viewer: string };
  program: BroadcastProgram;
  production: BroadcastProduction;
  /** Ops live in storage chunks (see room.ts); this is how many there are. */
  logLength: number;
  clock: RoomClockJSON;
  /** When the live closing card leaves and the night resumes (after its countdown reached :00). */
  cardReleaseAt: number | null;
  /** Call holds already raised or resolved, so a repeated hold-call never re-stops the clock. */
  seenHolds: string[];
}

const NO_ORACLE: ClockOracle = { closings: () => [], nextVoteTime: () => null, nextCallTime: () => null, endT: () => null };
/** A clock oracle for one stage, or a lookup by stage. The lookup lets a `next-stage` op project the
 *  election night clock with the night oracle as soon as the stage flips. */
export type BroadcastOracleSource = ClockOracle | ((stage: BroadcastStage) => ClockOracle);
export function broadcastClock(room: StoredBroadcast, oracle: ClockOracle = NO_ORACLE): RoomClock {
  return RoomClock.fromJSON(room.clock, oracle);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
export function broadcastCredential(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}
export async function broadcastHash(credential: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(credential))));
}
export function newBroadcastMember(name: string, credentialHash: string, absentSince: number | null = null): CrewMember {
  return { id: crypto.randomUUID(), name, credentialHash, absentSince, epoch: crypto.randomUUID(), results: [] };
}
export function initialBroadcastState(options: RoomOptions, now: number): { program: BroadcastProgram; production: BroadcastProduction; clock: RoomClockJSON } {
  const { pres, sen, gov } = options.modes;
  const shot = { kind: 'chamber', view: pres ? 'president' : sen ? 'senate' : gov ? 'governors' : 'house' } as const;
  return {
    program: {
      stage: options.cycle ? 'primaries' : 'night', interlude: null,
      live: false, clock: { anchorMs: now, anchorT: -OBSERVER_PREROLL_MINUTES, playing: false, speedIdx: 3, nextCapT: null },
      picture: { kind: 'manual', shot }, resolvedShot: shot, shotTransition: null, activeOverlay: null,
      lowerThird: { spec: { kind: 'off' }, loopEpochMs: now }, banners: [],
      crawl: { spec: { kind: 'off' }, epochMs: now, headlineIds: [] },
      airedProjections: {}, activeGraphicProjections: [],
    },
    production: {
      waitingOverlays: [], playlist: { items: [], slotId: null, deadlineMs: null },
      pins: [], watchlist: [], suggestions: [], holdRules: { closings: true, major: false, all: false },
    },
    clock: new RoomClock(NO_ORACLE, { anchorMs: now, anchorT: -OBSERVER_PREROLL_MINUTES }).toJSON(),
  };
}

export async function newBroadcastRoom(options: RoomOptions, now: number): Promise<{ broadcast: StoredBroadcast; credentials: BroadcastCredentials }> {
  const credentials = {
    directorCredential: broadcastCredential(), crewInvite: broadcastCredential(), viewerInvite: broadcastCredential(),
  };
  const [directorHash, crew, viewer] = await Promise.all([
    broadcastHash(credentials.directorCredential), broadcastHash(credentials.crewInvite), broadcastHash(credentials.viewerInvite),
  ]);
  const director = newBroadcastMember('Director', directorHash, now);
  const initial = initialBroadcastState(options, now);
  return {
    credentials,
    broadcast: {
      version: 1, revision: 0, publicRevision: 0,
      lanes: { picture: 0, graphics: 0, producer: 0, desk: 0, clock: 0, crew: 0 },
      directorId: director.id, backupDirectorId: null, clockControllerId: null,
      jobs: { graphics: null, producer: null, anchor: null, desk: null },
      members: [director], inviteHashes: { crew, viewer },
      program: initial.program,
      production: initial.production,
      logLength: 0,
      clock: initial.clock,
      cardReleaseAt: null,
      seenHolds: [],
    },
  };
}
export function broadcastCrew(room: StoredBroadcast): BroadcastCrew {
  const { directorId, backupDirectorId, clockControllerId, jobs } = room;
  return {
    directorId, backupDirectorId, clockControllerId, jobs: { ...jobs },
    members: room.members.map(({ id, name, absentSince }) => ({ id, name, connected: absentSince === null })),
  };
}

export function broadcastLeaseDeadline(room: StoredBroadcast, now: number): number {
  const holders = [...Object.values(room.jobs), ...(room.backupDirectorId ? [room.directorId] : [])];
  return Math.min(Infinity, ...room.members.flatMap(({ id, absentSince }) => {
    if (absentSince === null || !holders.includes(id)) return [];
    const deadline = absentSince + BROADCAST_CREW_GRACE_MS;
    // An expired director lease may wait for an offline backup. Its next join rechecks the lease.
    return id === room.directorId && deadline <= now && room.clockControllerId !== room.directorId ? [] : [deadline];
  }));
}
function changeJob(room: StoredBroadcast, job: BroadcastJob, memberId: string | null, lanes: Set<BroadcastLane>): void {
  if (room.jobs[job] === memberId) return;
  room.jobs[job] = memberId;
  lanes.add('crew');
  if (job !== 'anchor') lanes.add(job);
}
function clockController(room: StoredBroadcast, now: number, lanes: Set<BroadcastLane>): void {
  const director = room.members.find(member => member.id === room.directorId)!;
  const backup = room.members.find(member => member.id === room.backupDirectorId);
  const controller = director.absentSince === null ? director.id
    : now >= director.absentSince + BROADCAST_CREW_GRACE_MS && backup?.absentSince === null ? backup.id : null;
  if (room.clockControllerId === controller) return;
  room.clockControllerId = controller;
  lanes.add('clock');
  lanes.add('crew');
}

export function broadcastPresence(room: StoredBroadcast, connected: Set<string>, now: number): boolean {
  let changed = false;
  for (const member of room.members) {
    const absentSince = connected.has(member.id) ? null : member.absentSince ?? now;
    if (absentSince === member.absentSince) continue;
    member.absentSince = absentSince;
    changed = true;
  }
  return changed;
}
export function drainBroadcastLeases(room: StoredBroadcast, now: number): BroadcastDelta | undefined {
  const lanes = new Set<BroadcastLane>();
  for (const job of BROADCAST_JOBS) {
    const holder = room.members.find(member => member.id === room.jobs[job]);
    if (holder && holder.absentSince !== null && now >= holder.absentSince + BROADCAST_CREW_GRACE_MS) changeJob(room, job, null, lanes);
  }
  clockController(room, now, lanes);
  if (lanes.size) return commitCrew(room, lanes, now, { crew: broadcastCrew(room) });
}

type CrewDelta = Extract<BroadcastDelta, { stream: 'crew' }>;
function commitCrew(room: StoredBroadcast, lanes: Iterable<BroadcastLane>, now: number, patch: Partial<Pick<CrewDelta, 'crew' | 'program' | 'acceptedOp' | 'broadcastOptions'>>): CrewDelta {
  for (const lane of lanes) room.lanes[lane]++;
  return {
    type: 'broadcast-delta', stream: 'crew', revision: ++room.revision,
    effectiveMs: now, t: room.program.clock.anchorT, lanes: { ...room.lanes }, ...patch,
  };
}

export function broadcastError(room: StoredBroadcast, opId: string, code: Extract<BroadcastOpResult, { type: 'broadcast-error' }>['code'], message: string): BroadcastOpResult {
  return { type: 'broadcast-error', opId, code, message, lanes: { ...room.lanes } };
}

interface OpOutcome {
  result: BroadcastOpResult;
  crewDelta?: CrewDelta;
  publicDelta?: Extract<BroadcastDelta, { stream: 'public' }>;
  revokedId?: string;
  resync?: boolean;
  changed?: boolean;
  /** A program op to append to the stored log (the caller persists it with the room). */
  logged?: BroadcastAcceptedOp;
  /** Clear the old op log chunks when a night restarts. */
  clearLog?: boolean;
  /** A visible room notice sent to every connected crew member and viewer. */
  notice?: BroadcastNotice;
}

export async function applyBroadcastOp(room: StoredBroadcast, options: NonNullable<RoomOptions['broadcast']>, member: CrewMember, msg: BroadcastOpMsg, now: number, oracle: BroadcastOracleSource = NO_ORACLE, conventionCount = 2, restartState?: ReturnType<typeof initialBroadcastState>): Promise<OpOutcome> {
  const { op, opId } = msg;
  if (msg.epoch !== member.epoch) return { result: broadcastError(room, opId, 'stale-epoch', 'Resync before sending a new action.'), resync: true };
  const retry = member.results.find(result => result.opId === opId);
  if (retry) return { result: retry };
  if (member.results.length >= DEDUPE_LIMIT) {
    member.epoch = crypto.randomUUID();
    member.results = [];
    return { result: broadcastError(room, opId, 'stale-epoch', 'Write epoch expired. Send a fresh action after resync.'), resync: true, changed: true };
  }

  const finish = (result: BroadcastOpResult, outcome?: Omit<OpOutcome, 'result'>): OpOutcome => {
    member.results.push(result);
    return { result, ...outcome, changed: true };
  };
  const reject = (code: 'forbidden' | 'conflict' | 'invalid-op', message: string) => finish(broadcastError(room, opId, code, message));
  const director = member.id === room.directorId;
  const oracleFor = (stage: BroadcastStage): ClockOracle => typeof oracle === 'function' ? oracle(stage) : oracle;
  const stageOracle = (): ClockOracle => oracleFor(room.program.stage ?? 'night');
  const roleEdit = op.kind === 'claim' || op.kind === 'release';
  const directorTake = op.kind === 'take' && op.directorTake === true;
  if (directorTake && !director) return reject('forbidden', 'Only the director can override Graphics.');
  if (op.kind === 'restart-night' && !director) return reject('forbidden', 'Only the director can restart the broadcast.');
  if ((op.kind === 'go-live' || op.kind === 'desk-mode' || op.kind === 'next-stage') && !director) return reject('forbidden', 'Only the director can change the show setup.');
  if (['convention', 'recap'].includes(room.program.stage) && op.kind !== 'next-stage' && ['go-live', 'desk-mode', 'take', 'overlay', 'dismiss-feed', 'playlist', 'playlist-jump', 'pins', 'watchlist', 'suggest', 'play', 'speed', 'hold-rules', 'skip', 'hold-call', 'desk'].includes(op.kind)) {
    return reject('conflict', 'Program actions are paused during the convention and recap.');
  }

  const lanes = new Set(lanesForBroadcastOp(op));
  // Pitches and feed dismissals have no lane: any crew member with a job may send them.
  if ((op.kind === 'suggest' && op.action === 'add') || op.kind === 'dismiss-feed') {
    if (!director && !Object.values(room.jobs).includes(member.id)) return reject('forbidden', 'Take a job before pitching or dismissing.');
  }
  for (const lane of lanes) {
    const owner = BROADCAST_LANE_OWNER[lane];
    let allowed = director;
    if (lane === 'clock') allowed = room.clockControllerId === member.id;
    else if (lane === 'crew') allowed = director || roleEdit;
    else if (owner !== 'director') allowed = room.jobs[owner] === member.id || (director && (
      room.jobs[owner] === null || ((lane === 'graphics' || lane === 'producer') && directorTake) || op.kind === 'desk-mode'
    ));
    if (!allowed) return reject('forbidden', 'Your current job cannot write this lane.');
    const base = msg.bases[lane];
    const clockCommand = lane === 'clock' && ['go-live', 'play', 'speed', 'skip', 'hold-rules', 'hold-call'].includes(op.kind);
    if (base === undefined || (base !== room.lanes[lane] && !clockCommand && !((lane === 'graphics' || lane === 'producer') && directorTake && base < room.lanes[lane]))) {
      return reject('conflict', 'This lane changed. Review the latest state before sending again.');
    }
  }

  let crew: BroadcastCrew | undefined;
  let revokedId: string | undefined;
  let program: Partial<BroadcastProgram> | undefined;
  let broadcastOptions: NonNullable<RoomOptions['broadcast']> | undefined;
  let acceptedOp: BroadcastAcceptedOp | undefined;
  let notice: BroadcastNotice | undefined;
  let clearLog = false;
  switch (op.kind) {
    case 'assign': case 'claim': case 'release': {
      const occupant = room.jobs[op.job];
      const assignee = op.kind === 'assign' ? op.memberId : op.kind === 'claim' ? member.id : null;
      if (op.kind === 'claim' && (director || occupant !== null)) return reject('conflict', 'That job is unavailable.');
      if (op.kind === 'release' && occupant !== member.id) return reject('forbidden', 'You do not hold that job.');
      if (assignee !== null && (assignee === room.directorId || !room.members.some(candidate => candidate.id === assignee && candidate.absentSince === null))) {
        return reject('invalid-op', 'Assign the job to connected crew.');
      }
      // Moving a member to another job also revokes their previous lane in the same commit.
      if (assignee !== null) for (const job of BROADCAST_JOBS) {
        if (job !== op.job && room.jobs[job] === assignee) changeJob(room, job, null, lanes);
      }
      changeJob(room, op.job, assignee, lanes);
      crew = broadcastCrew(room);
      break;
    }
    case 'backup-director':
      if (op.memberId !== null && (op.memberId === room.directorId || !room.members.some(candidate => candidate.id === op.memberId))) {
        return reject('invalid-op', 'Name another crew member as backup director.');
      }
      room.backupDirectorId = op.memberId;
      clockController(room, now, lanes);
      crew = broadcastCrew(room);
      break;
    case 'revoke-crew':
      if (op.memberId === room.directorId || !room.members.some(candidate => candidate.id === op.memberId)) return reject('invalid-op', 'Choose a crew member to remove.');
      revokedId = op.memberId;
      room.members = room.members.filter(candidate => candidate.id !== revokedId);
      for (const job of BROADCAST_JOBS) if (room.jobs[job] === revokedId) changeJob(room, job, null, lanes);
      if (room.backupDirectorId === revokedId) room.backupDirectorId = null;
      clockController(room, now, lanes);
      crew = broadcastCrew(room);
      break;
    case 'rotate-invite': {
      const hash = await broadcastHash(op.credential);
      if (Object.values(room.inviteHashes).includes(hash) || room.members.some(candidate => candidate.credentialHash === hash)) {
        return reject('invalid-op', 'Use a fresh invite credential.');
      }
      room.inviteHashes[op.connection] = hash;
      crew = broadcastCrew(room);
      break;
    }
    case 'go-live': {
      if (room.program.live) return reject('conflict', 'The show is already on air.');
      const clock = broadcastClock(room, stageOracle());
      clock.goLive(now);
      room.clock = clock.toJSON();
      room.program.live = true;
      room.program.clock = clock.toProgramClock(now);
      program = { live: true, clock: room.program.clock };
      acceptedOp = { revision: room.revision + 1, effectiveMs: now, t: room.program.clock.anchorT, memberId: member.id, opId, op };
      break;
    }
    case 'desk-mode':
      if (op.mode === 'human' && (room.program.stage ?? 'night') === 'primaries') return reject('invalid-op', 'The human decision desk is not available for the primaries yet. A crew cycle uses the AI decision desk.');
      if (room.program.live) return reject('conflict', 'The desk mode is frozen once on air.');
      options.deskMode = op.mode;
      broadcastOptions = { ...options };
      break;
    case 'restart-night': {
      if (!restartState) return reject('invalid-op', 'This room cannot restart the broadcast.');
      const fresh = restartState;
      room.program = fresh.program;
      room.production = fresh.production;
      room.clock = fresh.clock;
      room.logLength = 0;
      room.cardReleaseAt = null;
      room.seenHolds = [];
      program = fresh.program;
      notice = { type: 'broadcast-notice', kind: 'restart', effectiveMs: now, message: "The director restarted tonight's broadcast for the whole crew." };
      clearLog = true;
      break;
    }
    case 'next-stage': {
      if (room.logLength >= BROADCAST_LOG_LIMIT) return reject('invalid-op', 'The broadcast log is full.');
      if (room.program.stage === 'primaries') {
        const oracle = stageOracle();
        const clock = broadcastClock(room, oracle);
        const t = clock.targetT(now);
        const endT = oracle.endT?.() ?? null;
        if (endT === null || t < endT - 1e-9) return reject('conflict', 'The primaries are not finished yet.');
        room.program.stage = 'convention';
        room.program.interlude = { index: 0, startMs: now, durationMs: CONVENTION_STAGE_MS };
        program = { stage: room.program.stage, interlude: room.program.interlude };
        acceptedOp = { revision: room.revision + 1, effectiveMs: now, t, memberId: member.id, opId, op };
      } else if (room.program.stage === 'convention') {
        const t = room.program.clock.anchorT;
        const next = (room.program.interlude?.index ?? 0) + 1;
        if (next < conventionCount) {
          room.program.interlude = { index: next, startMs: now, durationMs: CONVENTION_STAGE_MS };
          program = { stage: 'convention', interlude: room.program.interlude };
        } else {
          room.program.stage = 'recap';
          room.program.interlude = { index: 0, startMs: now, durationMs: RECAP_STAGE_MS };
          program = { stage: 'recap', interlude: room.program.interlude };
        }
        acceptedOp = { revision: room.revision + 1, effectiveMs: now, t, memberId: member.id, opId, op };
      } else if (room.program.stage === 'recap') {
        const clock = broadcastClock(room, stageOracle());
        const t = clock.targetT(now);
        const reset = new RoomClock(oracleFor('night'), {
          ...clock.toJSON(), anchorMs: now, anchorT: -OBSERVER_PREROLL_MINUTES, playing: false, live: true,
          releasedClosings: [], holds: [], resumeIntent: false, skip: null, countdown: null,
        });
        room.clock = reset.toJSON();
        room.program.stage = 'night';
        room.program.interlude = null;
        room.program.live = true;
        room.program.clock = reset.toProgramClock(now);
        room.cardReleaseAt = null;
        room.seenHolds = [];
        program = { stage: 'night', interlude: null, live: true, clock: room.program.clock };
        acceptedOp = { revision: room.revision + 1, effectiveMs: now, t, memberId: member.id, opId, op };
      } else return reject('conflict', 'This broadcast has no stage after election night.');
      break;
    }
    default:
      if (op.kind === 'desk' && options.deskMode !== 'human') return reject('forbidden', 'This room uses the AI decision desk.');
      if ((op.kind === 'play' || op.kind === 'skip') && !room.program.live) return reject('conflict', 'Go on air before starting the clock.');
      if (room.logLength >= BROADCAST_LOG_LIMIT) return reject('invalid-op', 'The broadcast log is full.');
      {
        const clock = broadcastClock(room, stageOracle());
        // Stamp the op at the room's sim minute before it changes the clock: every client applies it there.
        const t = clock.targetT(now);
        const before = JSON.stringify(clock.toJSON());
        applyClockEffects(room, clock, op, now);
        acceptedOp = { revision: room.revision + 1, effectiveMs: now, t, memberId: member.id, opId, op };
        if (JSON.stringify(clock.toJSON()) !== before) {
          room.clock = clock.toJSON();
          room.program.clock = clock.toProgramClock(now);
          program = { clock: room.program.clock };
        }
      }
  }

  const crewDelta = commitCrew(room, lanes, now, {
    ...(crew ? { crew } : {}), ...(program ? { program } : {}),
    ...(broadcastOptions ? { broadcastOptions } : {}), ...(acceptedOp ? { acceptedOp } : {}),
  });
  if (acceptedOp) room.logLength++;
  const publicOp = acceptedOp ? { ...acceptedOp, memberId: '' } : undefined;
  const publicDelta = program || broadcastOptions || publicOp ? {
    type: 'broadcast-delta', stream: 'public', revision: ++room.publicRevision,
    effectiveMs: now, t: room.program.clock.anchorT,
    ...(program ? { program } : {}), ...(broadcastOptions ? { broadcastOptions } : {}), ...(publicOp ? { acceptedOp: publicOp } : {}),
  } as const : undefined;
  return finish({ type: 'broadcast-ack', opId, revision: room.revision }, {
    crewDelta, publicDelta, revokedId, ...(acceptedOp ? { logged: acceptedOp } : {}),
    ...(notice ? { notice } : {}), ...(clearLog ? { clearLog } : {}),
  });
}

/** What a program op does to the room clock. Graphics and feed ops only matter where they deal with a hold. */
function applyClockEffects(room: StoredBroadcast, clock: RoomClock, op: BroadcastOpMsg['op'], now: number): void {
  const resolve = (id: string) => { if (clock.toJSON().holds.some(hold => hold.id === id)) clock.resolveHold(id, now); };
  switch (op.kind) {
    case 'play': if (op.playing) clock.play(now); else clock.pause(now); return;
    case 'speed': clock.setSpeed(op.speedIdx, now); return;
    case 'hold-rules': clock.setHoldRules({ closings: op.rules.closings, calls: op.rules.all ? 'all' : op.rules.major ? 'major' : 'none' }, now); return;
    case 'skip': clock.skip(op.until, op.afterSpeedIdx, now, op.capT); return;
    case 'hold-call':
      if (room.seenHolds.includes(op.id)) return;
      room.seenHolds = [...room.seenHolds.slice(-255), op.id];
      clock.addCallHold(op.id, now);
      return;
    case 'dismiss-feed': op.ids.forEach(resolve); return;
    case 'overlay':
      if (op.action === 'hold') clock.holdCountdown(now);
      else if (op.action === 'resume') clock.resumeCountdown(now);
      else clock.cancelCountdown(now);
      return;
    case 'take':
      for (const { spec } of op.graphics?.overlays ?? []) {
        if (spec.kind === 'calls') spec.feedIds.forEach(resolve);
        else if (spec.kind === 'correction') resolve(spec.feedId);
        else if (spec.kind === 'closing' && spec.mode === 'live') {
          clock.armCountdown(spec.closeT, now + POLL_COUNTDOWN_MS, now);
          if (spec.feedId) resolve(spec.feedId);
        }
      }
      return;
    default: return;
  }
}

/** Apply due clock boundaries (holds, skip stops, the live countdown reaching :00, the closing card leaving).
 *  Returns the deltas to send when anything changed. Safe to call late: boundaries apply in order. */
export function advanceBroadcastClock(room: StoredBroadcast, oracle: ClockOracle, now: number): BroadcastDelta[] {
  if (!room.program.live) return [];
  const clock = broadcastClock(room, oracle);
  const before = JSON.stringify(clock.toJSON());
  for (const event of clock.advance(now, oracle)) {
    if (event.kind === 'countdown-zero') room.cardReleaseAt = now + CLOSING_CARD_MS;
  }
  if (room.cardReleaseAt !== null && now >= room.cardReleaseAt) {
    room.cardReleaseAt = null;
    clock.releaseAfterCard(now);
  }
  if (JSON.stringify(clock.toJSON()) === before) return [];
  room.clock = clock.toJSON();
  room.program.clock = clock.toProgramClock(now);
  const program = { clock: room.program.clock };
  return [
    commitCrew(room, ['clock'], now, { program }),
    { type: 'broadcast-delta', stream: 'public', revision: ++room.publicRevision, effectiveMs: now, t: room.program.clock.anchorT, program },
  ];
}

/** When the room next needs to wake for its clock. */
export function broadcastClockDeadline(room: StoredBroadcast, oracle: ClockOracle, now: number): number {
  if (room.program.stage === 'convention' || room.program.stage === 'recap') return room.program.interlude
    ? room.program.interlude.startMs + room.program.interlude.durationMs : Infinity;
  if (!room.program.live) return Infinity;
  const next = broadcastClock(room, oracle).nextDeadlineMs(now, oracle);
  return Math.min(next ?? Infinity, room.cardReleaseAt ?? Infinity);
}

/** Commit an interlude timeout through the same log and delta path as a director stage change. */
export function advanceBroadcastInterlude(room: StoredBroadcast, now: number, conventionCount: number): { crewDelta: CrewDelta; publicDelta: Extract<BroadcastDelta, { stream: 'public' }>; logged: BroadcastAcceptedOp } | null {
  const interlude = room.program.interlude;
  if (!interlude || now < interlude.startMs + interlude.durationMs || (room.program.stage !== 'convention' && room.program.stage !== 'recap')) return null;
  if (room.logLength >= BROADCAST_LOG_LIMIT) return null;
  if (room.program.stage === 'convention') {
    const next = interlude.index + 1;
    if (next < conventionCount) room.program.interlude = { index: next, startMs: now, durationMs: CONVENTION_STAGE_MS };
    else {
      room.program.stage = 'recap';
      room.program.interlude = { index: 0, startMs: now, durationMs: RECAP_STAGE_MS };
    }
  } else return null; // Recap waits for the director.
  const acceptedOp: BroadcastAcceptedOp = {
    revision: room.revision + 1, effectiveMs: now, t: room.program.clock.anchorT,
    memberId: 'system', opId: `stage-${room.revision + 1}`, op: { kind: 'next-stage' },
  };
  const program = { stage: room.program.stage, interlude: room.program.interlude };
  const crewDelta = commitCrew(room, ['clock'], now, { program, acceptedOp });
  room.logLength++;
  const publicDelta = {
    type: 'broadcast-delta', stream: 'public', revision: ++room.publicRevision,
    effectiveMs: now, t: room.program.clock.anchorT, program,
    acceptedOp: { ...acceptedOp, memberId: '' },
  } as const;
  return { crewDelta, publicDelta, logged: acceptedOp };
}
