import { POLLS_COUNTDOWN_MINUTES, speedValue } from '../sim/engine';
export { POLLS_COUNTDOWN_MINUTES };
import type { BroadcastClockState } from './broadcast';

export const FAST_FORWARD_SPEED = 6;
/** Skipping a primary night that crosses vote events: 15 sim-min/s leaves the browser room to run the ~11 ms
 *  event step inside the catch-up frame budget instead of racing 300 sim-min/s ahead of the client. */
export const PRIMARY_FAST_FORWARD_SPEED = 6;
/** Skipping empty days between primary nights: no events run until the next night opening, so the local game
 *  crosses the quiet stretch in one step and the room can use the top speed. */
export const PRIMARY_DEAD_TIME_SPEED = 8;
/** The live poll-closing graphic: a 5 s countdown to :00 (POLLS_CLOSING_COUNTDOWN_MS), then the closing card until
 *  POLLS_CLOSING_DURATION_MS (17.2 s). Kept here so the Worker needn't import UI code; a test pins them together. */
export const POLL_COUNTDOWN_MS = 5_000;
export const CLOSING_CARD_MS = 12_200;
export interface ClockOracle {
  /** Stage-specific skip rate. Primary rooms use a faster tier to cross empty calendar days. */
  fastForwardSpeed?: number;
  /** Skip rate for a particular interval, when crossing events must run slower than empty dead time. */
  fastForwardSpeedFor?: (fromT: number, capT: number) => number;
  closings(): number[];
  nextVoteTime(afterT: number): number | null;
  nextCallTime(afterT: number): number | null;
  /** The sim minute of the last vote batch in this stage, when the stage's night is over. Absent where no stage ends. */
  endT?: () => number | null;
}
export type HoldRules = { closings: boolean; calls: 'none' | 'major' | 'all' };
export interface RoomClockJSON {
  anchorMs: number; anchorT: number; playing: boolean; speedIdx: number; live: boolean;
  holdRules: HoldRules; releasedClosings: number[];
  holds: { id: string; reason: 'closing' | 'call'; closeT?: number }[];
  resumeIntent: boolean;
  skip: { until: 'votes' | 'closing' | 'call'; afterSpeedIdx: number; capT: number | null } | null;
  countdown: { closeT: number; zeroMs: number; heldAtMs: number | null } | null;
}
export interface ClockSegment {
  /** Server wall time when this clock state took effect. */
  at: number;
  clock: BroadcastClockState;
}

/** The clock state in effect at a playout time: the newest segment that had started by then. */
export function roomClockStateAt(segments: readonly ClockSegment[], playoutMs: number): BroadcastClockState | null {
  if (!segments.length) return null;
  let chosen = segments[0]!;
  for (const segment of segments) {
    if (segment.at > playoutMs) break;
    if (segment.at >= chosen.at) chosen = segment;
  }
  return chosen.clock;
}

/** Target sim minute for a room clock at a given playout time. `segments` are clock states in commit order;
 *  evaluate the newest state that had taken effect by the playout time, clamped at its advertised next cap. */
export function roomClockTargetAt(segments: readonly ClockSegment[], playoutMs: number): number | null {
  const c = roomClockStateAt(segments, playoutMs);
  if (!c) return null;
  if (!c.playing) return c.anchorT;
  const t = c.anchorT + Math.max(0, playoutMs - c.anchorMs) / 1000 * speedValue(c.speedIdx);
  return c.nextCapT !== null ? Math.min(t, c.nextCapT) : t;
}

type ClockEvent = { kind: 'closing-hold'; closeT: number } | { kind: 'skip-done' } | { kind: 'countdown-zero'; closeT: number };
const EPS = 1e-9;

