import { DurableObject } from 'cloudflare:workers';
import {
  DEFAULT_ROOM_OPTIONS,
  canJoinRoom,
  generationForRoom,
  houseGeographyForRoom,
  readPrimaryOptions,
  readCycleOptions,
  readBroadcastOptions,
  MAX_PLAYERS,
  MP_PROTOCOL_VERSION,
  type ClientMsg,
  type PlayerInfo,
  type RoomOptions,
  type ServerMsg,
  type StagedCall,
  type TurnResolution,
  type TurnReportProgress,
} from '../shared/protocol';
import type { Env } from './index';
import type { BroadcastConnection, BroadcastDelta, BroadcastSnapshot, BroadcastStage } from '../shared/broadcast';
import {
  advanceBroadcastClock, advanceBroadcastInterlude, applyBroadcastOp, broadcastClockDeadline, broadcastCredential, broadcastCrew, broadcastError, broadcastHash,
  broadcastLeaseDeadline, broadcastPresence, drainBroadcastLeases, initialBroadcastState, newBroadcastMember, newBroadcastRoom,
  BROADCAST_CREW_LIMIT, BROADCAST_VIEWER_LIMIT, type StoredBroadcast,
} from './broadcast-room';
import { broadcastToken, isBroadcastOpId, validBroadcastOp } from './broadcast-validation';
import type { BroadcastAcceptedOp, BroadcastNotice } from '../shared/broadcast';
import { FAST_FORWARD_SPEED, POLLS_COUNTDOWN_MINUTES, PRIMARY_DEAD_TIME_SPEED, PRIMARY_FAST_FORWARD_SPEED, type ClockOracle } from '../shared/broadcast-clock';
import { broadcastScenario, primaryNightClosings, type BroadcastScenarioCache } from '../shared/broadcast-scenario';

const BROADCAST_LOG_CHUNK = 256;
const BROADCAST_LOG_PAGE = 200;
const logKey = (chunk: number) => `bcast-log:${chunk}`;

/** The clock needs the stage's poll closings and vote batches. Both are fixed by the stage scenario, so build
 *  it once. Election night stops at each closing. Primaries stop at each primary night opening, the same
 *  minutes `nextNightStop` holds at solo (see primaryNightClosings). */
function broadcastOracle(options: RoomOptions, stage: BroadcastStage = 'night', cache?: BroadcastScenarioCache): ClockOracle {
  const scenario = broadcastScenario(options, stage, cache);
  const primaries = stage === 'primaries';
  const contests = primaries
    ? scenario.contests.filter(contest => contest.primary)
    : scenario.contests.filter(contest => !contest.primary);
  const closings = primaries
    ? [...new Set(primaryNightClosings(scenario))].sort((a, b) => a - b)
    : [...new Set(contests.map(contest => contest.closeT))].sort((a, b) => a - b);
  const votes = [...new Set(contests.flatMap(contest => contest.units.flatMap(unit => unit.batches.map(batch => batch.t))))].sort((a, b) => a - b);
  const closes = [...new Set(contests.map(contest => contest.closeT))];
  const boundaries = primaries
    ? [...new Set([
      ...votes, ...closes, ...closes.map(closeT => closeT - POLLS_COUNTDOWN_MINUTES),
      ...closings.map(closeT => closeT - POLLS_COUNTDOWN_MINUTES),
    ])].sort((a, b) => a - b)
    : [];
  const crossesBoundary = (fromT: number, capT: number) => {
    let lo = 0, hi = boundaries.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (boundaries[mid]! <= fromT + 1e-9) lo = mid + 1; else hi = mid; }
    return lo < boundaries.length && boundaries[lo]! < capT - 1e-9;
  };
  return {
    fastForwardSpeed: primaries ? PRIMARY_FAST_FORWARD_SPEED : FAST_FORWARD_SPEED,
    ...(primaries ? { fastForwardSpeedFor: (fromT: number, capT: number) => crossesBoundary(fromT, capT) ? PRIMARY_FAST_FORWARD_SPEED : PRIMARY_DEAD_TIME_SPEED } : {}),
    closings: () => closings,
    nextVoteTime: after => {
      let lo = 0, hi = votes.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (votes[mid] <= after + 1e-9) lo = mid + 1; else hi = mid; }
      return votes[lo] ?? null;
    },
    nextCallTime: () => null,
    endT: () => votes[votes.length - 1] ?? null,
  };
}
import { HOLD_TIMEOUT_MS, WatchClock, type WatchClockJSON } from './watch-clock';
import { WATCH_CYCLE_END_MINUTES, type WatchClientMsg } from '../shared/watch';

const STATE_KEY = 'room-state';
const IDLE_MS = 24 * 60 * 60 * 1000;
/**
 * How long a turn waits for a player who dropped off before it goes ahead without them. Long enough for a page refresh,
 * a deploy or a network blip; short enough that someone who left for good cannot stall everyone else.
 */
const ABSENT_GRACE_MS = 90 * 1000;
const MAX_SPECTATORS = 50;
const TURN_MINUTES = [1, 2, 5, 10];
const TURN_SECONDS = [0, 30, 60, 90, 120, 180];
const ASSISTS = ['rookie', 'analyst', 'veteran'];
type CallMap = Record<string, StagedCall[]>;

interface StoredRoom {
  code: string;
  options: RoomOptions;
  players: Array<{ id: string; name: string; host: boolean; resumeTokenHash?: string }>;
  spectators?: Array<{ id: string; name: string; resumeTokenHash?: string }>;
  started: boolean;
  turn: number;
  submissions: CallMap;
  skipVotes?: Record<string, boolean>;
  skipCalledVotes?: Record<string, boolean>;
  history: TurnResolution[];
  deadline: number | null;
  /** Persisted between-turn barrier; absent on rooms created before shared reports. */
  report?: TurnReportProgress | null;
  lastActivity: number;
  /** when each currently-absent player was first seen gone (playerId -> epoch ms) */
  absentSince?: Record<string, number>;
  /** a resolved-turn check is due at this time (the grace period of an absent player ends) */
  graceUntil?: number | null;
  watchClock?: WatchClockJSON;
  broadcast?: StoredBroadcast;
}

interface SocketAttachment {
  playerId: string;
  spectator?: boolean;
  protocolVersion?: number;
  broadcast?: BroadcastConnection;
  rejected?: boolean;
}

