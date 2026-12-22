import counties from './counties.json';
import { clamp, hashSeed, makeRng, type RNG } from './rng';
import type { Candidate, Contest, Env, Kind, Party, Poll, Rival, Scenario, SetupOptions, Unit } from './types';
import { FIRST_NAMES, ISSUES, LAST_NAMES, POLLSTERS, REGIONS, STATES, type StateInfo } from './data';

type County = [string,string,number,number,number,string?,([number|null,number|null,number|null,number|null]|null)?];
const COUNTY_DATA = counties as unknown as Record<string, County[]>;
const famous = new Set('Biden Trump Harris Obama Clinton Bush Pelosi McConnell Sanders Warren Cruz DeSantis Newsom Romney Cheney Reagan Kennedy Nixon Carter Gore Kerry Obama Giuliani Pence'.split(' '));
const partyColor: Record<Party,string> = { D:'#3488dc',R:'#e34d4d',I:'#9b68c7',L:'#e5b944',G:'#45a875',O:'#8992a1' };
export function partyName(p: Party): string { return ({D:'Democratic',R:'Republican',I:'Independent',L:'Libertarian',G:'Green',O:'Other'} as Record<Party,string>)[p]; }
export function partyColorFor(p: Party): string { return partyColor[p]; }
export { partyColor };

export function electionDate(year: number): Date {
  const d = new Date(Date.UTC(year, 10, 1));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDate() === 1) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}

