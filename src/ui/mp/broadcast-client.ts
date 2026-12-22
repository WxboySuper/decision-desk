import type { RoomOptions } from '../../shared/protocol';
import { MP_PROTOCOL_VERSION } from '../../shared/protocol';
import type { BroadcastAcceptedOp, BroadcastClientMsg, BroadcastConnection, BroadcastCreateResponse, BroadcastDelta, BroadcastClockState, BroadcastLaneRevisions, BroadcastNotice, BroadcastOp, BroadcastOpResult, BroadcastOptions, BroadcastServerMsg, BroadcastSnapshot } from '../../shared/broadcast';
import type { ClockSegment } from '../../shared/broadcast-clock';
import { roomClockStateAt } from '../../shared/broadcast-clock';
import { lanesForBroadcastOp } from '../../shared/broadcast';
import { apiUrl, apiWsUrl } from '../desktop';

export type BroadcastClientState = { status: 'connecting' | 'live' | 'reconnecting' | 'closed' | 'error'; error?: string; connection: 'crew' | 'viewer'; you?: string; snapshot: BroadcastSnapshot | null; revision: number; ops: BroadcastAcceptedOp[]; logReady: boolean; notice: BroadcastNotice | null };
type Socket = { readyState: number; onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(s: string): void; close(): void };
type Factory = (url: string) => Socket;
const OPEN = 1;
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export class BroadcastClient {
  private state: BroadcastClientState;
  private listeners = new Set<(s: BroadcastClientState) => void>();
  private ws: Socket | null = null; private closed = false; private retries = 0; private credential: string;
  private buffered = new Map<number, BroadcastDelta>(); private pending = new Map<string, { msg: Extract<BroadcastClientMsg, {type:'broadcast-op'}>; resolve: (v:{revision:number})=>void; reject:(e:Error)=>void; tries?: number; epochStale?: boolean }>();
  private clockHistory: ClockSegment[] = [];
  private offset = 0; private pings: { offset:number; rtt:number; at:number }[] = []; private pingAt = 0; private resyncAt = -Infinity;
  private timers: {setTimeout:(f:()=>void,n:number)=>unknown; setInterval:(f:()=>void,n:number)=>unknown; clearInterval:(n:unknown)=>void; now:()=>number}; private pingTimer: unknown;
  constructor(private code:string, private name:string, connection:BroadcastConnection, credential:string, private factory:Factory = url => new WebSocket(url) as unknown as Socket, clock = {now:()=>Date.now(),setTimeout:(f:()=>void,n:number)=>setTimeout(f,n),setInterval:(f:()=>void,n:number)=>setInterval(f,n),clearInterval:(n:unknown)=>clearInterval(n as number)}) {
    this.credential=credential; this.timers=clock; this.state={status:'connecting',connection,snapshot:null,revision:0,ops:[],logReady:false,notice:null};
    if(connection==='crew') try { const resume=sessionStorage.getItem(`dd-broadcast-${code}`) ?? localStorage.getItem(`dd-broadcast-${code}`); if(resume)this.credential=resume } catch {}
    this.connect();
  }
  static async create(opts:{name:string;broadcast:BroadcastOptions;roomOptions:RoomOptions}):Promise<{client:BroadcastClient;credentials:BroadcastCreateResponse}> {
    const r=await fetch(apiUrl('/api/rooms'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({options:{...opts.roomOptions,broadcast:opts.broadcast}})});
    if(!r.ok) throw new Error(`Could not create a broadcast room (${r.status})`);
    const credentials=await r.json() as BroadcastCreateResponse;
    return {client:new BroadcastClient(credentials.code,opts.name,'crew',credentials.directorCredential),credentials};
  }
  static join(opts:{code:string;connection:BroadcastConnection;credential:string;name:string}):BroadcastClient { return new BroadcastClient(opts.code,opts.name,opts.connection,opts.credential); }
  subscribe(fn:(s:BroadcastClientState)=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn)}
  getState(){return this.state}
  serverNow(){return this.timers.now()+this.offset}
  playoutNow(){return this.serverNow()-750}
  /** The room clock state visible at playout time: playing/speed match the displayed clock target. */
  playoutClock(): BroadcastClockState | null { return roomClockStateAt(this.clockHistory, this.playoutNow()); }
  /** Clock states in commit order with the server wall time each became effective; used to evaluate the
   *  playout-delayed room clock across a speed change, pause or play without jumping its timeline. */
  clockSegments(): readonly ClockSegment[]{return this.clockHistory}
  private emit(){this.state={...this.state,ops:[...this.state.ops]};for(const fn of this.listeners)fn(this.state)}
  private connect(){if(this.closed)return; const ws=this.factory(apiWsUrl(`/api/rooms/${encodeURIComponent(this.code)}/ws`));this.ws=ws;
    ws.onopen=()=>{this.retries=0;this.state.status='connecting';this.sendRaw({type:'join',name:this.name,protocolVersion:MP_PROTOCOL_VERSION,broadcast:{connection:this.state.connection,credential:this.credential}});for(const p of this.pending.values())this.sendRaw(p.msg);this.pingTimer=this.timers.setInterval(()=>this.ping(),5000);this.emit()};
    ws.onmessage=e=>{try{this.handle(JSON.parse(String(e.data)) as BroadcastServerMsg)}catch{}};
    ws.onclose=()=>{this.timers.clearInterval(this.pingTimer);if(!this.closed){this.state.status='reconnecting';this.emit();const wait=Math.min(8000,800*2**this.retries++);this.timers.setTimeout(()=>this.connect(),wait)}};
    ws.onerror=()=>{};
  }
  private sendRaw(m:unknown){if(this.ws?.readyState===OPEN)this.ws.send(JSON.stringify(m))}
  private ping(){this.pingAt=this.timers.now();this.sendRaw({type:'ping',clientMs:this.pingAt})}
  private handle(m:BroadcastServerMsg | {type:string;message?:string;fatal?:boolean;serverMs?:number;clientMs?:number}){
    if(m.type==='broadcast-welcome'){const welcome=m as Extract<BroadcastServerMsg,{type:'broadcast-welcome'}>;if(welcome.connection==='crew'){this.state.you=welcome.you;if(welcome.resumeCredential){this.credential=welcome.resumeCredential;try{sessionStorage.setItem(`dd-broadcast-${this.code}`,welcome.resumeCredential)}catch{}try{localStorage.setItem(`dd-broadcast-${this.code}`,welcome.resumeCredential)}catch{}}}this.emit();return}
    if(m.type==='broadcast-notice'){this.state.notice=m as BroadcastNotice;this.emit();return}
    if(m.type==='broadcast-presence'){const presence=m as Extract<BroadcastServerMsg,{type:'broadcast-presence'}>;const snapshot=this.state.snapshot;if(snapshot&&snapshot.stream==='crew'){snapshot.crew=presence.crew;this.emit()}return}
    if(m.type==='pong'){const now=this.timers.now();const server=(m as any).serverMs;if(typeof server!=='number')return;
      const echoed=(m as any).clientMs;
      // A delayed answer to an older ping must not be paired with the newest ping time: its stale
      // serverMs would look like a very low-RTT sample and skew the playout clock offset (#177).
      if(typeof echoed==='number'){if(echoed!==this.pingAt)return;const rtt=now-echoed;if(!Number.isFinite(rtt)||rtt<0)return;this.pings.push({rtt,offset:server-(echoed+now)/2,at:now});}
      else{const rtt=now-this.pingAt;if(!Number.isFinite(rtt)||rtt<0)return;this.pings.push({rtt,offset:server-(this.pingAt+now)/2,at:now});}
      this.pings=this.pings.filter(p=>now-p.at<60000).sort((a,b)=>a.rtt-b.rtt).slice(0,8);this.offset=this.pings[0]?.offset??this.offset;return}
    if(m.type==='broadcast-snapshot'){const snap=m as BroadcastSnapshot;this.state.snapshot=snap;this.state.revision=snap.revision;this.state.ops=[];this.state.logReady=false;this.offset=snap.serverMs-this.timers.now();this.pings=[];this.state.status='live';this.clockHistory=snap.program.clock?[{at:snap.serverMs,clock:snap.program.clock}]:[];this.applyBuffered();this.emit();if(snap.stream==='crew')this.retryStaleEpochs(snap);return}
    if(m.type==='broadcast-log'){const log=m as Extract<BroadcastServerMsg,{type:'broadcast-log'}>;for(const op of log.ops)if(!this.state.ops.some(existing=>existing.revision===op.revision))this.state.ops.push(op);this.state.ops.sort((a,b)=>a.revision-b.revision);if(log.done)this.state.logReady=true;this.emit();return}
    if(m.type==='broadcast-delta'){this.applyDelta(m as BroadcastDelta);return}
    if(m.type==='broadcast-ack'){const ack=m as Extract<BroadcastOpResult,{type:'broadcast-ack'}>;const p=this.pending.get(ack.opId);if(p){this.pending.delete(ack.opId);p.resolve({revision:ack.revision})}return}
    if(m.type==='broadcast-error'){const err=m as Extract<BroadcastOpResult,{type:'broadcast-error'}>;const p=this.pending.get(err.opId);if(p&&err.code==='conflict'&&(p.tries??0)<3){p.tries=(p.tries??0)+1;p.msg={...p.msg,bases:{...p.msg.bases,...Object.fromEntries(Object.keys(p.msg.bases).map(k=>[k,err.lanes[k as keyof BroadcastLaneRevisions]]))}};this.sendRaw(p.msg);return}if(err.code==='stale-epoch'){if(p)p.epochStale=true;this.resync();return}if(p){this.pending.delete(err.opId);p.reject(Object.assign(new Error(err.message),{code:err.code}))}return}
    if(m.type==='error'){this.state.error=(m as any).message;this.state.status=(m as any).fatal?'error':'error';this.emit()}
  }
  private applyDelta(d:BroadcastDelta){if(!this.state.snapshot||d.revision<=this.state.revision)return;if(d.revision!==this.state.revision+1){this.buffered.set(d.revision,d);this.resync();return}this.merge(d);this.applyBuffered();this.emit()}
  private merge(d:BroadcastDelta){const s=this.state.snapshot!;Object.assign(s,{revision:d.revision,program:{...s.program,...d.program}});if(d.program?.clock){const last=this.clockHistory[this.clockHistory.length-1];const clock=d.program.clock as BroadcastClockState;if(!last||last.clock!==clock){this.clockHistory.push({at:d.effectiveMs,clock});if(this.clockHistory.length>64)this.clockHistory.shift()}}if(d.broadcastOptions)s.options={...s.options,broadcast:d.broadcastOptions};if(s.stream==='crew'&&d.stream==='crew'){s.lanes=d.lanes;if(d.crew)s.crew=d.crew;if(d.production)s.production={...s.production,...d.production};if(d.desk)s.history={...s.history,desk:[...s.history.desk,...d.desk]};if(d.feed)s.history={...s.history,feed:[...s.history.feed,...d.feed]}}if(d.acceptedOp&&!this.state.ops.some(op=>op.revision===d.acceptedOp!.revision)){this.state.ops.push(d.acceptedOp);this.state.ops.sort((a,b)=>a.revision-b.revision)}this.state.revision=d.revision}
  private applyBuffered(){while(this.buffered.has(this.state.revision+1)){const d=this.buffered.get(this.state.revision+1)!;this.buffered.delete(d.revision);this.merge(d)}for(const rev of [...this.buffered.keys()])if(rev<=this.state.revision)this.buffered.delete(rev);if(this.buffered.size)this.resync()}
  private resync(){const now=this.timers.now();if(now-this.resyncAt<1000)return;this.resyncAt=now;this.sendRaw({type:'broadcast-resync'})}
  /** The room rejected these actions before applying them because its write epoch rotated. A fresh snapshot
   *  carries the new epoch, so re-send the same action once instead of dropping the user's edit. */
  private retryStaleEpochs(snap: Extract<BroadcastSnapshot,{stream:'crew'}>):void{
    for(const p of this.pending.values()){
      if(!p.epochStale)continue;
      p.epochStale=false;
      p.tries=0;
      p.msg={...p.msg,epoch:snap.writeEpoch,bases:{
        ...p.msg.bases,
        ...Object.fromEntries(Object.keys(p.msg.bases).flatMap(k=>k in snap.lanes?[[k,snap.lanes[k as keyof BroadcastLaneRevisions]]]:[])),
      }};
      this.sendRaw(p.msg);
    }
  }
  send(op:BroadcastOp,bases:Partial<BroadcastLaneRevisions>={}):Promise<{revision:number}>{if(this.state.connection==='viewer')return Promise.reject(new Error('Viewers cannot send broadcast ops.'));const snapshot=this.state.snapshot;if(!snapshot||snapshot.stream!=='crew')return Promise.reject(new Error('Broadcast is not connected.'));const opId=makeId();const msg={type:'broadcast-op' as const,opId,epoch:snapshot.writeEpoch,bases:{...Object.fromEntries(lanesForBroadcastOp(op).map(k=>[k,snapshot.lanes[k]])),...bases},op};return new Promise((resolve,reject)=>{this.pending.set(opId,{msg,resolve,reject});this.sendRaw(msg)})}
  close(){this.closed=true;this.timers.clearInterval(this.pingTimer);this.ws?.close();this.state.status='closed';this.emit()}
}
