import assert from 'node:assert/strict';
import { BroadcastClient } from '../src/ui/mp/broadcast-client';

// Node has no sessionStorage/localStorage everywhere (CI's doesn't): give the client in-memory ones.
const stored = new Map<string, string>();
const storedLocal = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } };
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => storedLocal.get(k) ?? null, setItem: (k: string, v: string) => { storedLocal.set(k, v); }, removeItem: (k: string) => { storedLocal.delete(k); } };

class FakeSocket {
  readyState=1; onopen:(()=>void)|null=null; onmessage:((e:{data:unknown})=>void)|null=null; onclose:(()=>void)|null=null; onerror:(()=>void)|null=null; sent:any[]=[];
  send(s:string){this.sent.push(JSON.parse(s))} close(){this.readyState=3;this.onclose?.()}
  receive(m:any){this.onmessage?.({data:JSON.stringify(m)})}
}
let now=10_000; const sockets:FakeSocket[]=[]; const timers:any={now:()=>now,setTimeout:(f:()=>void)=>{f();return 1},setInterval:()=>1,clearInterval:()=>{}};
const make=(connection:'crew'|'viewer'='crew')=>{const c=new BroadcastClient('ABCDE','Tester',connection,'invite',()=>{const s=new FakeSocket();sockets.push(s);return s},timers);const s=sockets.at(-1)!;s.onopen?.();return {c,s}};
const program:any={live:false,clock:{},picture:{kind:'auto'},resolvedShot:{},shotTransition:null,activeOverlay:null,lowerThird:{},banners:[],crawl:{},airedProjections:{},activeGraphicProjections:[]};
const snap=(revision=1):any=>({type:'broadcast-snapshot',stream:'crew',revision,serverMs:now,options:{},program,lanes:{picture:1,graphics:2,producer:3,desk:4,clock:5,crew:6},writeEpoch:'epoch',crew:{},production:{waitingOverlays:[],playlist:{items:[]},pins:[],watchlist:[],suggestions:[],holdRules:{}},history:{desk:[],feed:[]}});
const delta=(revision:number,patch:any={}):any=>({type:'broadcast-delta',stream:'crew',revision,effectiveMs:now,t:1,lanes:{},...patch});