function name(r: RNG): {name:string;last:string} {
  let last = r.pick(LAST_NAMES); let tries=0;
  while (famous.has(last) && tries++ < 20) last=r.pick(LAST_NAMES);
  return {last,name:`${r.pick(FIRST_NAMES)} ${last}`};
}
function candidate(r:RNG, party:Party, extra:Partial<Candidate>={}):Candidate { return {...name(r),party,...extra}; }
function sharesFromMargin(margin:number, others:number[]):number[] {
  const rem=1-others.reduce((a,b)=>a+b,0), d=clamp(.5+margin/200, .015, .985);
  return [d*rem,(1-d)*rem,...others];
}
function normalize(a:number[]):number[] { const t=a.reduce((x,y)=>x+Math.max(.001,y),0); return a.map(x=>Math.max(.001,x)/t); }
function allocate(total:number, shares:number[]):number[] {
  const raw=shares.map(s=>Math.max(0,s)*total), out=raw.map(Math.floor);
  let left=Math.round(total)-out.reduce((a,b)=>a+b,0);
  const order=raw.map((v,i)=>[v-out[i],i] as const).sort((a,b)=>b[0]-a[0]);
  for(let i=0;i<left;i++) out[order[i%order.length][1]]++;
  return out;
}
function sum(a:number[]):number { return a.reduce((x,y)=>x+y,0); }
function withFips(f:string|undefined,u:Unit,h?:Unit['history']):Unit{ if(f) u.fips=f; if(h) u.history=h; return u; }
function buildUnits(state:StateInfo, cands:Candidate[], margin:number, indepShare:number, env:Env, r:RNG, shared?:{units:Unit[];margins:number[]}):Unit[] {
  if(shared) return shared.units.map((u,i)=>withFips(u.fips,makeUnit(u.name,u.expected,u.urban,u.batches.map(b=>({t:b.t,type:b.type,fraction:sum(b.votes)/Math.max(1,u.batches.reduce((s,x)=>s+sum(x.votes),0))})),shared.margins[i],state,cands,indepShare,env,r),u.history));
  const rows=COUNTY_DATA[state.abbr] ?? [[state.name,'County',state.turnout*1000,0,0] as County];
  const logs=rows.map(x=>Math.log(Math.max(1,x[2]))), min=Math.min(...logs), max=Math.max(...logs);
  const hv=rows.filter(x=>x[6]&&x[6][3]), ratio=hv.length?sum(hv.map(x=>x[6]![3]!))/sum(hv.map(x=>x[2])):.42;
  const weights=rows.map((x,i)=>(x[6]&&x[6][3]?x[6][3]:x[2]*ratio)*Math.exp(r.normal(0,.05)));
  const wsum=sum(weights), units:Unit[]=[], margins:number[]=[];
  const urbanMean=sum(weights.map((w,i)=>w*((logs[i]-min)/(max-min||1))))/wsum;
  const slope=r.normal(40,10)* (Math.abs(state.lean)>30?.45:1);
  const priorRaw=rows.map((x,i)=>x[6]&&x[6][2]!=null?x[6][2]+r.normal(0,.8):state.lean+slope*((logs[i]-min)/(max-min||1)-urbanMean)+r.normal(0,7));
  const priorMean=sum(priorRaw.map((m,i)=>m*weights[i]))/wsum;
  for(let i=0;i<rows.length;i++) {
    const [county,,pop]=rows[i], urban=(logs[i]-min)/(max-min||1), expected=Math.max(800,Math.round(state.turnout*1000*weights[i]/wsum));
    const priorM=priorRaw[i]+state.lean-priorMean, trueM=priorM+(margin-state.lean)+r.normal(0,3)+r.normal(0,2.5)*(urban-urbanMean);
    const baseOther=cands.slice(2).map(c=>c.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):c.party==='L'?.012:c.party==='G'?.005:.002);
    const prior=sharesFromMargin(priorM,baseOther), truth=sharesFromMargin(trueM,baseOther);
    const p=state.count, early=p.earlyShare, late=p.lateShare, eday=1-early-late;
    const parts:{type:0|1|2;fraction:number;time:number}[]=[];
    const sizeFactor=.35+.65*urban;
    const mailFirst=r.chance(p.mailFirstProb);
    const firstDelay=p.first+(1-urban)*p.first*.35+r.range(0,Math.max(2,p.first*.25));
    const bulkDelay=p.bulk*(.35+.65*urban);
    if(mailFirst) parts.push({type:0,fraction:early,time:firstDelay});
    const nDay=state.central&&i<3?1:r.int(1,Math.min(6,1+Math.floor(urban*5)));
    for(let j=0;j<nDay;j++) parts.push({type:1,fraction:eday/nDay,time:r.range(Math.max(p.first,firstDelay),Math.max(p.first+1,bulkDelay))});
    if(!mailFirst) parts.push({type:0,fraction:early,time:r.range(Math.max(p.first,bulkDelay*.65),Math.max(p.first+1,bulkDelay*1.12))});
    const nLate=r.int(1,3); for(let j=0;j<nLate;j++) parts.push({type:2,fraction:late/nLate,time:r.range(bulkDelay*1.1,p.tail)});
    if(state.central&&i<3) { const day=parts.filter(x=>x.type===1); if(day.length>1) { day.splice(1); day[0].fraction=eday; } }
    const es=clamp(env.earlyShift/100+r.normal(0,.015),-.28,.28), ls=r.normal(.015,.04), ds=clamp(-(early*es+late*ls)/Math.max(.1,eday),-.3,.3);
    const unitParts=parts.map(part=>({t:Math.min(30000,Math.round((state.close-18)*60+part.time)),type:part.type,fraction:part.fraction}));
    const unit=makeUnit(county,expected,urban,unitParts,trueM,state,cands,indepShare,env,r,prior,truth,[es,ds,ls]);
    if(rows[i][5]) unit.fips=rows[i][5];
    if(rows[i][6]) unit.history=[rows[i][6]![0],rows[i][6]![1],rows[i][6]![2]];
    units.push(unit); margins.push(trueM);
  }
  return units;
}
function makeUnit(unitName:string, expected:number, urban:number, parts:{t:number;type:0|1|2;fraction:number}[], margin:number, state:StateInfo, cands:Candidate[], indepShare:number, env:Env, r:RNG, givenPrior?:number[], truthGiven?:number[], tilts:[number,number,number]=[env.earlyShift/100,0,0]):Unit {
  const other=cands.slice(2).map(c=>c.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):c.party==='L'?.012:c.party==='G'?.005:.002);
  const truth=truthGiven??sharesFromMargin(margin,other), prior=givenPrior??sharesFromMargin(state.lean,other);
  const batches=parts.map(p=>{ const s=truth.slice(); const t=tilts[p.type]; s[0]+=t/2;s[1]-=t/2; const noisy=s.map((v,i)=>v+r.normal(0,.006+(1-p.fraction)*.018)*(i<2?(i===0?1:-1):1)); return {t:p.t,type:p.type,votes:allocate(Math.max(1,Math.round(expected*p.fraction)),normalize(noisy))}; }).sort((a,b)=>a.t-b.t);
  const total=sum(batches.map(b=>sum(b.votes)));
  return {name:unitName,expected:Math.max(1,Math.round(expected*(1+r.normal(0,.03)-( ['CA','AZ','NV','WA','OR','UT','AK'].includes(state.abbr)?.06:0)))),expShare:[state.count.earlyShare,1-state.count.earlyShare-state.count.lateShare,state.count.lateShare],prior,urban,batches,rep:Array(cands.length).fill(0),repT:[Array(cands.length).fill(0),Array(cands.length).fill(0),Array(cands.length).fill(0)],done:0,total:0};
}
function addContest(state:StateInfo,kind:Kind,label:string,title:string,ev:number,cands:Candidate[],units:Unit[],trueMargin:number,r:RNG,rivals:Rival[],env:Env):Contest {
  const finalVotes=Array(cands.length).fill(0); for(const u of units)for(const b of u.batches)b.votes.forEach((v,i)=>finalVotes[i]+=v);
  const winner=finalVotes.indexOf(Math.max(...finalVotes));
  const margins=[finalVotes[0],finalVotes[1]], margin=(margins[0]-margins[1])/Math.max(1,margins[0]+margins[1])*100;
  const pollCount=kind==='HOU'?(Math.abs(margin)<7?r.int(0,3):0):Math.abs(margin)<4?r.int(kind==='SEN'?4:6,kind==='SEN'?10:14):Math.abs(margin)<8?r.int(3,6):Math.abs(margin)<15?r.int(1,3):r.int(0,1);
  const polls:Poll[]=[]; for(let i=0;i<pollCount;i++){const n=r.int(400,1800), bias=env.pollBias+r.normal(0,2)+r.normal(0,100/Math.sqrt(n));const ps=sharesFromMargin(margin+bias,cands.slice(2).map(c=>c.party==='I'?.025:c.party==='L'?.012:.005));polls.push({pollster:r.pick(POLLSTERS),daysOut:r.int(1,40),n,pop:r.pick(['LV','RV','A'] as const),shares:ps,undecided:r.range(.025,.12)});}
  let pavg:number[]|null=null; if(polls.length){pavg=Array(cands.length).fill(0);let denom=0;for(const p of polls){const w=Math.sqrt(p.n)/(1+p.daysOut*.06);denom+=w;p.shares.forEach((v,i)=>pavg![i]+=w*v);}pavg=pavg.map(x=>x/denom);}
  const priorState=Array(cands.length).fill(0); for(const u of units)u.prior.forEach((v,i)=>priorState[i]+=(u.expected*v)); const pt=sum(units.map(u=>u.expected)); for(let i=0;i<priorState.length;i++)priorState[i]/=Math.max(1,pt);
  const preExpect=normalize(pavg?pavg.map((x,i)=>.65*x+.35*(priorState[i]??0)):priorState.map((x,i)=>x+(i===0?env.nat/200: i===1?-env.nat/200:0)+r.normal(0,.025)));
  const preMargin=(preExpect[0]-preExpect[1])*100, abs=Math.abs(preMargin), rating=abs<2?'Toss-up':abs<5?'Lean':abs<10?'Likely':'Safe';
  const exitShares=sharesFromMargin(margin+env.exitBias+r.normal(0,3.2),cands.slice(2).map(c=>c.party==='I'?.025:c.party==='L'?.012:.005));
  const totalBatches=units.reduce((n,u)=>n+u.batches.length,0);
  return {id:`${kind}-${label.replace(/[^A-Z0-9-]/gi,'-')}`,kind,state:state.abbr,stateName:state.name,label,title,ev,closeT:(state.close-18)*60,cands,units,unitWord:kind==='HOU'||kind==='PRES_CD'?'precincts':'counties',finalVotes,winner,priorState,shiftHat:[env.earlyShift/100+r.normal(0,.02),r.normal(0,.02),r.normal(0,.02)],preSd:polls.length ? .025 : .055,polls,pollAvg:pavg,exit:kind==='HOU'?null:{shares:exitShares,n:r.int(300,1500)},rating,ratingParty:preExpect[0]>=preExpect[1]?'D':'R',preExpect,weight:kind==='PRES'?40+3*ev:kind==='PRES_CD'?40:kind==='SEN'?150:25,open:false,incumbentParty:r.chance(.6)?r.pick(['D','R'] as const):null,votes:Array(cands.length).fill(0),total:0,unitsStarted:0,unitsDone:0,pctIn:0,model:null,hist:[],dirty:false,started:false,rivalCalls:Array(rivals.length).fill(null),rivalPending:Array(rivals.length).fill(null),readyAlerted:false,firstAlerted:false};
}