export class Room extends DurableObject<Env> {
  private state: DurableObjectState;
  /** Sockets whose close event is being handled: they may still report readyState OPEN, but they are gone. */
  private closing = new Set<WebSocket>();
  private lastPingAt = 0;
  private roomOptions: RoomOptions | null = null;
  private mutations: Promise<unknown> = Promise.resolve();
  private broadcastLimits = new WeakMap<WebSocket, { tokens: number; at: number; resyncAt: number }>();
  private oracles = new Map<string, ClockOracle>();
  private scenarioCache: BroadcastScenarioCache = {};
  private broadcastOracleFor(room: StoredRoom, stage: BroadcastStage = room.broadcast?.program.stage ?? (room.options.cycle ? 'primaries' : 'night')): ClockOracle {
    // Convention and recap are over the primary season; reuse that oracle instead of rebuilding it per stage.
    const sourceStage: BroadcastStage = stage === 'convention' || stage === 'recap' ? 'primaries' : stage;
    const key = `${room.options.seed}:${sourceStage}`;
    let oracle = this.oracles.get(key);
    if (!oracle) {
      oracle = broadcastOracle(room.options, sourceStage, this.scenarioCache);
      this.oracles.set(key, oracle);
    }
    return oracle;
  }
  /** Apply due clock boundaries before anything else reads or changes the room. */
  private drainBroadcastClock(room: StoredRoom, now: number): boolean {
    if (!room.broadcast!.program.live) return false;
    const deltas = advanceBroadcastClock(room.broadcast!, this.broadcastOracleFor(room), now);
    for (const delta of deltas) this.sendBroadcastDelta(delta);
    return deltas.length > 0;
  }
  private async appendBroadcastLog(op: BroadcastAcceptedOp, index: number): Promise<void> {
    const key = logKey(Math.floor(index / BROADCAST_LOG_CHUNK));
    const chunk = await this.state.storage.get<BroadcastAcceptedOp[]>(key) ?? [];
    chunk.push(op);
    await this.state.storage.put(key, chunk);
  }
  /** The whole log, in order, after a snapshot: a joining browser replays it to rebuild the broadcast. */
  private async sendBroadcastLog(room: StoredRoom, socket: WebSocket): Promise<void> {
    const length = room.broadcast!.logLength;
    const viewer = this.broadcastConnection(socket) === 'viewer';
    const chunkCount = Math.ceil(length / BROADCAST_LOG_CHUNK);
    const keys = Array.from({ length: chunkCount }, (_, chunk) => logKey(chunk));
    const chunks = keys.length ? await this.state.storage.get<BroadcastAcceptedOp[]>(keys) : null;
    const ops: BroadcastAcceptedOp[] = [];
    if (chunks) {
      for (const key of keys) {
        const entries = chunks.get(key);
        if (entries?.length) ops.push(...entries);
      }
    }
    const list = viewer ? ops.map(op => ({ ...op, memberId: '' })) : ops;
    if (!list.length) return this.send(socket, { type: 'broadcast-log', fromIndex: 0, ops: [], done: true });
    for (let from = 0; from < list.length; from += BROADCAST_LOG_PAGE) {
      this.send(socket, { type: 'broadcast-log', fromIndex: from, ops: list.slice(from, from + BROADCAST_LOG_PAGE), done: from + BROADCAST_LOG_PAGE >= list.length });
    }
  }