{
 const {c,s}=make();s.receive(snap());s.receive(delta(2,{program:{live:true}}));s.receive(delta(2,{program:{live:false}}));assert.equal(c.getState().snapshot!.program.live,true);assert.equal(c.getState().revision,2);
}
{
 now=20_000;const {c,s}=make();s.receive(snap());s.receive(delta(3));assert.equal(s.sent.filter(m=>m.type==='broadcast-resync').length,1);s.receive(delta(4));assert.equal(s.sent.filter(m=>m.type==='broadcast-resync').length,1);s.receive(delta(2));assert.equal(c.getState().revision,4);
}
{
 const {c,s}=make();s.receive(snap());const p=c.send({kind:'play',playing:true});const op=s.sent.find(m=>m.type==='broadcast-op');assert.equal(op.bases.clock,5);s.receive({type:'broadcast-ack',opId:op.opId,revision:2});assert.deepEqual(await p,{revision:2});
 const p2=c.send({kind:'play',playing:false});const op2=s.sent.at(-1);s.receive({type:'broadcast-error',opId:op2.opId,code:'conflict',message:'stale',lanes:{clock:7}});assert.equal(s.sent.at(-1).opId,op2.opId,'a conflict re-sends the same op');assert.equal(s.sent.at(-1).bases.clock,7,'with the current room base');s.receive({type:'broadcast-error',opId:op2.opId,code:'forbidden',message:'no',lanes:{}});await assert.rejects(p2,/no/);
}
{
 const {c,s}=make();s.receive(snap());const p=c.send({kind:'play',playing:true});const original=s.sent.at(-1);
 s.receive({type:'broadcast-error',opId:original.opId,code:'stale-epoch',message:'Write epoch expired. Send a fresh action after resync.',lanes:{clock:7}});
 assert.equal(s.sent.filter(m=>m.type==='broadcast-op').length,1,'a stale epoch does not blindly re-send before the fresh snapshot');
 assert.ok(s.sent.some(m=>m.type==='broadcast-resync'),'a stale epoch asks the room for a fresh snapshot');
 s.receive({...snap(7),writeEpoch:'epoch-2'});
 const retried=s.sent.filter(m=>m.type==='broadcast-op').at(-1);
 assert.equal(retried.opId,original.opId,'the rejected action is retried once after resync');
 assert.equal(retried.epoch,'epoch-2','the retry carries the fresh write epoch');
 assert.deepEqual(retried.op,original.op,'the retry sends the same action');
 const beforeAck=s.sent.filter(m=>m.type==='broadcast-op').length;
 s.receive({...snap(7),serverMs:now+5,writeEpoch:'epoch-2'});
 assert.equal(s.sent.filter(m=>m.type==='broadcast-op').length,beforeAck,'a second snapshot before the ack does not send the action twice');
 s.receive({type:'broadcast-ack',opId:original.opId,revision:8});
 assert.deepEqual(await p,{revision:8});
}
{
 const {c,s}=make();s.receive(snap());const p=c.send({kind:'play',playing:true});const original=s.sent.at(-1);s.close();const s2=sockets.at(-1)!;s2.onopen?.();assert.deepEqual(s2.sent.at(-1),original);
 s2.receive({type:'broadcast-welcome',connection:'crew',you:'m1',resumeCredential:'resume'});assert.equal(sessionStorage.getItem('dd-broadcast-ABCDE'),'resume');s2.close();sockets.at(-1)!.onopen?.();assert.equal(sockets.at(-1)!.sent.find(m=>m.type==='join').broadcast.credential,'resume');
 const s3=sockets.at(-1)!;
 s2.receive({type:'broadcast-error',opId:original.opId,code:'stale-epoch',message:'stale',lanes:{}});
 assert.ok(s3.sent.some(m=>m.type==='broadcast-resync'),'a stale epoch after reconnect asks for a fresh snapshot');
 s3.receive({...snap(2),writeEpoch:'epoch-2'});
 const retried=s3.sent.filter(m=>m.type==='broadcast-op').at(-1);
 assert.equal(retried.opId,original.opId,'the pending action survives a stale epoch after reconnect');
 assert.equal(retried.epoch,'epoch-2','the reconnect retry uses the new write epoch');
 s3.receive({type:'broadcast-ack',opId:original.opId,revision:2});
 assert.deepEqual(await p,{revision:2});
}
{
 const {c,s}=make();s.receive(snap());(c as any).pingAt=now-10;s.receive({type:'pong',serverMs:now+100});now+=10;(c as any).pingAt=now;s.receive({type:'pong',serverMs:now+5});assert.equal(c.serverNow(),now+5);assert.equal(c.playoutNow(),now-745);
}
{
 const {c,s}=make('viewer');s.receive({...snap(),stream:'public',revision:1});await assert.rejects(c.send({kind:'play',playing:true}),/Viewers/);
}
{
 const {c,s}=make();s.receive(snap(2));const op=(revision:number)=>({revision,effectiveMs:revision,t:0,memberId:'m',opId:`o${revision}`,op:{kind:'play' as const,playing:true}});
 s.receive({type:'broadcast-log',fromIndex:0,ops:[op(1),op(2)],done:false});s.receive({type:'broadcast-log',fromIndex:2,ops:[op(3)],done:true});s.receive(delta(3,{acceptedOp:op(3)}));s.receive(delta(4,{acceptedOp:op(4)}));assert.deepEqual(c.getState().ops.map(o=>o.revision),[1,2,3,4]);assert.equal(c.getState().logReady,true);
 s.receive(snap(4));assert.deepEqual(c.getState().ops,[]);assert.equal(c.getState().logReady,false);s.receive({type:'broadcast-log',fromIndex:0,ops:[op(3),op(4)],done:true});assert.deepEqual(c.getState().ops.map(o=>o.revision),[3,4]);
}
// A delayed pong for an older ping must not poison the measured server clock offset: the old code
// reused the latest ping time, so a stale response became a low-RTT sample and could freeze the
// playout clock (issue #177).
{
  now = 100_000;
  const { c, s } = make();
  s.receive(snap());
  (c as any).ping();
  const firstPing = s.sent.filter(m => m.type === 'ping').at(-1);
  now += 5_000;
  (c as any).ping();
  const secondPing = s.sent.filter(m => m.type === 'ping').at(-1);
  now += 50;
  s.receive({ type: 'pong', serverMs: firstPing.clientMs + 20, clientMs: firstPing.clientMs });
  assert.ok(Math.abs(c.serverNow() - now) < 500,
    `a delayed pong for an old ping does not corrupt the clock offset (serverNow ${c.serverNow()}, now ${now})`);
  assert.equal(s.sent.filter(m => m.type === 'ping').at(-1).clientMs, secondPing.clientMs);
  s.receive({ type: 'pong', serverMs: secondPing.clientMs + 10, clientMs: secondPing.clientMs });
  assert.ok(Math.abs(c.serverNow() - now) < 500, 'the current pong keeps the clock offset accurate');
}
// The visible playing/speed state follows the same playout-delayed segment as the clock time. A hold
// delta that arrived 750 ms early must not label the header Paused while the playout clock is still
// advancing to the stop at 60x (#178).
{
  now = 100_000;
  const { c, s } = make();
  s.receive(snap());
  s.receive(delta(2, { effectiveMs: now, program: { clock: { anchorMs: now, anchorT: 0, playing: true, speedIdx: 7, nextCapT: 600 } } }));
  const holdAt = now + 1_000;
  s.receive(delta(3, { effectiveMs: holdAt, program: { clock: { anchorMs: holdAt, anchorT: 600, playing: false, speedIdx: 7, nextCapT: null } } }));
  now = 101_200; // playout is 450 ms before the hold becomes effective
  const beforeHold = (c as unknown as { playoutClock?: () => { playing: boolean; speedIdx: number } | null }).playoutClock?.();
  assert.ok(beforeHold?.playing === true && beforeHold.speedIdx === 7,
    'the linked control room stays playing until the hold reaches playout time');
  now = 101_900; // playout has passed the hold effective time
  const atHold = (c as unknown as { playoutClock?: () => { playing: boolean; speedIdx: number } | null }).playoutClock?.();
  assert.ok(atHold?.playing === false, 'the linked control room shows Paused once the hold reaches playout time');
}
// Issue #155: reconnect after losing sessionStorage (reopened tab, dropped tab) uses the durable resume credential.
{
  now = 150_000; stored.clear(); storedLocal.clear();
  const first = make();
  first.s.receive({ type: 'broadcast-welcome', connection: 'crew', you: 'm1', resumeCredential: 'resume-local' });
  assert.equal(storedLocal.get('dd-broadcast-ABCDE'), 'resume-local', 'the resume credential is kept in localStorage');
  stored.clear();
  const reopened = new BroadcastClient('ABCDE', 'Tester', 'crew', 'invite', () => { const s = new FakeSocket(); sockets.push(s); return s; }, timers);
  const socket = sockets.at(-1)!;
  socket.onopen?.();
  assert.equal(socket.sent.find(m => m.type === 'join').broadcast.credential, 'resume-local', 'a reopened tab resumes the same member');
  reopened.close();
}
// Issue #155: broadcast-presence updates keep the crew list current (away/back, no ghost).
{
  now = 160_000;
  const { c, s } = make();
  s.receive(snap());
  const presence = {
    directorId: 'm1', backupDirectorId: null, clockControllerId: null,
    jobs: { graphics: 'm2', producer: null, anchor: null, desk: null },
    members: [{ id: 'm1', name: 'Owner', connected: true }, { id: 'm2', name: 'Crew B', connected: false }],
  };
  const crew = () => (c.getState().snapshot as unknown as { crew: typeof presence }).crew;
  s.receive({ type: 'broadcast-presence', crew: presence });
  assert.deepEqual(crew(), presence, 'presence replaces the crew list');
  s.receive({ type: 'broadcast-presence', crew: { ...presence, members: presence.members.map(m => ({ ...m, connected: true })) } });
  assert.equal(crew().members.find(m => m.id === 'm2')?.connected, true, 'a returning member reads connected');
}
console.log('Broadcast client passed: ordered deltas, buffering, resync limits, op results and retries, resume credentials, presence, clock samples, stale pongs, playout state, and viewer guard.');
