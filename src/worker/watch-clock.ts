import { SLOW_SPEEDS, SPEEDS, speedValue } from '../sim/engine';
import type { WatchClientMsg, WatchState } from '../shared/watch';

export const HOLD_TIMEOUT_MS = 25_000;

export interface WatchClockJSON {
  t: number;
  playing: boolean;
  speedIdx: number;
  endT: number;
  at?: number;
  holds?: Array<[string, { t: number; since: number }]>;
  connected?: string[];
  votes?: Array<[string, boolean]>;
  hostId?: string | null;
}

type Hold = { t: number; since: number };

/** Server-owned clock for a shared Observer broadcast. */
export class WatchClock {
  private t: number;
  private at = 0;
  private initialized = false;
  private playing: boolean;
  private speedIdx: number;
  private readonly endT: number;
  private readonly holds = new Map<string, Hold>();
  private readonly connected = new Set<string>();
  private readonly votes = new Map<string, boolean>();
  private hostId: string | null = null;

  constructor(startT = 0, speedIdx = 3, playing = false, endT = 30_000) {
    this.t = Math.min(endT, Math.max(0, startT));
    this.speedIdx = this.validSpeed(speedIdx) ? speedIdx : 3;
    this.playing = playing;
    this.endT = endT;
  }

  snapshot(now: number): WatchState {
    this.tick(now);
    return {
      t: this.t,
      playing: this.playing,
      speedIdx: this.speedIdx,
      at: now,
      hold: this.holds.size > 0,
      votes: this.voteState(),
    };
  }

  hold(playerId: string, t: number, now: number): void {
    this.tick(now);
    this.holds.set(playerId, { t: Math.max(0, t), since: now });
    this.t = Math.min(this.t, t);
    this.at = now;
  }

  release(playerId: string, now: number): void {
    this.tick(now);
    if (!this.holds.delete(playerId)) return;
    this.repositionToHolds(now);
  }

  setConnected(playerId: string, connected: boolean, now: number): void {
    this.tick(now);
    if (connected) {
      if (!this.connected.has(playerId)) {
        this.connected.add(playerId);
        this.applyVoteIfPassed();
      }
      return;
    }
    this.connected.delete(playerId);
    this.votes.delete(playerId);
    if (this.holds.delete(playerId)) this.repositionToHolds(now);
    if (this.hostId === playerId) this.hostId = null;
    this.applyVoteIfPassed();
  }

  setHost(playerId: string): void {
    this.hostId = playerId;
    this.applyVoteIfPassed();
  }

  command(playerId: string, msg: WatchClientMsg, now: number, isHost: boolean): void {
    this.tick(now);
    if (isHost) this.hostId = playerId;

    if (msg.type === 'watch-play') {
      if (isHost) {
        this.playing = msg.playing;
        this.votes.clear();
        this.at = now;
        return;
      }
      if (!this.connected.has(playerId) || playerId === this.hostId || msg.playing === this.playing) return;
      this.votes.set(playerId, msg.playing);
      this.applyVoteIfPassed();
      return;
    }

    if (msg.type === 'watch-speed' && isHost && this.validSpeed(msg.speedIdx)) {
      this.speedIdx = msg.speedIdx;
      this.votes.clear();
      this.at = now;
    }
  }

  toJSON(): WatchClockJSON {
    return {
      t: this.t,
      playing: this.playing,
      speedIdx: this.speedIdx,
      endT: this.endT,
      at: this.at,
      holds: [...this.holds],
      connected: [...this.connected],
      votes: [...this.votes],
      hostId: this.hostId,
    };
  }

  static fromJSON(json: WatchClockJSON, now: number, resumeTime = false): WatchClock {
    const clock = new WatchClock(json.t, json.speedIdx, json.playing, json.endT);
    clock.at = resumeTime ? json.at ?? now : now;
    clock.initialized = true;
    for (const [id, hold] of json.holds ?? []) clock.holds.set(id, hold);
    for (const id of json.connected ?? []) clock.connected.add(id);
    for (const [id, vote] of json.votes ?? []) clock.votes.set(id, vote);
    clock.hostId = json.hostId ?? null;
    return clock;
  }

  private tick(now: number): void {
    if (!this.initialized) {
      this.at = now;
      this.initialized = true;
      return;
    }

    let expiredHold = false;
    for (const [id, hold] of this.holds) {
      if (now - hold.since >= HOLD_TIMEOUT_MS) {
        this.holds.delete(id);
        expiredHold = true;
      }
    }
    if (expiredHold) {
      if (this.holds.size) this.t = this.minimumHoldT();
      this.at = now;
      return;
    }

    if (this.holds.size) {
      this.t = Math.min(this.t, this.minimumHoldT());
      this.at = now;
      return;
    }

    if (this.playing) {
      const elapsedSeconds = Math.max(0, now - this.at) / 1000;
      this.t = Math.min(this.endT, this.t + elapsedSeconds * speedValue(this.speedIdx));
    }
    this.at = now;
  }

  private repositionToHolds(now: number): void {
    if (this.holds.size) this.t = this.minimumHoldT();
    this.at = now;
  }

  private minimumHoldT(): number {
    let min = Infinity;
    for (const hold of this.holds.values()) min = Math.min(min, hold.t);
    return min;
  }

  private connectedNonHosts(): number {
    let count = 0;
    for (const id of this.connected) if (id !== this.hostId) count++;
    return count;
  }

  private voteState(): WatchState['votes'] {
    if (!this.votes.size) return null;
    let trueCount = 0;
    let falseCount = 0;
    for (const target of this.votes.values()) target ? trueCount++ : falseCount++;
    const playing = trueCount > falseCount;
    const count = playing ? trueCount : falseCount;
    return { playing, count, needed: Math.floor(this.connectedNonHosts() / 2) + 1 };
  }

  private applyVoteIfPassed(): void {
    const needed = Math.floor(this.connectedNonHosts() / 2) + 1;
    let playVotes = 0;
    let pauseVotes = 0;
    for (const [id, target] of this.votes) {
      if (!this.connected.has(id) || id === this.hostId) continue;
      target ? playVotes++ : pauseVotes++;
    }
    if (playVotes >= needed) this.playing = true;
    else if (pauseVotes >= needed) this.playing = false;
    else return;
    this.votes.clear();
  }

  private validSpeed(speedIdx: number): boolean {
    return Number.isInteger(speedIdx) && speedIdx >= -SLOW_SPEEDS.length && speedIdx < SPEEDS.length;
  }
}
