import type { ClientMsg, PlayerInfo, RoomOptions, ServerMsg, TurnResolution, TurnReportProgress } from '../../shared/protocol';
import { MP_PROTOCOL_VERSION, canJoinRoom } from '../../shared/protocol';
import type { PrimaryOptions } from '../../sim/types';
import { speedValue } from '../../sim/engine';
import type { WatchState } from '../../shared/watch';
import { apiUrl, apiWsUrl } from '../desktop';

export type MpPhase = 'connecting' | 'lobby' | 'started' | 'closed';

export interface MpState {
  phase: MpPhase;
  connected: boolean;
  code: string;
  you: string | null;
  spectating: boolean;
  spectators: number;
  players: PlayerInfo[];
  options: RoomOptions | null;
  progress: { turn: number; submitted: string[]; skipVotes: string[]; skipCalledVotes: string[]; deadline: number | null; graceUntil: number | null; report: TurnReportProgress | null } | null;
  /** every resolved turn we know about, in order */
  log: TurnResolution[];
  /** true once we hold the complete history of a started room (so the night can be rebuilt exactly) */
  synced: boolean;
  error: string | null;
}

const playerKey = (code: string, spectate = false) => `dd-player-${code}${spectate ? '-spectator' : ''}`;
const resumeTokenKey = (code: string, spectate = false) => `dd-resume-${code}${spectate ? '-spectator' : ''}`;

export async function createRoom(options?: Partial<RoomOptions>): Promise<string> {
  const r = await fetch(apiUrl('/api/rooms'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(options ? { options } : {}) });
  if (!r.ok) throw new Error(`Could not create a room (${r.status})`);
  const j = (await r.json()) as { code: string };
  return j.code;
}

export async function roomExists(code: string): Promise<{ exists: boolean; started: boolean; players: number; kind?: string }> {
  const r = await fetch(apiUrl(`/api/rooms/${encodeURIComponent(code)}`));
  if (r.status === 404) return { exists: false, started: false, players: 0 };
  if (!r.ok) throw new Error(`Room lookup failed (${r.status})`);
  return (await r.json()) as { exists: boolean; started: boolean; players: number; kind?: string };
}

/** WebSocket wrapper with automatic reconnect. All state is mirrored into `state`. */
export class MpClient {
  state: MpState;
  /** Live server resolutions only; history replay must never announce old calls. */
  readonly liveResolvedTurns = new Set<number>();
  watch: WatchState | null = null;
  private ws: WebSocket | null = null;
  private listeners = new Set<() => void>();
  private closedByUs = false;
  private retry = 0;
  private ping: ReturnType<typeof setInterval> | null = null;
  private version = 0;
  private serverOffsetMs = 0;
  private lastWatchTargetT = 0;
  private lastWatchStateT: number | null = null;
  private spectate: boolean;