  /** Storage and Web Crypto await I/O, so joins, writes and alarms must share one mutation queue. */
  private mutate<T>(apply: () => Promise<T>): Promise<T> {
    const result = this.mutations.then(apply);
    this.mutations = result.catch(() => {});
    return result;
  }

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/__create' && request.method === 'POST') {
      return this.mutate(() => this.create(request));
    }

    return this.open(request, url);
  }

  private async create(request: Request): Promise<Response> {
    if (await this.readState()) return Response.json({ error: 'Room already exists' }, { status: 409 });
    let body: { options?: RoomOptions; code?: string } = {};
    try {
      body = await request.json() as { options?: RoomOptions; code?: string };
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const options = this.normalizeOptions(body.options ?? DEFAULT_ROOM_OPTIONS(this.newSeed()));
    if (!options) return Response.json({ error: 'Invalid room options' }, { status: 400 });
    const broadcast = options.broadcast ? await newBroadcastRoom(options, Date.now()) : undefined;
    await this.writeState({
      ...(broadcast ? { broadcast: broadcast.broadcast } : {}),
      code: body.code ?? '',
      options,
      players: [],
      started: false,
      turn: 0,
      submissions: {},
      skipVotes: {},
      skipCalledVotes: {},
      history: [],
      deadline: null,
      report: null,
      lastActivity: Date.now(),
    });
    return Response.json(broadcast?.credentials ?? { ok: true }, { status: 201 });
  }

  private async open(request: Request, url: URL): Promise<Response> {
    if (url.pathname === '/__status' && request.method === 'GET') {
      const room = await this.readState();
      if (!room) return Response.json({ exists: false, started: false, players: 0 }, { status: 404 });
      if (room.broadcast) return Response.json({ exists: true, kind: 'broadcast', started: room.broadcast.program.live, players: room.broadcast.members.length });
      return Response.json({ exists: true, started: room.started, players: room.players.length });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 });
    }
    const room = await this.readState();
    if (!room) return Response.json({ error: 'Room not found' }, { status: 404 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    // Validation and player assignment happen in the hibernation callback after the socket opens.
    server.serializeAttachment({ playerId: '' } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
    const bytes = new TextEncoder().encode(raw).byteLength;
    if (bytes > 64 * 1024) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw) as ClientMsg;
    } catch {
      this.send(socket, { type: 'error', message: 'Invalid JSON message' });
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this.send(socket, { type: 'error', message: 'Invalid message' });
      return;
    }
    if (msg.type === 'ping' && this.isRejected(socket)) return;
    if (msg.type === 'ping') {
      const broadcastConnection = this.broadcastConnection(socket);
      const protocol = this.protocolVersionFor(socket);
      if (broadcastConnection) {
        if (bytes <= 8 * 1024) {
          if (socket.readyState !== 1 || this.closing.has(socket)) return;
          if (this.roomOptions ? canJoinRoom(this.roomOptions, protocol) : protocol === MP_PROTOCOL_VERSION) {
            const now = Date.now();
            this.lastPingAt = Math.max(this.lastPingAt, now);
            const clientMs = (msg as unknown as { clientMs?: unknown }).clientMs;
            this.send(socket, { type: 'pong', serverMs: now, ...(typeof clientMs === 'number' ? { clientMs } : {}) });
            return;
          }
        }
      } else if (this.playerIdFor(socket)) {
        if (socket.readyState !== 1 || this.closing.has(socket)) return;
        const canFastPath = this.isSpectator(socket)
          || (this.roomOptions
            ? !((this.roomOptions.primary || this.roomOptions.cycle || this.roomOptions.tooCloseProjections || generationForRoom(this.roomOptions) >= 3 || houseGeographyForRoom(this.roomOptions) >= 2) && !canJoinRoom(this.roomOptions, protocol))
            : protocol === MP_PROTOCOL_VERSION);
        if (canFastPath) {
          this.lastPingAt = Math.max(this.lastPingAt, Date.now());
          this.send(socket, { type: 'pong' });
          return;
        }
      }
    }
    await this.mutate(() => this.handleMessage(socket, msg, bytes));
  }

  private async handleMessage(socket: WebSocket, msg: ClientMsg, bytes: number): Promise<void> {
    const room = await this.readState();
    if (!room) return this.send(socket, { type: 'error', message: 'Room not found' });
    if (room.broadcast && room.options.broadcast) {
      if (bytes > 8 * 1024) return this.send(socket, { type: 'error', message: 'Broadcast requests are limited to 8 KiB.' });
      return this.handleBroadcastMessage(room, socket, msg);
    }
    if (msg.type === 'join') {
      if (msg.broadcast !== undefined) return this.send(socket, { type: 'error', message: 'This room has no broadcast.' });
      return this.join(room, socket, msg);
    }
    const playerId = this.playerIdFor(socket);
    if (this.isSpectator(socket)) {
      return this.send(socket, { type: 'error', message: 'Spectators cannot send room actions.' });
    }
    const player = room.players.find(item => item.id === playerId);
    if (!player) return this.send(socket, { type: 'error', message: 'Join the room first' });
    // Hibernating sockets can survive a code update without joining again. Clients
    // below a room's simulator protocol must refresh before they can advance it.
    if ((room.options.primary || room.options.cycle || room.options.tooCloseProjections || generationForRoom(room.options) >= 3 || houseGeographyForRoom(room.options) >= 2) && !canJoinRoom(room.options, this.protocolVersionFor(socket))) {
      return this.send(socket, { type: 'error', message: 'This room uses a newer simulator. Refresh the page to update before joining.', fatal: true });
    }
    if (msg.type === 'ping') {
      this.lastPingAt = Math.max(this.lastPingAt, Date.now());
      this.send(socket, { type: 'pong' });
      return;
    }

    if (room.options.watch) {
      if (msg.type === 'submit' || msg.type === 'advance-vote' || msg.type === 'report-ready') {
        return this.send(socket, { type: 'error', message: 'This is an Observer watch party. Turn submissions and room controls are unavailable.' });
      }
      if (msg.type.startsWith('watch-')) {
        if (!room.started || !room.watchClock) return this.send(socket, { type: 'error', message: 'This Observer watch party has not started yet.' });
        const clock = this.watchClockFor(room);
        const now = Date.now();
        this.syncWatchConnections(clock, room, now);
        if ((msg.type === 'watch-hold' || msg.type === 'watch-release' || msg.type === 'watch-ready') && (!Number.isFinite(msg.t) || msg.t < 0)) {
          return this.send(socket, { type: 'error', message: 'Watch time must be a non-negative number.' });
        }
        if (msg.type === 'watch-play' && typeof msg.playing !== 'boolean') {
          return this.send(socket, { type: 'error', message: 'Watch play state must be true or false.' });
        }
        if (msg.type === 'watch-hold') clock.hold(player.id, msg.t, now);
        else if (msg.type === 'watch-release') clock.release(player.id, now);
        else if (msg.type === 'watch-ready') {
          this.send(socket, { type: 'watch-state', state: clock.snapshot(now) });
          room.watchClock = clock.toJSON();
          await this.persistAndAlarm(room);
          return;
        } else clock.command(player.id, msg as WatchClientMsg, now, player.host);
        const state = clock.snapshot(now);
        room.watchClock = clock.toJSON();
        await this.markActive(room);
        await this.persistAndAlarm(room);
        this.broadcast({ type: 'watch-state', state });
        return;
      }
    } else if (msg.type.startsWith('watch-')) {
      return this.send(socket, { type: 'error', message: 'Watch controls are only available in Observer watch parties.' });
    }

    if (msg.type === 'options') {
      if (room.started) return this.send(socket, { type: 'error', message: 'Room already started' });
      if (!player.host) return this.send(socket, { type: 'error', message: 'Only the host can change options' });
      const options = this.normalizeOptions(msg.options, generationForRoom(room.options), room.options.collectiveReports === true, room.options.tooCloseProjections === true, houseGeographyForRoom(room.options), room.options.difficulty ?? 'normal');
      if (!options) return this.send(socket, { type: 'error', message: 'Invalid room options' });
      if (options.broadcast) return this.send(socket, { type: 'error', message: 'A room kind cannot change. Create a new room instead.' });
      if (generationForRoom(options) !== generationForRoom(room.options)) return this.send(socket, { type: 'error', message: 'A room’s simulation version cannot change. Create a new room instead.' });
      if (JSON.stringify(options.cycle ?? null) !== JSON.stringify(room.options.cycle ?? null)) return this.send(socket, { type: 'error', message: 'A room’s cycle settings cannot change. Create a new room instead.' });
      if (houseGeographyForRoom(options) !== houseGeographyForRoom(room.options)) return this.send(socket, { type: 'error', message: 'A room’s House geography cannot change. Create a new room instead.' });
      if (!!options.collectiveReports !== !!room.options.collectiveReports) return this.send(socket, { type: 'error', message: 'A room’s shared report mode cannot change. Create a new room instead.' });
      if (!!options.tooCloseProjections !== !!room.options.tooCloseProjections) return this.send(socket, { type: 'error', message: 'A room’s projection options cannot change. Create a new room instead.' });
      if ((options.primary || options.cycle || options.modes.gov || options.tooCloseProjections || houseGeographyForRoom(options) >= 2) && this.state.getWebSockets().some(peer => peer.readyState === 1 && this.playerIdFor(peer) && !canJoinRoom(options, this.protocolVersionFor(peer)))) {
        return this.send(socket, { type: 'error', message: 'Everyone in the room must refresh to the latest simulator before enabling this election format.' });
      }
      room.options = options;
      await this.markActive(room);
      await this.broadcastLobby(room);
      return;
    }
    if (msg.type === 'start') {
      if (room.started) return this.send(socket, { type: 'error', message: 'Room already started' });
      if (!player.host) return this.send(socket, { type: 'error', message: 'Only the host can start' });
      if (room.players.length < 2) return this.send(socket, { type: 'error', message: 'At least two players are required' });
      if ((room.options.primary || room.options.cycle || room.options.modes.gov || room.options.tooCloseProjections || houseGeographyForRoom(room.options) >= 2) && this.state.getWebSockets().some(peer => peer.readyState === 1 && this.playerIdFor(peer) && !canJoinRoom(room.options, this.protocolVersionFor(peer)))) {
        return this.send(socket, { type: 'error', message: 'Everyone in the room must refresh before starting this election format.' });
      }
      room.started = true;
      if (room.options.watch) {
        const clock = new WatchClock(0, 3, false, room.options.cycle ? WATCH_CYCLE_END_MINUTES : undefined);
        const now = Date.now();
        this.syncWatchConnections(clock, room, now);
        // Register the host before viewers can cast majority votes.
        clock.setHost(player.id);
        room.watchClock = clock.toJSON();
      }
      room.turn = 1;
      room.submissions = {};
      room.report = null;
      room.skipVotes = {};
      room.skipCalledVotes = {};
      room.deadline = room.options.watch ? null : this.deadlineFor(room.options);
      await this.markActive(room);
      await this.persistAndAlarm(room);
      const started: ServerMsg = { type: 'started', options: room.options, players: this.playerInfos(room), ...(room.spectators?.length ? { spectators: room.spectators.length } : {}) };
      this.broadcast(started);
      this.broadcastProgress(room);
      if (room.options.watch) this.broadcastWatchState(room);
      return;
    }
    if (msg.type === 'submit') {
      if (!room.started) return this.send(socket, { type: 'error', message: 'Room has not started' });
      if (room.report) return this.send(socket, { type: 'error', message: 'Finish the shared call report before submitting the next turn' });
      if (!Number.isInteger(msg.turn) || msg.turn !== room.turn) return this.send(socket, { type: 'error', message: 'Submission is for the wrong turn' });
      if (Object.prototype.hasOwnProperty.call(room.submissions, player.id)) return this.send(socket, { type: 'error', message: 'Submission already locked in' });
      const calls = this.validateCalls(msg.calls, room.options.tooCloseProjections === true && !room.options.primary);
      if (!calls) return this.send(socket, { type: 'error', message: 'Invalid calls' });
      room.submissions[player.id] = calls;
      (room.skipVotes ??= {})[player.id] = msg.skipToNextVote === true;
      (room.skipCalledVotes ??= {})[player.id] = msg.skipCalledRaces === true;
      await this.markActive(room);
      await this.persistAndAlarm(room);
      this.broadcastProgress(room);
      await this.resolveIfReady(room);
      return;
    }
    if (msg.type === 'advance-vote') {
      if (!room.started) return this.send(socket, { type: 'error', message: 'Room has not started' });
      if (room.report) return this.send(socket, { type: 'error', message: 'Finish the shared call report before changing your vote' });
      if (!Number.isInteger(msg.turn) || msg.turn !== room.turn) return this.send(socket, { type: 'error', message: 'Vote is for the wrong turn' });
      if (!Object.prototype.hasOwnProperty.call(room.submissions, player.id)) return this.send(socket, { type: 'error', message: 'Lock in your calls before changing your vote' });
      (room.skipVotes ??= {})[player.id] = msg.skipToNextVote === true;
      (room.skipCalledVotes ??= {})[player.id] = msg.skipCalledRaces === true;
      await this.markActive(room);
      await this.persistAndAlarm(room);
      this.broadcastProgress(room);
      return;
    }
    if (msg.type === 'report-ready') {
      if (!room.started || !room.options.collectiveReports) return this.send(socket, { type: 'error', message: 'This room has no shared report to finish' });
      if (!Number.isInteger(msg.turn)) return this.send(socket, { type: 'error', message: 'Report acknowledgment is for the wrong turn' });
      if (!room.report) {
        // A repeated acknowledgment after release is harmless; it must never affect a later turn.
        if (msg.turn === room.turn - 1) return this.send(socket, this.progressMessage(room));
        return this.send(socket, { type: 'error', message: 'Report acknowledgment is for the wrong turn' });
      }
      if (msg.turn !== room.report.turn) return this.send(socket, { type: 'error', message: 'Report acknowledgment is for the wrong turn' });
      if (!room.report.ready.includes(player.id)) room.report.ready.push(player.id);
      await this.markActive(room);
      await this.persistAndAlarm(room);
      this.broadcastProgress(room);
      await this.releaseReportIfReady(room);
      return;
    }
    this.send(socket, { type: 'error', message: 'Unknown message type' });
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    await this.mutate(async () => {
      this.closing.add(socket);
      try {
        await this.handleClose();
      } finally {
        this.closing.delete(socket);
      }
    });
  }

  private async handleClose(): Promise<void> {
    const room = await this.readState();
    if (!room) return;
    if (room.broadcast) return this.refreshBroadcastPresence(room, Date.now(), true);
    await this.markActive(room);
    if (room.started) {
      const here = new Set(this.connectedIds(room));
      const now = Date.now();
      room.absentSince ??= {};
      for (const p of room.players) if (!here.has(p.id) && room.absentSince[p.id] === undefined) room.absentSince[p.id] = now;
      if (room.options.watch && room.watchClock) {
        const clock = this.watchClockFor(room);
        this.syncWatchConnections(clock, room, now);
        room.watchClock = clock.toJSON();
        this.broadcast({ type: 'watch-state', state: clock.snapshot(now) });
      }
      await this.persistAndAlarm(room);
      this.broadcastPresence(room); // everyone else now sees this player as offline
      this.broadcastProgress(room);
      await this.resolveIfReady(room);
    } else {
      await this.broadcastLobby(room);
    }
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket);
  }

  async alarm(): Promise<void> {
    await this.mutate(() => this.handleAlarm());
  }

  private async handleAlarm(): Promise<void> {
    const room = await this.readState();
    if (!room) return;
    const now = Date.now();
    const hasOpenSockets = this.state.getWebSockets().some(socket => socket.readyState === 1 && !this.closing.has(socket));
    const effectiveActivity = Math.max(room.lastActivity, this.lastPingAt, hasOpenSockets ? now : 0);
    if (now >= effectiveActivity + IDLE_MS) {
      for (const socket of this.state.getWebSockets()) socket.close(1001, 'Room expired');
      await this.state.storage.deleteAll();
      return;
    }
    if (now >= room.lastActivity + IDLE_MS) {
      room.lastActivity = effectiveActivity;
      await this.persistAndAlarm(room);
    }
    if (room.broadcast) {
      const stageAdvance = advanceBroadcastInterlude(room.broadcast, now, room.options.cycle?.parties.length ?? 0);
      if (stageAdvance) {
        await this.appendBroadcastLog(stageAdvance.logged, room.broadcast.logLength - 1);
        await this.persistAndAlarm(room);
        this.sendBroadcastDelta(stageAdvance.crewDelta);
        this.sendBroadcastDelta(stageAdvance.publicDelta);
      }
      if (this.drainBroadcastClock(room, now)) await this.persistAndAlarm(room);
      await this.refreshBroadcastPresence(room, now);
      return this.scheduleAlarm(room);
    }
    if (room.started && room.options.watch && room.watchClock) {
      this.broadcastWatchState(room);
      await this.persistAndAlarm(room);
      return;
    }
    if (room.started && room.report) {
      await this.releaseReportIfReady(room);
      return;
    }
    if (room.started && room.deadline !== null && now >= room.deadline) {
      await this.resolve(room);
      return;
    }
    if (room.started && room.graceUntil && now >= room.graceUntil) {
      room.graceUntil = null;
      await this.resolveIfReady(room); // resolves now unless the absent player came back and still has to lock in
      return;
    }
    await this.scheduleAlarm(room);
  }

  private broadcastConnection(socket: WebSocket): BroadcastConnection | undefined {
    try {
      return (socket.deserializeAttachment() as SocketAttachment | null)?.broadcast;
    } catch {
      return undefined;
    }
  }

  private activeBroadcastSockets(connection: BroadcastConnection): WebSocket[] {
    return this.state.getWebSockets().filter(socket =>
      socket.readyState === 1 && !this.closing.has(socket) && this.broadcastConnection(socket) === connection);
  }

  private sendBroadcastDelta(delta: BroadcastDelta): void {
    for (const peer of this.activeBroadcastSockets(delta.stream === 'crew' ? 'crew' : 'viewer')) this.send(peer, delta);
  }

  private async sendBroadcastSnapshot(room: StoredRoom, socket: WebSocket, now: number): Promise<void> {
    this.sendBroadcastSnapshotOnly(room, socket, now);
    await this.sendBroadcastLog(room, socket);
  }

  private sendBroadcastSnapshotOnly(room: StoredRoom, socket: WebSocket, now: number): void {
    const broadcast = room.broadcast!;
    const options = { ...room.options, broadcast: room.options.broadcast! };
    // Stamp the clock beacon at send time: awaits between starting an op and sending its snapshot
    // can be long, and a stale serverMs would freeze the client's playout clock (#177).
    const base = { type: 'broadcast-snapshot', options, program: broadcast.program, serverMs: Date.now() } as const;
    if (this.broadcastConnection(socket) === 'viewer') {
      this.send(socket, { ...base, stream: 'public', revision: broadcast.publicRevision });
      return;
    }
    const member = broadcast.members.find(candidate => candidate.id === this.playerIdFor(socket));
    if (!member) return;
    const snapshot: BroadcastSnapshot = {
      ...base, stream: 'crew', revision: broadcast.revision, writeEpoch: member.epoch, lanes: broadcast.lanes,
      crew: broadcastCrew(broadcast), production: broadcast.production,
      history: { desk: [], feed: [], nextCursor: null },
    };
    this.send(socket, snapshot);
  }

  private sendBroadcastNotice(notice: BroadcastNotice): void {
    for (const peer of [...this.activeBroadcastSockets('crew'), ...this.activeBroadcastSockets('viewer')]) this.send(peer, notice);
  }

  private async refreshBroadcastPresence(room: StoredRoom, now = Date.now(), touch = false): Promise<void> {
    const broadcast = room.broadcast!;
    const connected = new Set(this.activeBroadcastSockets('crew').map(socket => this.playerIdFor(socket)));
    const changed = broadcastPresence(broadcast, connected, now);
    const delta = drainBroadcastLeases(broadcast, now);
    const activity = touch ? Math.max(room.lastActivity, this.lastPingAt, now) : Math.max(room.lastActivity, this.lastPingAt);
    const activityChanged = activity > room.lastActivity;
    if (activityChanged) room.lastActivity = activity;
    if (!changed && !delta && !activityChanged) return;
    await this.persistAndAlarm(room);
    if (delta) this.sendBroadcastDelta(delta);
    else if (changed) this.sendBroadcastPresence(broadcast);
  }

  private sendBroadcastPresence(broadcast: StoredBroadcast): void {
    const crew = broadcastCrew(broadcast);
    for (const peer of this.activeBroadcastSockets('crew')) this.send(peer, { type: 'broadcast-presence', crew });
  }

  private async joinBroadcast(room: StoredRoom, socket: WebSocket, msg: Extract<ClientMsg, { type: 'join' }>): Promise<void> {
    const broadcast = room.broadcast!;
    if (this.broadcastConnection(socket)) return this.send(socket, { type: 'error', message: 'This socket already joined the broadcast.' });
    const access = msg.broadcast;
    const credential = access?.credential;
    const codeCredential = typeof credential === 'string' && credential.trim().toUpperCase() === room.code;
    const tokenCredential = broadcastToken(credential);
    if (!access || msg.spectate || (access.connection !== 'viewer' && access.connection !== 'crew')
      || (!tokenCredential && !(access.connection === 'crew' && codeCredential))) {
      return this.send(socket, { type: 'error', message: 'Join with a valid broadcast credential.' });
    }
    const hash = await broadcastHash(credential as string);
    const now = Date.now();
    await this.refreshBroadcastPresence(room, now);
    if (access.connection === 'viewer') {
      if (hash !== broadcast.inviteHashes.viewer) return this.send(socket, { type: 'error', message: 'Invalid viewer credential.' });
      if (this.activeBroadcastSockets('viewer').length >= BROADCAST_VIEWER_LIMIT) return this.send(socket, { type: 'error', message: 'Broadcast viewer limit reached.' });
      room.lastActivity = now;
      await this.persistAndAlarm(room);
      socket.serializeAttachment({ playerId: '', broadcast: 'viewer', protocolVersion: msg.protocolVersion } satisfies SocketAttachment);
      this.send(socket, { type: 'broadcast-welcome', connection: 'viewer' });
      await this.sendBroadcastSnapshot(room, socket, now);
      return;
    }

    let member = broadcast.members.find(candidate => candidate.credentialHash === hash);
    let resumeCredential: string | undefined;
    if (!member) {
      if (hash !== broadcast.inviteHashes.crew && !codeCredential) return this.send(socket, { type: 'error', message: 'Invalid crew credential.' });
      const name = this.cleanName(msg.name);
      if (!name) return this.send(socket, { type: 'error', message: 'Name must be 1 to 20 characters.' });
      // A member who lost their resume credential (reload, reopened tab, cleared storage) keeps their seat and job.
      // Only an absent non-director member is reclaimed, so a connected seat is never taken over.
      const returning = broadcast.members.find(candidate =>
        candidate.id !== broadcast.directorId && candidate.absentSince !== null
        && candidate.name.toLowerCase() === name.toLowerCase());
      if (!returning && broadcast.members.length >= BROADCAST_CREW_LIMIT) return this.send(socket, { type: 'error', message: 'Broadcast crew is full.' });
      resumeCredential = broadcastCredential();
      const resumeHash = await broadcastHash(resumeCredential);
      if (returning) {
        returning.name = name;
        returning.credentialHash = resumeHash;
        member = returning;
      } else {
        member = newBroadcastMember(name, resumeHash);
        broadcast.members.push(member);
      }
    } else if (member.id === broadcast.directorId && this.cleanName(msg.name)) {
      member.name = this.cleanName(msg.name)!;
    }

    member.absentSince = null;
    const delta = drainBroadcastLeases(broadcast, now);
    room.lastActivity = now;
    await this.persistAndAlarm(room);
    for (const peer of this.activeBroadcastSockets('crew')) {
      if (peer !== socket && this.playerIdFor(peer) === member.id) peer.close(1012, 'Reconnected elsewhere');
    }
    // Existing peers consume the handoff revision. The joining peer starts from the resulting snapshot.
    if (delta) this.sendBroadcastDelta(delta);
    socket.serializeAttachment({ playerId: member.id, broadcast: 'crew', protocolVersion: msg.protocolVersion } satisfies SocketAttachment);
    this.send(socket, { type: 'broadcast-welcome', connection: 'crew', you: member.id, ...(resumeCredential ? { resumeCredential } : {}) });
    await this.sendBroadcastSnapshot(room, socket, now);
    this.sendBroadcastPresence(broadcast);
  }

  private async handleBroadcastMessage(room: StoredRoom, socket: WebSocket, msg: ClientMsg): Promise<void> {
    const broadcast = room.broadcast!;
    const connection = this.broadcastConnection(socket);
    const protocol = msg.type === 'join' ? msg.protocolVersion : this.protocolVersionFor(socket);
    if (msg.type !== 'join' && !connection) return this.send(socket, { type: 'error', message: 'Join the broadcast first.' });
    if (!canJoinRoom(room.options, protocol)) {
      return this.send(socket, { type: 'error', message: 'This broadcast requires a newer simulator. Refresh the page to update.', fatal: true });
    }
    if (msg.type === 'join') return this.joinBroadcast(room, socket, msg);
    if (socket.readyState !== 1 || this.closing.has(socket)) return;
    const member = connection === 'crew' ? broadcast.members.find(candidate => candidate.id === this.playerIdFor(socket)) : undefined;
    if (connection === 'crew' && !member) return this.send(socket, { type: 'error', message: 'Broadcast membership ended.', fatal: true });

    const now = Date.now();
    let limits = this.broadcastLimits.get(socket);
    if (!limits) {
      limits = { tokens: 20, at: now, resyncAt: -Infinity };
      this.broadcastLimits.set(socket, limits);
    }
    if (msg.type === 'broadcast-resync') {
      if (now - limits.resyncAt < 1000) return;
      limits.resyncAt = now;
      await this.refreshBroadcastPresence(room, now);
      if (this.drainBroadcastClock(room, now)) await this.persistAndAlarm(room);
      return this.sendBroadcastSnapshot(room, socket, now);
    }
    if (msg.type === 'ping') {
      this.lastPingAt = Math.max(this.lastPingAt, now);
      const clientMs = (msg as unknown as { clientMs?: unknown }).clientMs;
      return this.send(socket, { type: 'pong', serverMs: Date.now(), ...(typeof clientMs === 'number' ? { clientMs } : {}) });
    }
    if (!member) return this.send(socket, { type: 'error', message: 'Viewers cannot send broadcast actions.' });
    if (msg.type !== 'broadcast-op') return this.send(socket, { type: 'error', message: 'Only broadcast actions are available in this room.' });

    limits.tokens = Math.min(20, limits.tokens + Math.max(0, now - limits.at) / 100);
    limits.at = now;
    if (limits.tokens < 1) {
      if (isBroadcastOpId(msg.opId)) this.send(socket, broadcastError(broadcast, msg.opId, 'rate-limit', 'Too many broadcast requests.'));
      return;
    }
    limits.tokens--;
    await this.refreshBroadcastPresence(room, now);
    const opId = msg.opId;
    if (!validBroadcastOp(msg)) {
      if (isBroadcastOpId(opId)) return this.send(socket, broadcastError(broadcast, opId, 'invalid-op', 'Invalid broadcast action.'));
      return this.send(socket, { type: 'error', message: 'Invalid broadcast action.' });
    }

    const drained = this.drainBroadcastClock(room, now);
    const clockOp = msg.op.kind === 'go-live' || broadcast.program.live;
    const oldLogChunks = Math.ceil(broadcast.logLength / BROADCAST_LOG_CHUNK);
    const restartState = msg.op.kind === 'restart-night' ? initialBroadcastState(room.options, now) : undefined;
    const outcome = await applyBroadcastOp(broadcast, room.options.broadcast!, member, msg, now, clockOp ? (stage: BroadcastStage) => this.broadcastOracleFor(room, stage) : undefined, room.options.cycle?.parties.length ?? 0, restartState);
    if (outcome.clearLog) for (let chunk = 0; chunk < oldLogChunks; chunk++) await this.state.storage.put(logKey(chunk), []);
    if (outcome.logged) await this.appendBroadcastLog(outcome.logged, broadcast.logLength - 1);
    if (outcome.changed || drained) {
      room.lastActivity = now;
      await this.persistAndAlarm(room);
    }
    if (outcome.revokedId) for (const peer of this.activeBroadcastSockets('crew')) {
      if (this.playerIdFor(peer) === outcome.revokedId) peer.close(1008, 'Broadcast membership revoked');
    }
    if (outcome.crewDelta) this.sendBroadcastDelta(outcome.crewDelta);
    if (outcome.publicDelta) this.sendBroadcastDelta(outcome.publicDelta);
    if (outcome.notice) this.sendBroadcastNotice(outcome.notice);
    this.send(socket, outcome.result);
    if (outcome.resync) await this.sendBroadcastSnapshot(room, socket, now);
  }

  private async join(room: StoredRoom, socket: WebSocket, msg: Extract<ClientMsg, { type: 'join' }>): Promise<void> {
    if (!canJoinRoom(room.options, msg.protocolVersion)) {
      // Leave old clients an actionable message without their reconnect loop repeatedly clearing it.
      // The unjoined socket receives no room broadcasts and cannot submit calls.
      return this.send(socket, { type: 'error', message: 'This room uses a newer simulator. Refresh the page to update before joining.', fatal: true });
    }
    if (msg.spectate) {
      if (room.options.watch) return this.send(socket, { type: 'error', message: 'Spectating is unavailable in Observer watch parties.' });
      if (room.options.primary) return this.send(socket, { type: 'error', message: 'Spectating is unavailable in primary rooms.' });
      room.spectators ??= [];
      const requestedId = typeof msg.playerId === 'string' && msg.playerId.length <= 80 ? msg.playerId : '';
      let spectator = requestedId ? room.spectators.find(item => item.id === requestedId) : undefined;
      let resumeToken: string | undefined;
      if (spectator) {
        if (spectator.resumeTokenHash) {
          if (!(await this.verifyResumeToken(msg.resumeToken, spectator.resumeTokenHash))) return this.rejectResumeToken(socket, msg);
        } else {
          resumeToken = broadcastCredential();
          spectator.resumeTokenHash = await broadcastHash(resumeToken);
        }
      } else {
        if (room.spectators.length >= MAX_SPECTATORS) return this.send(socket, { type: 'error', message: 'Room spectator limit reached.' });
        const baseName = this.cleanName(msg.name);
        if (!baseName) return this.send(socket, { type: 'error', message: 'Name must be 1 to 20 characters' });
        resumeToken = broadcastCredential();
        const resumeTokenHash = await broadcastHash(resumeToken);
        spectator = { id: this.newPlayerId(), name: this.uniqueSpectatorName(room, baseName), resumeTokenHash };
        room.spectators.push(spectator);
      }
      for (const existing of this.state.getWebSockets()) {
        if (this.spectatorIdFor(existing) === spectator.id && existing !== socket) existing.close(1012, 'Reconnected elsewhere');
      }
      socket.serializeAttachment({ playerId: spectator.id, spectator: true, protocolVersion: msg.protocolVersion } satisfies SocketAttachment);
      await this.markActive(room);
      this.send(socket, { type: 'welcome', you: spectator.id, code: room.code, ...(resumeToken ? { resumeToken } : {}) });
      if (room.started) {
        this.send(socket, { type: 'started', options: room.options, players: this.playerInfos(room), ...(room.spectators.length ? { spectators: room.spectators.length } : {}) });
        this.send(socket, { type: 'history', turns: room.history, currentTurn: room.turn });
        this.send(socket, this.progressMessage(room));
        this.broadcastPresence(room);
      } else await this.broadcastLobby(room);
      await this.persistAndAlarm(room);
      return;
    }
    const requestedId = typeof msg.playerId === 'string' && msg.playerId.length <= 80 ? msg.playerId : '';
    let player = requestedId ? room.players.find(item => item.id === requestedId) : undefined;
    const reconnect = Boolean(player);
    let resumeToken: string | undefined;
    if (player) {
      if (player.resumeTokenHash) {
        if (!(await this.verifyResumeToken(msg.resumeToken, player.resumeTokenHash))) return this.rejectResumeToken(socket, msg);
      } else {
        resumeToken = broadcastCredential();
        player.resumeTokenHash = await broadcastHash(resumeToken);
      }
    } else {
      if (room.started && !reconnect && !room.options.watch) return this.send(socket, { type: 'error', message: 'Room already started' });
      if (room.players.length >= MAX_PLAYERS) return this.send(socket, { type: 'error', message: 'Room is full' });
      const baseName = this.cleanName(msg.name);
      if (!baseName) return this.send(socket, { type: 'error', message: 'Name must be 1 to 20 characters' });
      resumeToken = broadcastCredential();
      const resumeTokenHash = await broadcastHash(resumeToken);
      player = { id: this.newPlayerId(), name: this.uniqueName(room, baseName), host: room.players.length === 0, resumeTokenHash };
      room.players.push(player);
    }
    for (const existing of this.state.getWebSockets()) {
      if (this.playerIdFor(existing) === player.id && existing !== socket) existing.close(1012, 'Reconnected elsewhere');
    }
    if (room.absentSince) delete room.absentSince[player.id];
    socket.serializeAttachment({ playerId: player.id, protocolVersion: msg.protocolVersion } satisfies SocketAttachment);
    await this.markActive(room);
    if (room.started && room.options.watch && room.watchClock) {
      const clock = this.watchClockFor(room);
      const now = Date.now();
      this.syncWatchConnections(clock, room, now);
      room.watchClock = clock.toJSON();
      const watchState = { type: 'watch-state', state: clock.snapshot(now) } as const;
      await this.persistAndAlarm(room);
      this.send(socket, watchState);
    }
    this.send(socket, { type: 'welcome', you: player.id, code: room.code, ...(resumeToken ? { resumeToken } : {}) });
    if (room.started) {
      this.send(socket, { type: 'started', options: room.options, players: this.playerInfos(room), ...(room.spectators?.length ? { spectators: room.spectators.length } : {}) });
      this.send(socket, { type: 'history', turns: room.history, currentTurn: room.turn });
      this.send(socket, this.progressMessage(room));
      this.broadcastPresence(room);
      if (room.deadline !== null && room.deadline <= Date.now()) await this.resolve(room);
    } else {
      await this.broadcastLobby(room);
    }
    if (room.started) await this.resolveIfReady(room);
    await this.persistAndAlarm(room);
  }

  private async resolveIfReady(room: StoredRoom): Promise<void> {
    if (room.report) return this.releaseReportIfReady(room);
    const connected = this.connectedIds(room);
    if (connected.length === 0) return;
    const submitted = (id: string) => Object.prototype.hasOwnProperty.call(room.submissions, id);
    if (!connected.every(submitted)) return;
    // Everyone who is here has locked in. Players who dropped off get a grace period before the turn goes ahead without them.
    const absent = room.players.filter(p => !connected.includes(p.id) && !submitted(p.id));
    if (absent.length === 0) {
      room.graceUntil = null;
      await this.resolve(room);
      return;
    }
    const now = Date.now();
    room.absentSince ??= {};
    for (const p of absent) room.absentSince[p.id] ??= now; // e.g. the server restarted and never saw them leave
    const waitUntil = Math.max(...absent.map(p => room.absentSince![p.id] + ABSENT_GRACE_MS));
    if (now >= waitUntil) {
      room.graceUntil = null;
      await this.resolve(room);
    } else {
      room.graceUntil = waitUntil;
      await this.persistAndAlarm(room);
      this.broadcastProgress(room); // so every client can show the countdown
    }
  }

  private async resolve(room: StoredRoom): Promise<void> {
    if (!room.started || room.report || this.connectedIds(room).length === 0) return;
    const submissions: CallMap = {};
    for (const player of room.players) submissions[player.id] = room.submissions[player.id] ?? [];
    // A disconnected player who never submitted is no longer part of this turn's vote.
    // A player who submitted before disconnecting still keeps their recorded choice.
    const connected = new Set(this.connectedIds(room));
    const votingPlayers = room.players.filter(p => connected.has(p.id) || Object.prototype.hasOwnProperty.call(room.submissions, p.id));
    const skipToNextVote = votingPlayers.length > 0 && votingPlayers.every(p => room.skipVotes?.[p.id] === true);
    const skipCalledRaces = skipToNextVote && votingPlayers.every(p => room.skipCalledVotes?.[p.id] === true);
    const resolution: TurnResolution = { turn: room.turn, submissions, skipToNextVote, skipCalledRaces };
    room.history.push(resolution);
    const hasCalls = Object.values(submissions).some(calls => calls.length > 0);
    // Primary delegates can clinch a nomination on a returns-only turn. Every
    // primary turn pauses together so nobody advances through that announcement.
    room.report = room.options.collectiveReports && (hasCalls || room.options.primary || room.options.cycle) ? { turn: room.turn, ready: [] } : null;
    room.turn += 1;
    room.submissions = {};
    room.skipVotes = {};
    room.skipCalledVotes = {};
    room.graceUntil = null;
    room.deadline = room.report ? null : this.deadlineFor(room.options);
    await this.markActive(room);
    await this.persistAndAlarm(room);
    // Commit both the history and barrier before any client can acknowledge the resolved turn.
    this.broadcast({ type: 'resolved', turn: resolution.turn, submissions, skipToNextVote, skipCalledRaces });
    this.broadcastProgress(room);
  }

  private async releaseReportIfReady(room: StoredRoom): Promise<void> {
    const report = room.report;
    if (!report) return;
    // Never use a turn deadline during the report, including after a Durable Object restart.
    room.deadline = null;
    const connected = this.connectedIds(room);
    if (connected.length === 0 || !connected.every(id => report.ready.includes(id))) {
      const hadGrace = room.graceUntil != null;
      room.graceUntil = null;
      await this.persistAndAlarm(room);
      if (hadGrace) this.broadcastProgress(room);
      return;
    }
    const absent = room.players.filter(player => !connected.includes(player.id) && !report.ready.includes(player.id));
    const now = Date.now();
    room.absentSince ??= {};
    for (const player of absent) room.absentSince[player.id] ??= now;
    const waitUntil = absent.length ? Math.max(...absent.map(player => room.absentSince![player.id] + ABSENT_GRACE_MS)) : 0;
    if (now < waitUntil) {
      room.graceUntil = waitUntil;
      await this.persistAndAlarm(room);
      this.broadcastProgress(room);
      return;
    }
    room.report = null;
    room.graceUntil = null;
    room.deadline = this.deadlineFor(room.options);
    await this.markActive(room);
    await this.persistAndAlarm(room);
    this.broadcastProgress(room);
  }

  private async broadcastLobby(room: StoredRoom): Promise<void> {
    await this.persistAndAlarm(room);
    this.broadcast({ type: 'lobby', players: this.playerInfos(room), options: room.options, started: room.started, ...(room.spectators?.length ? { spectators: room.spectators.length } : {}) });
  }

  /** Who is connected right now. Uses the lobby message (started: true) so existing clients just refresh their player list. */
  private broadcastPresence(room: StoredRoom): void {
    this.broadcast({ type: 'lobby', players: this.playerInfos(room), options: room.options, started: room.started, ...(room.spectators?.length ? { spectators: room.spectators.length } : {}) });
  }

  private broadcastProgress(room: StoredRoom): void {
    this.broadcast(this.progressMessage(room));
  }

  private progressMessage(room: StoredRoom): Extract<ServerMsg, { type: 'progress' }> {
    return {
      type: 'progress',
      turn: room.turn,
      submitted: Object.keys(room.submissions),
      skipVotes: Object.entries(room.skipVotes ?? {}).filter(([, vote]) => vote).map(([id]) => id),
      skipCalledVotes: Object.entries(room.skipCalledVotes ?? {}).filter(([, vote]) => vote).map(([id]) => id),
      deadline: room.deadline,
      graceUntil: room.graceUntil ?? null,
      report: room.report ?? null,
    };
  }

  private broadcast(message: ServerMsg): void {
    for (const socket of this.state.getWebSockets()) if (this.playerIdFor(socket)) this.send(socket, message);
  }

  private send(socket: WebSocket, message: ServerMsg): void {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // A socket can close between getWebSockets() and send().
    }
  }

  private playerIdFor(socket: WebSocket): string {
    try {
      return (socket.deserializeAttachment() as SocketAttachment | null)?.playerId ?? '';
    } catch {
      return '';
    }
  }

  private isSpectator(socket: WebSocket): boolean {
    try { return (socket.deserializeAttachment() as SocketAttachment | null)?.spectator === true; } catch { return false; }
  }

  private spectatorIdFor(socket: WebSocket): string {
    return this.isSpectator(socket) ? this.playerIdFor(socket) : '';
  }

  private protocolVersionFor(socket: WebSocket): number | undefined {
    try {
      return (socket.deserializeAttachment() as SocketAttachment | null)?.protocolVersion;
    } catch {
      return undefined;
    }
  }

  private connectedIds(room: StoredRoom): string[] {
    const live = new Set(this.state.getWebSockets().filter(socket => socket.readyState === 1 && !this.closing.has(socket)).map(socket => this.playerIdFor(socket)).filter(Boolean));
    return room.players.filter(player => live.has(player.id)).map(player => player.id);
  }

  private playerInfos(room: StoredRoom): PlayerInfo[] {
    const connected = new Set(this.connectedIds(room));
    return room.players.map(({ id, name, host }) => ({ id, name, host, connected: connected.has(id) }));
  }

  private rejectResumeToken(socket: WebSocket, msg: Extract<ClientMsg, { type: 'join' }>): void {
    socket.serializeAttachment({ playerId: '', protocolVersion: msg.protocolVersion, rejected: true } satisfies SocketAttachment);
    this.send(socket, { type: 'error', code: 'resume-token-rejected', message: 'Invalid or missing resume token. Refresh the page to rejoin.' });
  }

  private isRejected(socket: WebSocket): boolean {
    try { return (socket.deserializeAttachment() as SocketAttachment | null)?.rejected === true; } catch { return false; }
  }

  private async verifyResumeToken(token: unknown, expectedHash: string): Promise<boolean> {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
    const hash = await broadcastHash(token);
    if (hash.length !== expectedHash.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i += 1) diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    return diff === 0;
  }

  private cleanName(name: unknown): string {
    if (typeof name !== 'string') return '';
    return name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 20);
  }

  private uniqueName(room: StoredRoom, name: string): string {
    const used = new Set([...room.players.map(player => player.name), ...(room.spectators ?? []).map(spectator => spectator.name)].map(item => item.toLowerCase()));
    if (!used.has(name.toLowerCase())) return name;
    for (let suffix = 2; suffix < 1000; suffix += 1) {
      const tail = ` ${suffix}`;
      const candidate = `${name.slice(0, 20 - tail.length)}${tail}`;
      if (!used.has(candidate.toLowerCase())) return candidate;
    }
    return `${name.slice(0, 15)} ${crypto.randomUUID().slice(0, 4)}`;
  }

  private uniqueSpectatorName(room: StoredRoom, name: string): string {
    return this.uniqueName(room, name);
  }

  private validateCalls(value: unknown, allowTooClose = false): StagedCall[] | null {
    if (!Array.isArray(value) || value.length > 200) return null;
    const calls: StagedCall[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
      const call = entry as Partial<StagedCall>;
      if (typeof call.contestId !== 'string' || call.contestId.length > 40 || !Number.isInteger(call.cand) || (call.cand as number) < (allowTooClose ? -1 : 0) || (call.cand as number) > 9) return null;
      calls.push({ contestId: call.contestId, cand: call.cand as number });
    }
    return calls;
  }

  private normalizeOptions(input: unknown, fallbackGeneration: 1 | 2 | 3 | 4 | 5 = 4, fallbackReports = true, fallbackTooClose = false, fallbackHouseGeography: 1 | 2 | 3 = 1, fallbackDifficulty: NonNullable<RoomOptions['difficulty']> = 'normal'): RoomOptions | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const options = input as Partial<RoomOptions>;
    const broadcast = readBroadcastOptions(options);
    if (broadcast === null) return null;
    const seed = options.seed;
    const modes = options.modes;
    const assist = options.assist;
    const generationVersion = options.generationVersion === undefined ? fallbackGeneration : options.generationVersion;
    const houseGeographyVersion = options.houseGeographyVersion === undefined ? fallbackHouseGeography : options.houseGeographyVersion;
    const collectiveReports = options.collectiveReports === undefined ? fallbackReports : options.collectiveReports;
    const tooCloseProjections = options.tooCloseProjections === undefined ? fallbackTooClose : options.tooCloseProjections;
    const difficulty = generationVersion >= 4
      ? options.difficulty === undefined ? fallbackDifficulty : options.difficulty
      : 'normal';
    if (typeof tooCloseProjections !== 'boolean') return null;
    if (generationVersion !== 1 && generationVersion !== 2 && generationVersion !== 3 && generationVersion !== 4 && generationVersion !== 5) return null;
    if (houseGeographyVersion !== 1 && houseGeographyVersion !== 2 && houseGeographyVersion !== 3) return null;
    if (houseGeographyVersion === 3 && generationVersion < 4) return null;
    if (typeof collectiveReports !== 'boolean') return null;
    if (!['calm', 'normal', 'wild', 'chaos', 'random'].includes(difficulty)) return null;
    if (typeof seed !== 'string' || !/^[A-Z0-9]{1,16}$/.test(seed)) return null;
    if (!modes || typeof modes !== 'object' || ![modes.pres, modes.sen, modes.hou].every(value => typeof value === 'boolean')) return null;
    if (modes.gov !== undefined && typeof modes.gov !== 'boolean') return null;
    if (modes.gov && generationVersion < 3) return null;
    if (!modes.pres && !modes.sen && !modes.hou && !modes.gov) return null;
    if (typeof assist !== 'string' || !ASSISTS.includes(assist)) return null;
    const primary = options.primary === undefined ? undefined : readPrimaryOptions(options.primary);
    if (primary === null || primary && ((generationVersion !== 3 && generationVersion !== 4) || !collectiveReports)) return null;
    const cycle = options.cycle === undefined ? undefined : readCycleOptions(options.cycle);
    if (cycle === null || cycle && (options.primary !== undefined || generationVersion !== 5 || !collectiveReports)) return null;
    const reports = cycle ? true : collectiveReports;
    const watch = options.watch;
    if (watch !== undefined && (!watch || typeof watch !== 'object' || Array.isArray(watch) || !watch.observer || typeof watch.observer !== 'object' || Array.isArray(watch.observer))) return null;
    if (watch && watch.observer.reckless !== undefined && watch.observer.reckless !== true && watch.observer.reckless !== false && watch.observer.reckless !== 'random') return null;
    const turnMinutes = this.nearestAllowed(options.turnMinutes, TURN_MINUTES);
    const turnSeconds = this.nearestAllowed(options.turnSeconds, TURN_SECONDS);
    if (turnMinutes === null || turnSeconds === null) return null;
    return { generationVersion, houseGeographyVersion, collectiveReports: reports, tooCloseProjections, difficulty, seed, modes: primary ? { pres: true, sen: false, hou: false } : cycle ? { ...modes, pres: true } : { ...modes }, ...(primary ? { primary } : {}), ...(cycle ? { cycle } : {}), ...(broadcast ? { broadcast } : {}), ...(watch ? { watch: { observer: { ...watch.observer } } } : {}), assist: assist as RoomOptions['assist'], turnMinutes, turnSeconds };
  }

  private nearestAllowed(value: unknown, choices: number[]): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return choices.reduce((best, choice) => Math.abs(choice - value) < Math.abs(best - value) ? choice : best, choices[0]);
  }

  private deadlineFor(options: RoomOptions): number | null {
    return options.turnSeconds > 0 ? Date.now() + options.turnSeconds * 1000 : null;
  }

  private newSeed(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(10)), value => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[value % 36]).join('');
  }

  private newPlayerId(): string {
    return crypto.randomUUID();
  }

  private async readState(): Promise<StoredRoom | null> {
    const room = await this.state.storage.get<StoredRoom>(STATE_KEY) ?? null;
    if (room && room.options.difficulty === undefined) room.options.difficulty = 'normal';
    if (room?.broadcast) {
      if (room.broadcast.program.stage === undefined) room.broadcast.program.stage = room.options.cycle ? 'primaries' : 'night';
      room.broadcast.program.interlude ??= null;
    }
    this.roomOptions = room?.options ?? null;
    return room;
  }

  private async writeState(room: StoredRoom): Promise<void> {
    this.roomOptions = room.options;
    await this.state.storage.put(STATE_KEY, room);
    await this.scheduleAlarm(room);
  }

  private async markActive(room: StoredRoom): Promise<void> {
    room.lastActivity = Date.now();
  }

  private async persistAndAlarm(room: StoredRoom): Promise<void> {
    this.roomOptions = room.options;
    await this.state.storage.put(STATE_KEY, room);
    await this.scheduleAlarm(room);
  }

  private async scheduleAlarm(room: StoredRoom): Promise<void> {
    const idleDeadline = Math.max(room.lastActivity, this.lastPingAt) + IDLE_MS;
    const futureTurnDeadline = room.started && room.deadline !== null && room.deadline > Date.now() ? room.deadline : null;
    const graceDeadline = room.started && room.graceUntil && room.graceUntil > Date.now() ? room.graceUntil : null;
    const activeWatch = room.started && room.options.watch ? room.watchClock : undefined;
    const watchDeadline = activeWatch && activeWatch.holds?.length
      ? Math.min(...activeWatch.holds.map(([, hold]) => hold.since + HOLD_TIMEOUT_MS))
      : activeWatch?.playing ? Date.now() + 1000 : null;
    let broadcastDeadline = Infinity;
    if (room.broadcast) {
      const broadcast = room.broadcast;
      const leaseDeadline = broadcastLeaseDeadline(broadcast, Date.now());
      const clockDeadline = broadcast.program.stage === 'convention' || broadcast.program.stage === 'recap'
        ? (broadcast.program.interlude ? broadcast.program.interlude.startMs + broadcast.program.interlude.durationMs : Infinity)
        : broadcast.program.live ? broadcastClockDeadline(broadcast, this.broadcastOracleFor(room), Date.now()) : Infinity;
      broadcastDeadline = Math.min(leaseDeadline, clockDeadline);
    }
    const when = Math.min(idleDeadline, futureTurnDeadline ?? Infinity, graceDeadline ?? Infinity, watchDeadline ?? Infinity, broadcastDeadline);
    await this.state.storage.setAlarm(when);
  }

  private watchClockFor(room: StoredRoom): WatchClock {
    if (!room.watchClock) return new WatchClock();
    return WatchClock.fromJSON(room.watchClock, Date.now(), true);
  }

  private syncWatchConnections(clock: WatchClock, room: StoredRoom, now: number): void {
    const connected = new Set(this.connectedIds(room));
    for (const player of room.players) clock.setConnected(player.id, connected.has(player.id), now);
    const host = room.players.find(player => player.host);
    if (host) clock.setHost(host.id);
  }

  private broadcastWatchState(room: StoredRoom): void {
    if (!room.watchClock) return;
    const now = Date.now();
    const clock = this.watchClockFor(room);
    this.syncWatchConnections(clock, room, now);
    const state = clock.snapshot(now);
    room.watchClock = clock.toJSON();
    this.broadcast({ type: 'watch-state', state });
  }
}