export function generateScenario(opts:SetupOptions):Scenario {
  const r=makeRng(hashSeed(opts.seed)); r.int(0,8); const year=2028; // 2024 and 2020 are then the two previous presidential elections
  const archetype=r.weighted(['Knife-edge','Blue wave','Red wave','Polling miss','Third-party shake-up','Realignment','Split decision'],[28,12,12,12,12,12,12]);
  let nat=0,pollBias=r.normal(0,2),houseDelta=r.normal(0,1.5),indep:{on:boolean;name:string;home:string;share:number}|null=null;
  if(archetype==='Knife-edge')nat=r.normal(0,1.2); if(archetype==='Blue wave')nat=r.range(5,10);if(archetype==='Red wave')nat=r.range(-10,-5);
  if(archetype==='Polling miss'){nat=r.normal(0,3);pollBias=r.pick([-1,1])*r.range(3.5,6);} if(archetype==='Third-party shake-up'){nat=r.normal(0,3);const n=name(r);indep={on:true,name:n.name,home:r.pick(STATES).abbr,share:r.range(.08,.2)};}
  if(archetype==='Realignment')nat=r.normal(0,3.5);if(archetype==='Split decision'){nat=r.normal(0,3);houseDelta=r.pick([-1,1])*r.range(4,7);}
  const incumbentParty=r.pick(['D','R'] as const), earlyShift=r.normal(6,5), exitBias=r.normal(.8,1.5), approval=r.int(36,60);
  const topIssues=r.shuffle(ISSUES.slice()).slice(0,6).map(name=>({name,pct:0}));let rem=100;topIssues.forEach((x,i)=>{x.pct=i===5?rem:r.int(8,Math.max(8,rem-8*(5-i)));rem-=x.pct;});
  const env:Env={year,archetype,headline:r.pick(['A divided electorate weighs the economy and public services.','Voters enter election day focused on household costs.','A close national contest puts turnout in the spotlight.','Campaigns make a final case on jobs, health care and change.']),nat,houseDelta,pollBias,exitBias,earlyShift,approval,incumbentParty,indep,topIssues,nationalPoll:{d:clamp(50+nat/2+pollBias/2+r.normal(0,1.2),25,70),r:0,other:0,generic:clamp(nat+houseDelta+r.normal(0,2),-25,25)}};
  env.nationalPoll.r=clamp(100-env.nationalPoll.d-r.range(1,4),20,70);env.nationalPoll.other=100-env.nationalPoll.d-env.nationalPoll.r;
  const aiRivals:Rival[]=[0,1,2].map((_,i)=>({name:['Beacon News','Meridian Network','Liberty Net'][i],short:['Beacon','Meridian','Liberty'][i],boldness:r.range(.985,.9995),delay:r.range(2,12)}));
  const humanRivals:Rival[]=(opts.humanRivals??[]).map(n=>({human:true,name:n,short:n.slice(0,10),boldness:2,delay:0}));
  const rivals:Rival[]=[...humanRivals,...aiRivals.slice(0,opts.aiRivalCount??3)];
  const contests:Contest[]=[];const stateMargins=new Map<string,number>(),sharedGeo=new Map<string,{units:Unit[];margins:number[]}>();
  const k=archetype==='Realignment'?r.range(.55,.75):1, trends=Object.fromEntries(REGIONS.map(x=>[x,r.normal(0,archetype==='Realignment'?4.5:1.3)]));
  for(const s of STATES){const m=k*s.lean+(nat+1.5)+trends[s.region]+r.fat(0,3.5);stateMargins.set(s.abbr,m);}
  const presNames=[candidate(r,'D'),candidate(r,'R')]; if(indep)presNames.push({...name(r),party:'I',caucus:r.pick(['D','R'] as const)});else if(r.chance(.55))presNames.push(candidate(r,'L'));if(r.chance(.3))presNames.push(candidate(r,'G'));
  if(opts.modes.pres) for(const s of STATES){const m=stateMargins.get(s.abbr)!;const units=buildUnits(s,presNames,m,indep?.share??.012,env,r);const margins=units.map(u=>(u.prior[0]-u.prior[1])*100+m-s.lean);sharedGeo.set(s.abbr,{units:units.map(u=>({...u,batches:u.batches.map(b=>({...b,votes:[...b.votes]}))})),margins});contests.push(addContest(s,'PRES',s.abbr,`${s.name} — President`,s.abbr==='ME'||s.abbr==='NE'?2:s.ev,presNames,units,m,r,rivals,env));}
  if(opts.modes.pres) for(const abbr of ['ME','NE']){const s=STATES.find(x=>x.abbr===abbr)!;const seats=s.house;const cdMargins:Array<number>=[];for(let i=0;i<seats;i++)cdMargins.push(s.lean+r.normal(0,seats<=3?7:12));const mean=cdMargins.reduce((a,b)=>a+b,0)/seats;cdMargins.forEach((x,i)=>{const m=x-mean+s.lean+stateMargins.get(abbr)!-s.lean+r.normal(0,2.5);const c=[candidate(r,'D'),candidate(r,'R')],u=buildUnits(s,c,m,0,env,r);contests.push(addContest(s,'PRES_CD',`${abbr}-${i+1}`,`${s.name} ${i+1} — President`,1,c,u,m,r,rivals,env));});}
  if(opts.modes.sen){const chosen=new Set(r.shuffle(STATES.slice()).slice(0,r.int(32,36)).map(s=>s.abbr));for(const s of STATES)if(chosen.has(s.abbr)){const margin=stateMargins.get(s.abbr)!*.85+s.lean*.15+r.normal(0,4.5)+(r.chance(.6)?(r.chance(.5)?3:-3):0)+r.normal(0,1.5);const incumbent=r.chance(.6)?r.pick(['D','R'] as const):null;const c=[candidate(r,'D',{incumbent:incumbent==='D'}),candidate(r,'R',{incumbent:incumbent==='R'})];const viableI=r.chance(.12),iShare=viableI?r.range(.12,.4):0;if(viableI)c.push({...candidate(r,'I',{caucus:r.pick(['D','R'] as const)} )});else if(r.chance(.7))c.push(candidate(r,'L'));const geo=sharedGeo.get(s.abbr);const units=geo?buildUnits(s,c,margin,iShare,env,r,geo):buildUnits(s,c,margin,iShare,env,r);contests.push(addContest(s,'SEN',s.abbr,`${s.name} — Senate`,0,c,units,margin,r,rivals,env));}}
  if(opts.modes.hou){for(const s of STATES){const seats=s.house;if(!seats)continue;let ds=Array.from({length:seats},()=>r.normal(0,seats<=3?7:12));const avg=ds.reduce((a,b)=>a+b,0)/seats;ds=ds.map(x=>s.lean+x-avg);if(seats>2&&r.chance(.4)){const disadvantaged=s.lean>=0?'R':'D',sign=disadvantaged==='D'?1:-1;for(let i=0;i<Math.ceil(seats*.25);i++)ds[i]=sign*35+r.normal(0,3);const dmean=ds.reduce((a,b)=>a+b,0)/seats;ds=ds.map(x=>x-dmean+s.lean);}
    const timeline=buildUnits(s,[candidate(r,'D'),candidate(r,'R')],s.lean,0,env,r);
    for(let j=0;j<seats;j++){const margin=.8*(ds[j]+stateMargins.get(s.abbr)!-s.lean)+env.houseDelta+(r.chance(.88)?r.pick([-3,3]):0)+r.normal(0,3.5),incumbent=r.chance(.88)?r.pick(['D','R'] as const):null,c=[candidate(r,'D',{incumbent:incumbent==='D'}),candidate(r,'R',{incumbent:incumbent==='R'})];if(r.chance(.3))c.push(candidate(r,'L'));if(r.chance(.025))c.push(candidate(r,'I'));const chunks=r.int(3,5),rows=COUNTY_DATA[s.abbr]??[[s.name,'County',s.turnout*1000,0,0] as County], units:Unit[]=[];for(let z=0;z<chunks;z++){const county=rows[(j*chunks+z)%rows.length][0];const expected=Math.max(500,Math.round(s.turnout*1000/seats/chunks));const profile=timeline[(j*chunks+z)%timeline.length];const parts=profile.batches.map(b=>({t:b.t,type:b.type,fraction:sum(b.votes)/Math.max(1,profile.batches.reduce((v,x)=>v+sum(x.votes),0))}));const u=makeUnit(`${county} (part)`,expected,profile.urban,parts,margin,s,c,0,env,r);units.push(u);}contests.push(addContest(s,'HOU',`${s.abbr}-${String(j+1).padStart(2,'0')}`,`${s.abbr}-${String(j+1).padStart(2,'0')} — House`,0,c,units,margin,r,rivals,env));}}
  }
  const seatWinner=r.chance(.5)?'D':'R';let dHold=0,rHold=0,iHoldD=0,iHoldR=0;for(let i=0;i<66;i++){const p=r.chance(.5)?'I':r.chance(.5)?'D':'R';if(p==='D')dHold++;else if(p==='R')rHold++;else if(r.chance(.55))iHoldD++;else iHoldR++;}
  const senBase={dHold,rHold,iHoldD,iHoldR,up:opts.modes.sen?contests.filter(c=>c.kind==='SEN').length:0,vpParty:seatWinner as 'D'|'R'};
  const order:Record<Kind,number>={PRES:0,PRES_CD:1,SEN:2,HOU:3};contests.sort((a,b)=>order[a.kind]-order[b.kind]||a.closeT-b.closeT||a.id.localeCompare(b.id));
  return {playMode:opts.playMode??'live',turnMinutes:opts.turnMinutes??2,seed:opts.seed,env,contests,rivals,senBase,modes:opts.modes,network:opts.network,assist:opts.assist,endT:Math.max(0,...contests.flatMap(c=>c.units.flatMap(u=>u.batches.map(b=>b.t))))};
}