  constructor(
    public code: string,
    public name: string,
    options: { spectate?: boolean } = {},
  ) {
    this.spectate = options.spectate === true;
    this.state = { phase: 'connecting', connected: false, code, you: null, spectating: this.spectate, spectators: 0, players: [], options: null, progress: null, log: [], synced: false, error: null };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  connect() {
    this.closedByUs = false;
    const ws = new WebSocket(apiWsUrl(`/api/rooms/${encodeURIComponent(this.code)}/ws`));
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.retry = 0;
      this.state.connected = true;
      this.state.error = null;
      const playerId = localStorage.getItem(playerKey(this.code, this.spectate)) ?? undefined;
      const resumeToken = playerId ? (localStorage.getItem(resumeTokenKey(this.code, this.spectate)) ?? undefined) : undefined;
      // The handshake advertises primary-v4 support as well as general-election v4.
      this.send({ type: 'join', name: this.name, playerId, ...(resumeToken ? { resumeToken } : {}), protocolVersion: MP_PROTOCOL_VERSION, ...(this.spectate ? { spectate: true } : {}) });
      if (this.ping) clearInterval(this.ping);
      this.ping = setInterval(() => this.send({ type: 'ping' }), 25000);
      this.emit();
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      try {
        this.handle(JSON.parse(String(ev.data)) as ServerMsg);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.state.connected = false;
      if (this.ping) clearInterval(this.ping);
      this.emit();
      if (!this.closedByUs) {
        const wait = Math.min(8000, 800 * 2 ** this.retry++);
        setTimeout(() => !this.closedByUs && this.connect(), wait);
      }
    };
    ws.onerror = () => {
      /* onclose handles retry */
    };
  }

  private handle(m: ServerMsg) {
    const s = this.state;
    if ((m.type === 'lobby' || m.type === 'started') && !canJoinRoom(m.options, MP_PROTOCOL_VERSION)) {
      s.error = 'This room uses a newer simulator. Refresh the page to update before joining.';
      s.phase = 'closed';
      this.close();
      this.emit();
      return;
    }
    switch (m.type) {
      case 'welcome':
        s.you = m.you;
        localStorage.setItem(playerKey(this.code, this.spectate), m.you);
        if (m.resumeToken) localStorage.setItem(resumeTokenKey(this.code, this.spectate), m.resumeToken);
        break;
      case 'lobby':
        s.players = m.players;
        s.spectators = m.spectators ?? 0;
        s.options = m.options;
        if (!m.started && s.phase !== 'started') s.phase = 'lobby';
        break;
      case 'started':
        // Not synced yet: either a `history` message follows (joining a room that is underway) or, for a fresh
        // start, the first `progress` message does. The server always sends them in that order.
        s.options = m.options;
        s.players = m.players;
        s.spectators = m.spectators ?? 0;
        s.phase = 'started';
        break;
      case 'progress':
        s.progress = { turn: m.turn, submitted: m.submitted, skipVotes: m.skipVotes ?? [], skipCalledVotes: m.skipCalledVotes ?? [], deadline: m.deadline, graceUntil: m.graceUntil ?? null, report: m.report ?? null };
        if (s.phase === 'started') s.synced = true;
        break;
      case 'resolved': {
        if (!s.log.some((t) => t.turn === m.turn)) {
          this.liveResolvedTurns.add(m.turn);
          s.log = [...s.log, { turn: m.turn, submissions: m.submissions, skipToNextVote: m.skipToNextVote, skipCalledRaces: m.skipCalledRaces }].sort((a, b) => a.turn - b.turn);
        }
        break;
      }
      case 'history':
        s.log = [...m.turns].sort((a, b) => a.turn - b.turn);
        s.synced = true;
        break;
      case 'watch-state': {
        const previousT = this.lastWatchStateT;
        const serverOffset = m.state.at - Date.now();
        this.serverOffsetMs = this.watch === null ? serverOffset : this.serverOffsetMs * 0.8 + serverOffset * 0.2;
        if (previousT !== null && m.state.t < previousT) this.lastWatchTargetT = m.state.t;
        this.lastWatchStateT = m.state.t;
        this.watch = m.state;
        break;
      }
      case 'error':
        s.error = m.message;
        if (m.code === 'resume-token-rejected' || /resume token/i.test(m.message)) {
          this.recoverStaleIdentity();
          break;
        }
        if (m.fatal || /not found|no such room/i.test(m.message)) { s.phase = 'closed'; this.close(); }
        break;
      case 'pong':
        return;
    }
    this.emit();
  }

  send(m: ClientMsg) {
    // A spectator may only join (as a viewer) and keep its socket alive. Every other message is a room action.
    if (this.spectate && m.type !== 'ping' && m.type !== 'join') return;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  setOptions(options: RoomOptions) {
    this.send({ type: 'options', options });
  }
  start() {
    this.send({ type: 'start' });
  }
  submit(turn: number, calls: { contestId: string; cand: number }[], skipToNextVote = false, skipCalledRaces = false) {
    this.send({ type: 'submit', turn, calls, skipToNextVote, skipCalledRaces });
  }
  submitTimedTurn(turn: number, calls: { contestId: string; cand: number }[], primaryVersion?: PrimaryOptions['version']) {
    // A timer expiry means waiting for more evidence, not advancing five minutes
    // at a time through weeks without a contest. Preserve earlier room semantics.
    this.submit(turn, calls, (primaryVersion ?? 1) >= 2);
  }
  advanceVote(turn: number, skipToNextVote: boolean, skipCalledRaces = false) {
    this.send({ type: 'advance-vote', turn, skipToNextVote, skipCalledRaces });
  }
  reportReady(turn: number) {
    this.send({ type: 'report-ready', turn });
  }

  watchTargetT(): number {
    const state = this.watch;
    if (!state) return 0;
    const target = state.playing && !state.hold
      ? state.t + Math.max(0, Date.now() + this.serverOffsetMs - state.at) / 1000 * speedValue(state.speedIdx)
      : state.t;
    this.lastWatchTargetT = Math.max(target, this.lastWatchTargetT);
    return this.lastWatchTargetT;
  }

  watchPlay(playing: boolean) {
    this.send({ type: 'watch-play', playing });
  }
  watchSpeed(idx: number) {
    this.send({ type: 'watch-speed', speedIdx: idx });
  }
  watchHold(t: number) {
    this.send({ type: 'watch-hold', t });
  }
  watchRelease(t: number) {
    this.send({ type: 'watch-release', t });
  }

  /** A saved playerId without a valid resume token (for example an old cached tab) cannot claim its seat.
   *  Forget that identity and rejoin so the server issues a fresh player and resume token. */
  private recoverStaleIdentity() {
    localStorage.removeItem(playerKey(this.code, this.spectate));
    localStorage.removeItem(resumeTokenKey(this.code, this.spectate));
    if (this.ping) {
      clearInterval(this.ping);
      this.ping = null;
    }
    const stale = this.ws;
    this.ws = null;
    this.state.connected = false;
    this.retry = 0;
    try {
      stale?.close();
    } catch {
      /* already closed */
    }
    if (!this.closedByUs) this.connect();
  }

  close(forget = false) {
    this.closedByUs = true;
    if (this.ping) clearInterval(this.ping);
    this.ws?.close();
    if (forget) {
      localStorage.removeItem(playerKey(this.code, this.spectate));
      localStorage.removeItem(resumeTokenKey(this.code, this.spectate));
    }
  }
}