export class RoomClock {
  private s: RoomClockJSON;
  constructor(private oracle: ClockOracle, initial: Partial<RoomClockJSON> = {}) {
    this.s = { anchorMs: 0, anchorT: -5, playing: false, speedIdx: 3, live: false,
      holdRules: { closings: true, calls: 'none' }, releasedClosings: [], holds: [], resumeIntent: false,
      skip: null, countdown: null, ...initial };
  }
  targetT(now: number): number {
    if (!this.s.live || !this.s.playing) return this.s.anchorT;
    const raw = this.s.anchorT + Math.max(0, now - this.s.anchorMs) / 1000 * speedValue(this.s.speedIdx);
    const cap = this.nextCapT(this.oracle);
    return cap === null ? raw : Math.min(raw, cap);
  }
  toProgramClock(now: number): BroadcastClockState { return { anchorMs: now, anchorT: this.targetT(now), playing: this.s.playing, speedIdx: this.s.speedIdx, nextCapT: this.nextCapT(this.oracle), releasedClosings: [...this.s.releasedClosings] }; }
  goLive(now: number): void { this.reanchor(now); this.s.live = true; this.s.playing = true; }
  play(now: number): void { this.reanchor(now); if (this.s.holds.length) { for (const h of this.s.holds) if (h.reason === 'closing' && h.closeT !== undefined && !this.s.releasedClosings.includes(h.closeT)) this.s.releasedClosings.push(h.closeT); this.s.holds=[]; } this.s.resumeIntent=false; this.s.playing=true; }
  pause(now: number): void { this.reanchor(now); if (this.s.skip) this.s.speedIdx = this.s.skip.afterSpeedIdx; this.s.playing=false; this.s.resumeIntent=false; this.s.skip=null; }
  setSpeed(idx: number, now: number): void { this.reanchor(now); this.s.speedIdx=idx; this.s.skip=null; }
  setHoldRules(rules: HoldRules, now: number): void { this.reanchor(now); this.s.holdRules={...rules}; }
  skip(until: 'votes'|'closing'|'call', afterSpeedIdx: number, now: number, suppliedCapT?: number): void {
    this.reanchor(now); const t=this.s.anchorT;
    let cap: number|null;
    if (until==='votes') cap=suppliedCapT ?? this.oracle.nextVoteTime(t);
    else if (until==='call') cap=suppliedCapT ?? this.oracle.nextCallTime(t);
    else { const c=this.oracle.closings().find(x=>x>t+EPS&&!this.s.releasedClosings.includes(x)); cap=suppliedCapT ?? (c===undefined?null:(this.s.holdRules.closings?c-POLLS_COUNTDOWN_MINUTES:c)); }
    if (cap===null) { this.s.skip=null; return; }
    const speed = this.oracle.fastForwardSpeedFor?.(t, cap) ?? this.oracle.fastForwardSpeed ?? FAST_FORWARD_SPEED;
    this.s.skip={until,afterSpeedIdx,capT:cap}; this.s.speedIdx=speed; this.s.playing=true;
  }
  nextCapT(oracle: ClockOracle): number|null {
    const t=this.s.anchorT, caps:number[]=[];
    if (this.s.skip?.capT!==null && this.s.skip) caps.push(this.s.skip.capT);
    if (this.s.holdRules.closings) for (const c of oracle.closings()) { const stop=c-POLLS_COUNTDOWN_MINUTES; if (!this.s.releasedClosings.includes(c)&&!this.s.holds.some(h=>h.closeT===c)&&stop>=t-EPS) caps.push(stop); }
    if (this.s.countdown) caps.push(this.s.countdown.closeT);
    return caps.length?Math.min(...caps):null;
  }
  nextDeadlineMs(now:number, oracle:ClockOracle):number|null { const c=this.nextCapT(oracle); let d=this.s.playing&&c!==null?this.s.anchorMs+Math.max(0,c-this.s.anchorT)/speedValue(this.s.speedIdx)*1000:null; const z=this.s.countdown&&this.s.countdown.heldAtMs===null?this.s.countdown.zeroMs:null; return d===null?z:z===null?d:Math.min(d,z); }
  advance(now:number, oracle:ClockOracle):ClockEvent[] {
    const out:ClockEvent[]=[];
    for (;;) {
      const t=this.targetT(now), cap=this.nextCapT(oracle);
      if (this.s.countdown && this.s.countdown.heldAtMs===null && now>=this.s.countdown.zeroMs) {
        const closeT=this.s.countdown.closeT; this.s.anchorT=closeT; this.s.anchorMs=now; this.s.playing=false; this.s.releasedClosings.push(closeT); this.s.holds=this.s.holds.filter(h=>!(h.reason==='closing'&&h.closeT===closeT)); this.s.countdown=null; out.push({kind:'countdown-zero',closeT}); continue;
      }
      if(cap===null||t<cap-EPS) break;
      const closing=oracle.closings().find(c=>Math.abs(c-POLLS_COUNTDOWN_MINUTES-cap)<EPS&&!this.s.releasedClosings.includes(c));
      // Anchor at the wall time the boundary was actually reached, so a late alarm loses no time.
      const capMs=this.s.playing?this.s.anchorMs+Math.max(0,cap-this.s.anchorT)/speedValue(this.s.speedIdx)*1000:now;
      this.s.anchorT=cap; this.s.anchorMs=Math.min(now,capMs);
      if(closing!==undefined && this.s.holdRules.closings) { if(!this.s.holds.some(h=>h.closeT===closing)) this.s.holds.push({id:`closing:${closing}`,reason:'closing',closeT:closing}); this.s.playing=false; this.s.resumeIntent=true; if(this.s.skip)this.s.speedIdx=this.s.skip.afterSpeedIdx; this.s.skip=null; out.push({kind:'closing-hold',closeT:closing}); break; }
      if(this.s.skip&&Math.abs(this.s.skip.capT!-cap)<EPS) { this.s.speedIdx=this.s.skip.afterSpeedIdx; this.s.skip=null; out.push({kind:'skip-done'}); continue; }
      break;
    }
    return out;
  }
  addCallHold(id:string,now:number):void { const was=this.s.playing; this.reanchor(now); this.s.holds.push({id,reason:'call'}); this.s.playing=false; this.s.resumeIntent ||= was; if(this.s.skip){this.s.speedIdx=this.s.skip.afterSpeedIdx;this.s.skip=null;} }
  resolveHold(id:string,now:number):void { this.reanchor(now); this.s.holds=this.s.holds.filter(h=>h.id!==id); if(!this.s.holds.length&&this.s.resumeIntent){this.s.playing=true;this.s.resumeIntent=false;} }
  armCountdown(closeT:number,zeroMs:number,now:number):boolean { this.reanchor(now); if(!this.s.holds.some(h=>h.reason==='closing'&&h.closeT===closeT))return false; this.s.countdown={closeT,zeroMs,heldAtMs:null}; return true; }
  holdCountdown(now:number):void { if(this.s.countdown&&this.s.countdown.heldAtMs===null)this.s.countdown.heldAtMs=now; }
  resumeCountdown(now:number):void { const c=this.s.countdown;if(c?.heldAtMs!==null&&c?.heldAtMs!==undefined){c.zeroMs+=now-c.heldAtMs;c.heldAtMs=null;} }
  cancelCountdown(now:number):void { this.reanchor(now); if(this.s.countdown&&now<this.s.countdown.zeroMs)this.s.countdown=null; }
  releaseAfterCard(now:number):void { this.reanchor(now); if(this.s.resumeIntent&&!this.s.holds.length){this.s.playing=true;this.s.resumeIntent=false;} }
  toJSON():RoomClockJSON { return JSON.parse(JSON.stringify(this.s)); }
  static fromJSON(json:RoomClockJSON,oracle:ClockOracle):RoomClock { return new RoomClock(oracle,JSON.parse(JSON.stringify(json))); }
  private reanchor(now:number):void { this.s.anchorT=this.targetT(now); this.s.anchorMs=now; }
}


