import counties from './counties.json';
import { clamp, hashSeed, makeRng, type RNG } from './rng';
import type { Candidate, Contest, Env, Kind, Party, Poll, Rival, Scenario, SetupOptions, Unit } from './types';
import { applyPresidentialNames, normalizePresidentialNames } from './candidate-names';
import { generatePrimaryScenario } from './primary';
import { applyV4SituationModifiers } from './modifiers-v4';
import { resolveRandomSetup, type ResolvedSetupOptions } from './random-night';
import { countyReportingParts } from './reporting';
import { houseCountyPieces, houseCountySpecs, houseDistrictIds } from './house-geography';
import { partitionUnitsByDistrict, type DistrictPiece } from './district-partition';
import { basisFor, conservedTypeShares, countyTilts, expectedModeTilts, fieldAt, makeModeRegime, makeSwingField, persistModeRegime, type ModeRegime, type SwingField } from './structure';
import { FIRST_NAMES, GOVERNOR_STATES_2028, ISSUES, LAST_NAMES, POLLSTERS, REGIONS, STATES, pickStation, type StateInfo } from './data';
import { consumeLegacyV4PollDraws, generateV4DeskInputs, makeV4PollWorld, type V4PollWorld } from './polling-v4';
import { applyShakeupDownBallot, applyShakeupTruth, type ShakeupFlavor, type ShakeupPlan } from './shakeup-v5';
import { varyCountingV6 } from './counting-v6';
import { varyCountingV7 } from './counting-v7';

type County = [string,string,number,number,number,string?,([number|null,number|null,number|null,number|null]|null)?];
const COUNTY_DATA = counties as unknown as Record<string, County[]>;
// State-level margin surprises use rare, wider draws so most states track their region while a few can break away.
const STATE_MARGIN_FAT_TAIL_PROBABILITY = 0.06;
const STATE_MARGIN_FAT_TAIL_MULTIPLIER = 2.3;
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
function presCountProfile(state:StateInfo):StateInfo['count'] {
  const early=Math.max(0,state.count.earlyShare),late=Math.max(0,state.count.lateShare),total=early+late;
  if(total<=.95)return {...state.count,earlyShare:early,lateShare:late};
  return {...state.count,earlyShare:early*.95/total,lateShare:late*.95/total};
}
function studentT4(r:RNG, sd:number):number {
  const chi2=Array.from({length:4},()=>r.normal()).reduce((total,value)=>total+value*value,0);
  return r.normal()*Math.sqrt(2)*sd/Math.sqrt(Math.max(.05,chi2));
}
type V4StoryKind='earlyVoteFlip'|'regionalSurge'|'pollingMiss'|'turnoutShock'|'photoFinish'|'lateBallotWindow';
type V4Story={kind:V4StoryKind;states:string[];magnitude:number;description:string;units?:string[]};
type V4StoryEffects={margin:Map<string,number>;earlyFlip:Map<string,{sign:number;magnitude:number}>;turnout:Map<string,number>;photoFinish:Map<string,number>;lateWindow:Map<string,number>;latePct:Map<string,number>;details:V4Story[]};
function drawV4Storylines(truthR:RNG,forecastMargins:Map<string,number>,expectedTilts:Map<string,number>,intensity:number):V4StoryEffects {
  const allKinds:V4StoryKind[]=['earlyVoteFlip','regionalSurge','pollingMiss','turnoutShock','photoFinish','lateBallotWindow'];
  const n=Math.max(0,Math.min(3,Math.round(truthR.range(0,3)*intensity))), kinds=truthR.shuffle(allKinds).slice(0,n), effects:V4StoryEffects={margin:new Map(),earlyFlip:new Map(),turnout:new Map(),photoFinish:new Map(),lateWindow:new Map(),latePct:new Map(),details:[]};
  const pickStates=(count:number)=>truthR.shuffle(STATES.slice()).slice(0,Math.min(count,STATES.length));
  for(const kind of kinds) {
    if(kind==='earlyVoteFlip') {
      const states=pickStates(truthR.int(1,4)), magnitude=truthR.range(6,14);
      for(const state of states)effects.earlyFlip.set(state.abbr,{sign:Math.sign(expectedTilts.get(state.abbr)??1)||1,magnitude});
      effects.details.push({kind,states:states.map(x=>x.abbr),magnitude,description:`Early/mail batches lean opposite the desk's expected tilt by ${magnitude.toFixed(1)} points; election-day batches compensate.`});
    } else if(kind==='regionalSurge') {
      const region=truthR.pick(REGIONS), states=STATES.filter(x=>x.region===region), magnitude=truthR.range(3,8)*truthR.pick([-1,1]);
      for(const state of states)effects.margin.set(state.abbr,(effects.margin.get(state.abbr)??0)+magnitude);
      effects.details.push({kind,states:states.map(x=>x.abbr),magnitude,description:`${region} shifts ${magnitude>0?'D':'R'} by ${Math.abs(magnitude).toFixed(1)} points versus forecast.`});
    } else if(kind==='pollingMiss') {
      const states=pickStates(truthR.int(1,3)), magnitude=truthR.range(4,9)*truthR.pick([-1,1]);
      for(const state of states)effects.margin.set(state.abbr,(effects.margin.get(state.abbr)??0)+magnitude);
      effects.details.push({kind,states:states.map(x=>x.abbr),magnitude,description:`Polls and forecast miss ${magnitude>0?'toward D':'toward R'} by ${Math.abs(magnitude).toFixed(1)} points.`});
    } else if(kind==='turnoutShock') {
      const states=pickStates(truthR.int(1,3)), magnitude=truthR.range(8,20)*truthR.pick([-1,1]), units:string[]=[];
      for(const state of states) { effects.turnout.set(state.abbr,magnitude); units.push(`${state.abbr}: highest-urban counties`); }
      effects.details.push({kind,states:states.map(x=>x.abbr),magnitude,description:`Highest-urban counties report ${magnitude>0?'more':'less'} turnout than expected.`,units});
    } else if(kind==='photoFinish') {
      const states=truthR.shuffle([...forecastMargins.keys()]).filter(abbr=>Math.abs(forecastMargins.get(abbr)??99)<18).slice(0,truthR.int(1,3));
      const magnitude=truthR.range(.05,.6), sign=truthR.pick([-1,1]);
      for(const abbr of states) effects.photoFinish.set(abbr,sign*magnitude);
      effects.details.push({kind,states,magnitude:sign*magnitude,description:`Final margin is pulled within ${magnitude.toFixed(2)} points; a late-reporting type-2 block is decisive.`,units:states.map(abbr=>`${abbr}: largest urban county, type 2 last`)});
    } else {
      const state=truthR.pick(STATES), magnitude=truthR.range(3,8), sign=truthR.pick([-1,1]), lean=truthR.range(20,40);
      effects.lateWindow.set(state.abbr,sign*lean);
      effects.latePct.set(state.abbr,magnitude);
      effects.details.push({kind,states:[state.abbr],magnitude:sign*lean,description:`A late type-2 block equal to ${magnitude.toFixed(1)}% of expected state turnout leans ${sign>0?'D':'R'} by ${lean.toFixed(1)} points versus the state result.`,units:[`${state.abbr}: largest urban county, type 2`]});
    }
  }
  return effects;
}
function appendStoryUnits(story:V4StoryEffects,kind:V4StoryKind,state:string,units:string[]):void {
  if(!units.length)return;
  const detail=story.details.find(item=>item.kind===kind&&item.states.includes(state));
  if(detail)detail.units=[...(detail.units??[]),...units];
}
function setStoryStateUnits(story:V4StoryEffects,kind:V4StoryKind,state:string,units:string[]):void {
  const detail=story.details.find(item=>item.kind===kind&&item.states.includes(state));
  if(detail)detail.units=[...(detail.units??[]).filter(unit=>!unit.startsWith(`${state}: `)),...units];
}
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
    const parts=countyReportingParts(p,urban,state.central,i,r);
    const es=clamp(env.earlyShift/100+r.normal(0,.015),-.28,.28), ls=r.normal(.015,.04), ds=clamp(-(early*es+late*ls)/Math.max(.1,eday),-.3,.3);
    const unitParts=parts.map(part=>({t:Math.min(30000,Math.round((state.close-18)*60+part.time)),type:part.type,fraction:part.fraction}));
    const unit=makeUnit(county,expected,urban,unitParts,trueM,state,cands,indepShare,env,r,prior,truth,[es,ds,ls]);
    if(rows[i][5]) unit.fips=rows[i][5];
    if(rows[i][6]) unit.history=[rows[i][6]![0],rows[i][6]![1],rows[i][6]![2]];
    units.push(unit); margins.push(trueM);
  }
  return units;
}
function makeUnit(unitName:string, expected:number, urban:number, parts:{t:number;type:0|1|2;fraction:number}[], margin:number, state:StateInfo, cands:Candidate[], indepShare:number, env:Env, r:RNG, givenPrior?:number[], truthGiven?:number[], tilts:[number,number,number]=[env.earlyShift/100,0,0], truthR:RNG=r, turnoutMultiplier=1, turnoutRelativeToEstimate=false, conserveMode=false):Unit {
  const other=cands.slice(2).map(c=>c.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):c.party==='L'?.012:c.party==='G'?.005:.002);
  const truth=truthGiven??sharesFromMargin(margin,other), prior=givenPrior??sharesFromMargin(state.lean,other);
  const estimate=turnoutRelativeToEstimate?Math.max(1,Math.round(expected*(1+r.normal(0,.03)-( ['CA','AZ','NV','WA','OR','UT','AK'].includes(state.abbr)?.06:0)))):expected;
  const modeShares=conserveMode?conservedTypeShares(truth[0]/Math.max(.0001,truth[0]+truth[1]),[0,1,2].map(type=>parts.filter(part=>part.type===type).reduce((total,part)=>total+part.fraction,0)) as [number,number,number],tilts):null;
  const batches=parts.map(p=>{ const s=truth.slice(); if(modeShares){const pair=truth[0]+truth[1];s[0]=pair*modeShares[p.type];s[1]=pair*(1-modeShares[p.type]);}else{const t=tilts[p.type];s[0]+=t/2;s[1]-=t/2;} const noisy=s.map((v,i)=>v+truthR.normal(0,.006+(1-p.fraction)*.018)*(i<2?(i===0?1:-1):1)); return {t:p.t,type:p.type,votes:allocate(Math.max(1,Math.round(estimate*turnoutMultiplier*p.fraction)),normalize(noisy))}; }).sort((a,b)=>a.t-b.t);
  const total=sum(batches.map(b=>sum(b.votes)));
  return {name:unitName,expected:turnoutRelativeToEstimate?estimate:Math.max(1,Math.round(expected*(1+r.normal(0,.03)-( ['CA','AZ','NV','WA','OR','UT','AK'].includes(state.abbr)?.06:0)))),expShare:[state.count.earlyShare,1-state.count.earlyShare-state.count.lateShare,state.count.lateShare],prior,urban,batches,rep:Array(cands.length).fill(0),repT:[Array(cands.length).fill(0),Array(cands.length).fill(0),Array(cands.length).fill(0)],done:0,total:0};
}
function buildPresUnitsV4(state:StateInfo,cands:Candidate[],forecastMargin:number,trueMargin:number,indepShare:number,env:Env,priorR:RNG,truthR:RNG,structureR:RNG,story:V4StoryEffects,slowCountStates:Set<string>,slowCountTailDraws:Map<string,number>,field:SwingField,fieldStateMean:number,regime:ModeRegime,turnoutPartisan:number):Unit[] {
  const rows=COUNTY_DATA[state.abbr] ?? [[state.name,'County',state.turnout*1000,0,0] as County];
  const logs=rows.map(x=>Math.log(Math.max(1,x[2]))), min=Math.min(...logs), max=Math.max(...logs);
  const hv=rows.filter(x=>x[6]&&x[6][3]), ratio=hv.length?sum(hv.map(x=>x[6]![3]!))/sum(hv.map(x=>x[2])):.42;
  const weights=rows.map(x=>(x[6]&&x[6][3]?x[6][3]:x[2]*ratio)*Math.exp(priorR.normal(0,.05)));
  const wsum=sum(weights), urbanMean=sum(weights.map((w,i)=>w*((logs[i]-min)/(max-min||1))))/wsum;
  const slope=priorR.normal(40,10)*(Math.abs(state.lean)>30?.45:1);
  const priorRaw=rows.map((x,i)=>x[6]&&x[6][2]!=null?x[6][2]+priorR.normal(0,.8):state.lean+slope*((logs[i]-min)/(max-min||1)-urbanMean)+priorR.normal(0,7));
  const priorMean=sum(priorRaw.map((m,i)=>m*weights[i]))/wsum;
  const units:Unit[]=[], scheduleOrder=truthR.shuffle(rows.map((_,i)=>i)), orderRank=new Map(scheduleOrder.map((index,rank)=>[index,rank]));
  const countProfile=presCountProfile(state), slowProbability=truthR.range(0,.2), firstFactor=truthR.range(.7,1.5), bulkFactor=truthR.range(.7,1.5);
  const slowCount=truthR.chance(slowProbability), tailDraw=truthR.range(.7,1.5), tailFactor=tailDraw*(slowCount?2:1), mailFirst=truthR.chance(countProfile.mailFirstProb);
  if(slowCount)slowCountStates.add(state.abbr);
  if(slowCount&&!slowCountTailDraws.has(state.abbr))slowCountTailDraws.set(state.abbr,tailDraw);
  for(let i=0;i<rows.length;i++) {
    const [county,,]=rows[i], urban=(logs[i]-min)/(max-min||1), expected=Math.max(800,Math.round(state.turnout*1000*weights[i]/wsum));
    const priorM=priorRaw[i]+forecastMargin-priorMean;
    const countyField=fieldAt(field,rows[i][5]), fieldDeviation=countyField-fieldStateMean;
    const countyNoise=structureR.fat(0,field.idiosyncraticSd,0.1,2.2);
    // Keep v4 schedule and ballot-noise draw positions stable. Structure uses a truth substream.
    truthR.normal();truthR.normal();
    const countyTruth=priorM+(trueMargin-forecastMargin)+fieldDeviation+(field.urbanGradient.get(state.abbr)??0)*(urban-urbanMean)+countyNoise;
    const other=cands.slice(2).map(c=>c.id==='shakeup-v5'?.025:c.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):c.party==='L'?.012:c.party==='G'?.005:.002);
    const prior=sharesFromMargin(priorM,other), truth=sharesFromMargin(countyTruth,other);
    const p=countProfile;
    const parts=countyReportingParts(p,urban,state.central,i,priorR), rank=orderRank.get(i)??i;
    const fractions=[0,0,0] as [number,number,number];
    for(const part of parts)fractions[part.type]+=Math.max(0,part.fraction);
    const fractionTotal=sum(fractions);
    const bulkTime=p.bulk*bulkFactor*(.35+.65*urban), firstTime=p.first*firstFactor*(1+(1-urban)*.35)+truthR.range(0,Math.max(2,p.first*firstFactor*.25));
    const mailTime=mailFirst?firstTime:Math.max(firstTime,bulkTime*truthR.range(.65,1.12));
    const orderOffset=rank*Math.max(1,p.bulk*bulkFactor/Math.max(1,rows.length)*.35);
    const flip=story.earlyFlip.get(state.abbr);
    truthR.normal();if(flip===undefined)truthR.normal();truthR.normal();
    const countyTilt=countyTilts(regime,state.abbr,state.lean,priorM,structureR);
    const es=flip===undefined?countyTilt[0]:-flip.sign*flip.magnitude;
    const ls=countyTilt[2], ds=0;
    const unitParts=parts.map(part=>{
      const time=part.type===0?mailTime:part.type===1?part.time*bulkFactor:Math.max(bulkTime*1.1,part.time*tailFactor);
      return {t:Math.round((state.close-18)*60+time+orderOffset),type:part.type,fraction:Math.max(0,part.fraction)/Math.max(.001,fractionTotal)};
    });
    const turnoutShock=story.turnout.get(state.abbr)??0;
    const turnoutMultiplier=Math.max(.5,1+0.006*fieldDeviation+turnoutPartisan*priorM/50+structureR.normal(0,.03)+(urban>.7?turnoutShock/100:0));
    const unit=makeUnit(county,expected,urban,unitParts,countyTruth,state,cands,indepShare,env,priorR,prior,truth,[es,ds,ls],truthR,turnoutMultiplier,true,true);
    unit.plannedBatchCount=unit.batches.length;
    unit.expShare=[countProfile.earlyShare,1-countProfile.earlyShare-countProfile.lateShare,countProfile.lateShare];
    if(rows[i][5]) unit.fips=rows[i][5];
    if(rows[i][6]) unit.history=[rows[i][6]![0],rows[i][6]![1],rows[i][6]![2]];
    unit.basis=basisFor(rows[i][5]);
    units.push(unit);
  }
  return units;
}
type DownBallotKind='SEN'|'GOV'|'HOU';
type DownBallotUnitSpec={row:County;name:string;expected?:number;minimumExpected?:number};
function buildDownBallotUnitsV4(state:StateInfo,kind:DownBallotKind,cands:Candidate[],specs:DownBallotUnitSpec[],stateForecast:number,stateTruth:number,forecastMargin:number,seatForecastOffset:number,seatTruthOffset:number,indepShare:number,truthIndepShare:number,env:Env,priorR:RNG,truthR:RNG,structureR:RNG,field:SwingField,fieldStateMean:number,regime:ModeRegime,shiftHat:[number,number,number],story:V4StoryEffects,slowCountStates:Set<string>,slowCountTailDraws:Map<string,number>,turnoutPartisan:number,scheduleKey=`${kind}-${state.abbr}`):Unit[] {
  const rows=COUNTY_DATA[state.abbr]??[[state.name,'County',state.turnout*1000,0,0] as County];
  const logs=rows.map(row=>Math.log(Math.max(1,row[2]))),minLog=Math.min(...logs),maxLog=Math.max(...logs);
  const urbanByFips=new Map(rows.map((row,index)=>[row[5]??`${state.abbr}:${row[0]}`,(logs[index]-minLog)/(maxLog-minLog||1)]));
  const hv=rows.filter(row=>row[6]&&row[6][3]),ratio=hv.length?sum(hv.map(row=>row[6]![3]!))/sum(hv.map(row=>row[2])):.42;
  const populationWeights=specs.map(spec=>(spec.row[6]?.[3]??spec.row[2]*ratio)*Math.exp(priorR.normal(0,.05)));
  const weightTotal=sum(populationWeights),expectedTotal=specs.some(spec=>spec.expected===undefined)?state.turnout*1000:sum(specs.map(spec=>spec.expected??0));
  const expected=specs.map((spec,index)=>spec.expected===undefined?Math.max(800,Math.round(expectedTotal*populationWeights[index]/Math.max(1,weightTotal))):Math.max(spec.minimumExpected??800,Math.round(spec.expected)));
  const urban=specs.map(spec=>urbanByFips.get(spec.row[5]??`${state.abbr}:${spec.row[0]}`)??.5);
  const urbanMean=sum(urban.map((value,index)=>value*expected[index]))/Math.max(1,sum(expected));
  const slope=priorR.normal(40,10)*(Math.abs(state.lean)>30?.45:1);
  const priorRaw=specs.map((spec,index)=>spec.row[6]&&spec.row[6][2]!=null?spec.row[6][2]!+priorR.normal(0,.8):state.lean+slope*(urban[index]-urbanMean)+priorR.normal(0,7));
  const priorMean=sum(priorRaw.map((value,index)=>value*expected[index]))/Math.max(1,sum(expected));
  const order=truthR.shuffle(specs.map((_,index)=>index)),rank=new Map(order.map((index,position)=>[index,position]));
  const countProfile=presCountProfile(state),slowProbability=truthR.range(0,.2),slowCount=truthR.chance(slowProbability),firstFactor=truthR.range(.7,1.5),bulkFactor=truthR.range(.7,1.5);
  const tailDraw=truthR.range(.7,1.5),tailFactor=tailDraw*(slowCount?2:1),mailFirst=truthR.chance(countProfile.mailFirstProb),slowKey=scheduleKey;
  if(slowCount){slowCountStates.add(state.abbr);slowCountTailDraws.set(slowKey,Math.max(slowCountTailDraws.get(slowKey)??0,tailDraw));}
  const priorOtherShares=cands.slice(2).map(candidate=>candidate.party==='I'?indepShare:candidate.party==='L'?.012:candidate.party==='G'?.005:.002);
  const truthOtherShares=cands.slice(2).map(candidate=>candidate.party==='I'?truthIndepShare:candidate.party==='L'?.012:candidate.party==='G'?.005:.002);
  const countyMode=(mode:0|1|2,countyPrior:number):number=>countyTilts(regime,state.abbr,state.lean,countyPrior,structureR)[mode];
  const units:Unit[]=[];
  for(let index=0;index<specs.length;index++) {
    const spec=specs[index],unitUrban=urban[index],unitExpected=expected[index];
    const forecastCounty=priorRaw[index]+forecastMargin-priorMean;
    const countyField=fieldAt(field,spec.row[5]),fieldDeviation=countyField-fieldStateMean;
    const countyNoise=structureR.fat(0,field.idiosyncraticSd,.1,2.2);
    const truthCounty=forecastCounty+(stateTruth-stateForecast)+(seatTruthOffset-seatForecastOffset)+fieldDeviation+(field.urbanGradient.get(state.abbr)??0)*(unitUrban-urbanMean)+countyNoise;
    const prior=sharesFromMargin(forecastCounty,priorOtherShares),truth=sharesFromMargin(truthCounty,truthOtherShares);
    const parts=countyReportingParts(countProfile,unitUrban,state.central,index,priorR),fractions=[0,0,0] as [number,number,number];
    for(const part of parts)fractions[part.type]+=Math.max(0,part.fraction);
    const fractionTotal=sum(fractions),position=rank.get(index)??index;
    const bulkTime=countProfile.bulk*bulkFactor*(.35+.65*unitUrban);
    const firstTime=countProfile.first*firstFactor*(1+(1-unitUrban)*.35)+truthR.range(0,Math.max(2,countProfile.first*firstFactor*.25));
    const mailTime=mailFirst?firstTime:Math.max(firstTime,bulkTime*truthR.range(.65,1.12));
    const orderOffset=position*Math.max(1,countProfile.bulk*bulkFactor/Math.max(1,specs.length)*.35);
    const flip=story.earlyFlip.get(state.abbr),countyPrior=(prior[0]-prior[1])*100;
    truthR.normal();truthR.normal();
    const typeTilts: [number,number,number]=[
      flip===undefined?countyMode(0,countyPrior):-flip.sign*flip.magnitude,
      countyMode(1,countyPrior),countyMode(2,countyPrior),
    ];
    const unitParts=parts.map(part=>{
      const time=part.type===0?mailTime:part.type===1?part.time*bulkFactor:Math.max(bulkTime*1.1,part.time*tailFactor);
      return {t:Math.round((state.close-18)*60+time+orderOffset),type:part.type,fraction:Math.max(0,part.fraction)/Math.max(.001,fractionTotal)};
    });
    const turnoutShock=story.turnout.get(state.abbr)??0;
    const turnoutMultiplier=Math.max(.5,1+.006*fieldDeviation+turnoutPartisan*forecastCounty/50+structureR.normal(0,.03)+(unitUrban>.7?turnoutShock/100:0));
    const unit=makeUnit(spec.name,unitExpected,unitUrban,unitParts,truthCounty,state,cands,indepShare,env,priorR,prior,truth,typeTilts,truthR,turnoutMultiplier,true,true);
    unit.plannedBatchCount=unit.batches.length;
    unit.expShare=[countProfile.earlyShare,1-countProfile.earlyShare-countProfile.lateShare,countProfile.lateShare];
    if(spec.row[5])unit.fips=spec.row[5];
    if(spec.row[6])unit.history=[spec.row[6]![0],spec.row[6]![1],spec.row[6]![2]];
    unit.basis=basisFor(spec.row[5]);
    units.push(unit);
  }
  return units;
}
function addDownBallotContestV4(state:StateInfo,kind:DownBallotKind,label:string,title:string,cands:Candidate[],units:Unit[],forecastMargin:number,forecastSd:number,volatility:number,shiftHat:[number,number,number],indepShare:number,incumbentParty:Party|null,priorR:RNG,rivals:Rival[],pollWorld:V4PollWorld):Contest {
  const finalVotes=Array(cands.length).fill(0);for(const unit of units)for(const batch of unit.batches)batch.votes.forEach((votes,index)=>finalVotes[index]+=votes);
  const winner=finalVotes.indexOf(Math.max(...finalVotes));
  const id=`${kind}-${label.replace(/[^A-Z0-9-]/gi,'-')}`;
  const others=cands.slice(2).map(candidate=>candidate.party==='I'?indepShare:candidate.party==='L'?.012:candidate.party==='G'?.005:.002);
  const priorState=Array(cands.length).fill(0);for(const unit of units)unit.prior.forEach((share,index)=>priorState[index]+=unit.expected*share);
  const totalExpected=sum(units.map(unit=>unit.expected));for(let index=0;index<priorState.length;index++)priorState[index]/=Math.max(1,totalExpected);
  const pollInputs=generateV4DeskInputs({world:pollWorld,id,kind,state,otherShares:others,priorShares:priorState,forecastMargin,forecastSd,expectedModeShift:shiftHat});
  consumeLegacyV4PollDraws(priorR,kind,forecastMargin,forecastSd);
  let priorWinnerIndex=0;priorState.forEach((share,index)=>{if(share>priorState[priorWinnerIndex])priorWinnerIndex=index;});
  if(incumbentParty&&cands[priorWinnerIndex]?.party!==incumbentParty){incumbentParty=null;for(const candidate of cands)candidate.incumbent=false;}
  const forecastShares=sharesFromMargin(forecastMargin,others);
  const preExpect=normalize(pollInputs.pollAvg?pollInputs.pollAvg.map((share,index)=>.65*share+.35*(priorState[index]??0)):forecastShares.map((share,index)=>.75*share+.25*(priorState[index]??0)));
  return {id,kind,state:state.abbr,stateName:state.name,label,title,ev:0,closeT:(state.close-18)*60,cands,units,unitWord:kind==='HOU'?'precincts':'counties',finalVotes,winner,forecast:{margin:forecastMargin,sd:forecastSd,volatility},priorState,shiftHat,polls:pollInputs.polls,pollAvg:pollInputs.pollAvg,preSd:forecastSd/100,exit:pollInputs.exit,rating:pollInputs.rating,ratingParty:pollInputs.ratingParty,preExpect,weight:kind==='SEN'||kind==='GOV'?150:25,open:!incumbentParty,incumbentParty,votes:Array(cands.length).fill(0),total:0,unitsStarted:0,unitsDone:0,pctIn:0,model:null,hist:[],dirty:false,started:false,rivalCalls:Array(rivals.length).fill(null),rivalPending:Array(rivals.length).fill(null),readyAlerted:false,firstAlerted:false};
}
function actualStateMargin(units:Unit[]):number {
  let d=0,r=0; for(const unit of units)for(const batch of unit.batches){d+=batch.votes[0]??0;r+=batch.votes[1]??0;}
  return (d-r)/Math.max(1,d+r)*100;
}
function forceFinalMargin(units:Unit[],target:number):void {
  let d=0,r=0; for(const unit of units)for(const batch of unit.batches){d+=batch.votes[0]??0;r+=batch.votes[1]??0;}
  const total=d+r, desiredD=Math.round(total*(100+target)/200), delta=desiredD-d;
  const batches=units.flatMap(unit=>unit.batches).sort((a,b)=>b.t-a.t);
  let remaining=Math.abs(delta);
  for(const batch of batches) {
    const from=delta>0?1:0, to=delta>0?0:1, moved=Math.min(remaining,batch.votes[from]??0);
    batch.votes[from]-=moved; batch.votes[to]=(batch.votes[to]??0)+moved; remaining-=moved;
    if(remaining===0)break;
  }
}
function makePhotoFinishLast(units:Unit[]):Unit|undefined {
  const target=units.slice().sort((a,b)=>b.expected*a.urban-a.expected*b.urban)[0];
  if(!target)return;
  const late=target.batches.filter(batch=>batch.type===2).sort((a,b)=>b.t-a.t)[0];
  if(late)late.t=Math.max(...units.flatMap(unit=>unit.batches.map(batch=>batch.t)))+60;
  return target;
}
function addLateBallotWindow(units:Unit[],cands:Candidate[],indepShare:number,state:StateInfo,env:Env,lean:number,pct:number):Unit|undefined {
  const target=units.slice().sort((a,b)=>b.expected*a.urban-a.expected*b.urban)[0];
  if(!target)return;
  const counted=units.reduce((total,unit)=>total+unit.batches.reduce((unitTotal,batch)=>unitTotal+sum(batch.votes),0),0), ballots=Math.round(counted*pct/(1-pct));
  const margin=actualStateMargin(units)+lean, others=cands.slice(2).map(c=>c.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):c.party==='L'?.012:c.party==='G'?.005:.002);
  const votes=allocate(ballots,sharesFromMargin(margin,others));
  const lastTime=Math.max(...units.flatMap(unit=>unit.batches.map(batch=>batch.t)));
  target.batches.push({t:lastTime+60,type:2,votes}); target.batches.sort((a,b)=>a.t-b.t);
  return target;
}
function refreshContestResult(contest:Contest):void {
  contest.finalVotes=Array(contest.cands.length).fill(0);
  for(const unit of contest.units)for(const batch of unit.batches)batch.votes.forEach((votes,index)=>contest.finalVotes[index]+=votes);
  contest.winner=contest.finalVotes.indexOf(Math.max(...contest.finalVotes));
}
function addDownBallotLateBallotWindow(units:Unit[],cands:Candidate[],indepShare:number,state:StateInfo,env:Env,lean:number,pct:number):Unit|undefined {
  const target=units.slice().sort((a,b)=>b.expected*a.urban-a.expected*b.urban)[0];
  if(!target)return;
  const counted=units.reduce((total,unit)=>total+unit.batches.reduce((unitTotal,batch)=>unitTotal+sum(batch.votes),0),0),ballots=Math.round(counted*pct/(1-pct));
  const margin=actualStateMargin(units)+lean,others=cands.slice(2).map(candidate=>candidate.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):candidate.party==='L'?.012:candidate.party==='G'?.005:.002);
  const votes=allocate(ballots,sharesFromMargin(margin,others)),late=target.batches.filter(batch=>batch.type===2).sort((a,b)=>a.t-b.t).at(-1);
  if(!late)return;
  late.votes=late.votes.map((value,index)=>value+(votes[index]??0));
  late.t=Math.max(...units.flatMap(unit=>unit.batches.map(batch=>batch.t)))+60;
  target.batches.sort((a,b)=>a.t-b.t);
  return target;
}
function compressV4BatchTimes(contests:Contest[],story:V4StoryEffects,slowCountTailDraws:Map<string,number>,downBallotSlowCountTailDraws=new Map<string,number>(),downBallotStoryTailIds=new Set<string>()):void {
  const hour=60, hardCap=168*hour, kneeAfterClose=4.5*hour, scale=2.75*hour, veryLateThreshold=1.43;
  const storyStates=new Set(story.details.filter(detail=>detail.kind==='photoFinish'||detail.kind==='lateBallotWindow').flatMap(detail=>detail.states));
  const veryLateState=[...slowCountTailDraws.entries()].filter(([,draw])=>draw>veryLateThreshold).sort((a,b)=>b[1]-a[1])[0]?.[0];
  const baseTime=(time:number,closeT:number):number=>{
    const knee=closeT+kneeAfterClose;
    if(time<=knee)return Math.max(0,Math.round(time));
    return Math.max(0,Math.round(knee+scale*Math.log1p((time-knee)/scale)));
  };
  for(const contest of contests) {
    const closeT=contest.closeT, isPresident=contest.kind==='PRES'||contest.kind==='PRES_CD';
    const source=contest.units.flatMap(unit=>unit.batches.map(batch=>batch.t));
    const base=source.map(time=>baseTime(time,closeT)), baseMax=Math.max(...base);
    const hasStoryTail=isPresident?storyStates.has(contest.state):downBallotStoryTailIds.has(contest.id);
    const slowDraw=isPresident?slowCountTailDraws.get(contest.state):downBallotSlowCountTailDraws.get(contest.id);
    const isVeryLate=contest.kind==='PRES'&&contest.state===veryLateState;
    const knee=closeT+kneeAfterClose;
    const targetVeryLate=72*hour+Math.max(0,Math.min(1,(slowDraw! - veryLateThreshold)/(1.5-veryLateThreshold)))*24*hour;
    const stretch=isVeryLate&&baseMax>knee?(targetVeryLate-knee)/(baseMax-knee):1;
    const extensionRange=Math.max(1,baseMax-knee);
    const extensionMultiplier=(hasStoryTail?(isPresident?36:12)*hour:0)+
      (slowDraw===undefined?0:Math.max(0,slowDraw-.85)*(isPresident?60:18)*hour);
    let batchIndex=0;
    for(const unit of contest.units) {
      for(const batch of unit.batches) {
        const compressed=base[batchIndex++];
        const elapsed=Math.max(0,compressed-knee);
        let time=isVeryLate&&compressed>knee?knee+elapsed*stretch:compressed+extensionMultiplier*elapsed/extensionRange;
        if(!isVeryLate)time=Math.min(time,72*hour-1);
        batch.t=Math.max(0,Math.min(hardCap,Math.round(time)));
      }
      unit.batches.sort((a,b)=>a.t-b.t);
    }
  }
}
function addContest(state:StateInfo,kind:Kind,label:string,title:string,ev:number,cands:Candidate[],units:Unit[],trueMargin:number,r:RNG,rivals:Rival[],env:Env):Contest {
  const finalVotes=Array(cands.length).fill(0); for(const u of units)for(const b of u.batches)b.votes.forEach((v,i)=>finalVotes[i]+=v);
  const winner=finalVotes.indexOf(Math.max(...finalVotes));
  const margins=[finalVotes[0],finalVotes[1]], margin=(margins[0]-margins[1])/Math.max(1,margins[0]+margins[1])*100;
  const pollCount=kind==='HOU'?(Math.abs(margin)<7?r.int(0,3):0):Math.abs(margin)<4?r.int(kind==='SEN'||kind==='GOV'?4:6,kind==='SEN'||kind==='GOV'?10:14):Math.abs(margin)<8?r.int(3,6):Math.abs(margin)<15?r.int(1,3):r.int(0,1);
  const polls:Poll[]=[]; for(let i=0;i<pollCount;i++){const n=r.int(400,1800), bias=env.pollBias+r.normal(0,2)+r.normal(0,100/Math.sqrt(n));const ps=sharesFromMargin(margin+bias,cands.slice(2).map(c=>c.party==='I'?.025:c.party==='L'?.012:.005));polls.push({pollster:r.pick(POLLSTERS),daysOut:r.int(1,40),n,pop:r.pick(['LV','RV','A'] as const),shares:ps,undecided:r.range(.025,.12)});}
  let pavg:number[]|null=null; if(polls.length){pavg=Array(cands.length).fill(0);let denom=0;for(const p of polls){const w=Math.sqrt(p.n)/(1+p.daysOut*.06);denom+=w;p.shares.forEach((v,i)=>pavg![i]+=w*v);}pavg=pavg.map(x=>x/denom);}
  const priorState=Array(cands.length).fill(0); for(const u of units)u.prior.forEach((v,i)=>priorState[i]+=(u.expected*v)); const pt=sum(units.map(u=>u.expected)); for(let i=0;i<priorState.length;i++)priorState[i]/=Math.max(1,pt);
  const preExpect=normalize(pavg?pavg.map((x,i)=>.65*x+.35*(priorState[i]??0)):priorState.map((x,i)=>x+(i===0?env.nat/200: i===1?-env.nat/200:0)+r.normal(0,.025)));
  const preMargin=(preExpect[0]-preExpect[1])*100, abs=Math.abs(preMargin), rating=abs<2?'Toss-up':abs<5?'Lean':abs<10?'Likely':'Safe';
  const exitShares=sharesFromMargin(margin+env.exitBias+r.normal(0,3.2),cands.slice(2).map(c=>c.party==='I'?.025:c.party==='L'?.012:.005));
  const totalBatches=units.reduce((n,u)=>n+u.batches.length,0);
  const chaotic=env.archetype==='Chaos map'||env.archetype==='Upside-down night';
  return {id:`${kind}-${label.replace(/[^A-Z0-9-]/gi,'-')}`,kind,state:state.abbr,stateName:state.name,label,title,ev,closeT:(state.close-18)*60,cands,units,unitWord:kind==='HOU'||kind==='PRES_CD'?'precincts':'counties',finalVotes,winner,priorState,shiftHat:[env.earlyShift/100+r.normal(0,.02),r.normal(0,.02),r.normal(0,.02)],preSd:chaotic ? .25 : polls.length ? .025 : .055,polls,pollAvg:pavg,exit:kind==='HOU'?null:{shares:exitShares,n:r.int(300,1500)},rating,ratingParty:preExpect[0]>=preExpect[1]?'D':'R',preExpect,weight:kind==='PRES'?40+3*ev:kind==='PRES_CD'?40:kind==='SEN'||kind==='GOV'?150:25,open:false,incumbentParty:r.chance(.6)?r.pick(['D','R'] as const):null,votes:Array(cands.length).fill(0),total:0,unitsStarted:0,unitsDone:0,pctIn:0,model:null,hist:[],dirty:false,started:false,rivalCalls:Array(rivals.length).fill(null),rivalPending:Array(rivals.length).fill(null),readyAlerted:false,firstAlerted:false};
}

function addContestV4(state:StateInfo,kind:'PRES'|'PRES_CD',label:string,title:string,ev:number,cands:Candidate[],units:Unit[],forecastMargin:number,expectedShiftHat:[number,number,number],indepShare:number,priorR:RNG,rivals:Rival[],env:Env,pollWorld:V4PollWorld):Contest {
  const finalVotes=Array(cands.length).fill(0); for(const u of units)for(const b of u.batches)b.votes.forEach((v,i)=>finalVotes[i]+=v);
  const winner=finalVotes.indexOf(Math.max(...finalVotes));
  const volatility=.6+1.4*Math.exp(-Math.pow(state.lean/10,2));
  const id=`${kind}-${label.replace(/[^A-Z0-9-]/gi,'-')}`;
  const others=cands.slice(2).map(c=>c.id==='shakeup-v5'?.025:c.party==='I'?indepShare*(state.abbr===env.indep?.home?2.2:1):c.party==='L'?.012:c.party==='G'?.005:.002);
  const priorState=Array(cands.length).fill(0); for(const u of units)u.prior.forEach((v,i)=>priorState[i]+=(u.expected*v)); const pt=sum(units.map(u=>u.expected)); for(let i=0;i<priorState.length;i++)priorState[i]/=Math.max(1,pt);
  const pollInputs=generateV4DeskInputs({world:pollWorld,id,kind,state,otherShares:others,priorShares:priorState,forecastMargin,forecastSd:9.5,expectedModeShift:expectedShiftHat});
  consumeLegacyV4PollDraws(priorR,kind,forecastMargin,9.5);
  const forecastShares=sharesFromMargin(forecastMargin,others);
  const preExpect=normalize(pollInputs.pollAvg?pollInputs.pollAvg.map((x,i)=>.65*x+.35*(priorState[i]??0)):forecastShares.map((x,i)=>.75*x+.25*(priorState[i]??0)));
  return {id,kind,state:state.abbr,stateName:state.name,label,title,ev,closeT:(state.close-18)*60,cands,units,unitWord:kind==='PRES_CD'?'precincts':'counties',finalVotes,winner,forecast:{margin:forecastMargin,sd:pollInputs.polls.length?9.5:12,volatility},priorState,shiftHat:expectedShiftHat,preSd:pollInputs.polls.length?.095:.12,polls:pollInputs.polls,pollAvg:pollInputs.pollAvg,exit:pollInputs.exit,rating:pollInputs.rating,ratingParty:pollInputs.ratingParty,preExpect,weight:kind==='PRES'?40+3*ev:40,open:false,incumbentParty:priorR.chance(.6)?priorR.pick(['D','R'] as const):null,votes:Array(cands.length).fill(0),total:0,unitsStarted:0,unitsDone:0,pctIn:0,model:null,hist:[],dirty:false,started:false,rivalCalls:Array(rivals.length).fill(null),rivalPending:Array(rivals.length).fill(null),readyAlerted:false,firstAlerted:false};
}

/** A district's presidential race cut from its state's statewide units (House geography 3). */
function derivePresDistrictContest(state:StateInfo,index:number,statewide:Contest,label:string,title:string,indepShare:number,rivals:Rival[],env:Env,pollWorld:V4PollWorld,seed:string):Contest {
  const districtId=`${state.abbr}-${String(index+1).padStart(2,'0')}`;
  const rows=COUNTY_DATA[state.abbr]??[[state.name,'County',state.turnout*1000,0,0] as County];
  // Blocks without a county go to each district in proportion to its expected electorate.
  const unplaced:DistrictPiece[]=houseDistrictIds(state.abbr).map(id=>({district:id,name:id,fraction:sum(houseCountySpecs(state,id,rows).map(spec=>spec.expected))}));
  const units=partitionUnitsByDistrict(statewide.units,houseCountyPieces(state.abbr),unplaced).get(districtId)??[];
  // The district keeps the statewide forecast and moves by how far its counties' priors sit from the state's.
  const forecastMargin=(statewide.forecast?.margin??0)+unitPriorMargin(units)-unitPriorMargin(statewide.units);
  // A throwaway stream keeps the district's candidate, incumbency and poll setup off the shared generator streams.
  return addContestV4(state,'PRES_CD',label,title,1,statewide.cands.map(candidate=>({...candidate})),units,forecastMargin,statewide.shiftHat,indepShare,makeRng(hashSeed(`${seed}:district-pres:${districtId}`)),rivals,env,pollWorld);
}
function unitPriorMargin(units:Unit[]):number {
  const expected=sum(units.map(unit=>unit.expected));
  return sum(units.map(unit=>unit.expected*(unit.prior[0]-unit.prior[1])*100))/Math.max(1,expected);
}
export function generateScenario(opts:SetupOptions):Scenario {
  const steps = generateScenarioSteps(opts);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** The same generation, yielding at safe boundaries so callers can build a scenario off the frame budget. Random
 *  settings are resolved from the seed first, so the scenario matches the same night chosen explicitly. */
export function* generateScenarioSteps(opts:SetupOptions):Generator<void,Scenario,void> {
  const { options, randomized } = resolveRandomSetup(opts);
  const scenario = yield* generateResolvedScenarioSteps(options);
  if (scenario.generationVersion === 6 && !scenario.cycleSeason) varyCountingV6(scenario);
  if (scenario.generationVersion === 7 && !scenario.cycleSeason) varyCountingV7(scenario);
  if (randomized) scenario.randomized = randomized;
  return scenario;
}

function* generateResolvedScenarioSteps(opts:ResolvedSetupOptions):Generator<void,Scenario,void> {
  if(opts.houseGeographyVersion!==undefined&&opts.houseGeographyVersion!==1&&opts.houseGeographyVersion!==2&&opts.houseGeographyVersion!==3)throw new Error('Unsupported House geography version');
  if(opts.houseGeographyVersion===3&&!opts.primary&&(opts.generationVersion??3)<4)throw new Error('House geography version 3 needs generation 4 or later');
  if (opts.primary) {
    const scenario = generatePrimaryScenario(opts);
    const generated = (opts.generationVersion ?? 3) >= 4
      ? applyV4SituationModifiers(scenario, opts.difficulty ?? 'normal')
      : scenario;
    if (opts.observer) generated.observer = { station: pickStation(hashSeed(opts.seed), opts.observer.station), reckless: opts.observer.reckless ?? false, stationMode: opts.observer.stationMode ?? 'ai' };
    return generated;
  }
  const generationVersion = opts.generationVersion ?? 3;
  const r=makeRng(hashSeed(opts.seed)); r.int(0,8); const year=2028; // 2024 and 2020 are then the two previous presidential elections
  const archetype=generationVersion < 3
    ? r.weighted(['Knife-edge','Blue wave','Red wave','Polling miss','Third-party shake-up','Realignment','Split decision'],[28,12,12,12,12,12,12])
    : r.weighted(['Grounded election','Knife-edge','Blue wave','Red wave','Polling miss','Third-party shake-up','Realignment','Split decision','Chaos map','Upside-down night'],[28,12,10,10,8,8,8,6,6,4]);
  let nat=0,pollBias=r.normal(0,2),houseDelta=r.normal(0,1.5),indep:{on:boolean;name:string;home:string;share:number}|null=null;
  if (generationVersion >= 3) {
    if(archetype==='Grounded election') nat=r.normal(0,4);
    if(archetype==='Knife-edge') nat=r.normal(0,1.8);
    if(archetype==='Blue wave') nat=r.range(6,16);
    if(archetype==='Red wave') nat=-r.range(6,16);
    if(archetype==='Polling miss') { nat=r.normal(0,4); pollBias=r.pick([-1,1])*r.range(4,9); }
    if(archetype==='Third-party shake-up') { nat=r.normal(0,4); const n=name(r); indep={on:true,name:n.name,home:r.pick(STATES).abbr,share:r.range(.1,.24)}; }
    if(archetype==='Realignment') nat=r.normal(0,5);
    if(archetype==='Split decision') { nat=r.normal(0,4); houseDelta=r.pick([-1,1])*r.range(5,10); }
    if(archetype==='Chaos map') { nat=r.range(-28,28); pollBias=r.normal(0,8); houseDelta=r.range(-14,14); }
    if(archetype==='Upside-down night') { nat=r.normal(0,5); pollBias=r.range(8,14); }
  }
  if (generationVersion < 3) {
    if(archetype==='Knife-edge')nat=r.normal(0,1.2); if(archetype==='Blue wave')nat=r.range(5,10);if(archetype==='Red wave')nat=r.range(-10,-5);
    if(archetype==='Polling miss'){nat=r.normal(0,3);pollBias=r.pick([-1,1])*r.range(3.5,6);} if(archetype==='Third-party shake-up'){nat=r.normal(0,3);const n=name(r);indep={on:true,name:n.name,home:r.pick(STATES).abbr,share:r.range(.08,.2)};}
    if(archetype==='Realignment')nat=r.normal(0,3.5);if(archetype==='Split decision'){nat=r.normal(0,3);houseDelta=r.pick([-1,1])*r.range(4,7);}
  }
  const incumbentParty=r.pick(['D','R'] as const), earlyShift=archetype==='Upside-down night'?r.range(-28,-18):r.normal(6,5), exitBias=r.normal(.8,1.5), approval=r.int(36,60);
  const topIssues=r.shuffle(ISSUES.slice()).slice(0,6).map(name=>({name,pct:0}));let rem=100;topIssues.forEach((x,i)=>{x.pct=i===5?rem:r.int(8,Math.max(8,rem-8*(5-i)));rem-=x.pct;});
  const env:Env={year,archetype,headline:r.pick(['A divided electorate weighs the economy and public services.','Voters enter election day focused on household costs.','A close national contest puts turnout in the spotlight.','Campaigns make a final case on jobs, health care and change.']),nat,houseDelta,pollBias,exitBias,earlyShift,approval,incumbentParty,indep,topIssues,nationalPoll:{d:clamp(50+nat/2+pollBias/2+r.normal(0,1.2),25,70),r:0,other:0,generic:clamp(nat+houseDelta+r.normal(0,2),-25,25)}};
  env.nationalPoll.r=clamp(100-env.nationalPoll.d-r.range(1,4),20,70);env.nationalPoll.other=100-env.nationalPoll.d-env.nationalPoll.r;
  const outEnv:Env=generationVersion>=4?{...env,nationalPoll:{...env.nationalPoll},topIssues:env.topIssues.map(x=>({...x}))}:env;
  const priorR=generationVersion>=4?makeRng(hashSeed(opts.seed+':prior:4')):null;
  const truthSeed=opts.labTruthSalt===undefined?opts.seed+':truth:4':opts.seed+':truth:4:'+opts.labTruthSalt;
  const truthR=generationVersion>=4?makeRng(hashSeed(truthSeed)):null;
  const structureR=generationVersion>=4?makeRng(hashSeed(truthSeed+':structure')):null;
  let priorIndep:Env['indep']=null;
  if(priorR&&priorR.chance(.08)){const n=name(priorR);priorIndep={on:true,name:n.name,home:priorR.pick(STATES).abbr,share:priorR.range(.1,.24)};outEnv.indep=priorIndep;}
  const forecastMood=priorR?.normal(0,4.5)??0;
  const natShock=truthR?.fat(0,3.5)??0;
  const truthNat=forecastMood+natShock;
  const forecastMargins=new Map<string,number>(),expectedTilts=new Map<string,number>(),expectedModeByState=new Map<string,[number,number,number]>(),presTruthMargins=new Map<string,number>(),downBallotTruthMargins=new Map<string,number>();
  const emptyStories:V4StoryEffects={margin:new Map(),earlyFlip:new Map(),turnout:new Map(),photoFinish:new Map(),lateWindow:new Map(),latePct:new Map(),details:[]};
  let storylineEffects=emptyStories;
  let structureStrength=1, truthField:SwingField|undefined, priorModeRegime:ModeRegime|undefined, modeRegime:ModeRegime|undefined, regimeSurprise=false, turnoutPartisan=0, nationalFieldMean=0;
  const fieldStateMeans=new Map<string,number>();
  const slowCountStates=new Set<string>(),slowCountTailDraws=new Map<string,number>();
  const regionalDrifts:Record<string,number>={},regionalShocks:Record<string,number>={},pollRegionErrors:Record<string,number>={},pollHouseEffects:Record<string,number>={};
  let pollNationalError=0;
  let priorPollWorld:V4PollWorld|undefined;
  if(priorR&&truthR) {
    for(const region of REGIONS){regionalDrifts[region]=priorR.normal(0,2);regionalShocks[region]=truthR.fat(0,1.5);pollRegionErrors[region]=priorR.normal(0,1.05);}
    for(const pollster of POLLSTERS)pollHouseEffects[pollster]=priorR.normal(0,1.7);
    pollNationalError=priorR.normal(0,1.2);
    priorModeRegime=makeModeRegime(priorR,'Grounded election',1);
    let tiltTotal=0;
    for(const s of STATES){
      const forecastMargin=s.lean+forecastMood+regionalDrifts[s.region]+priorR.normal(0,3.5);
      const expectedTypes=expectedModeTilts(priorModeRegime,s.abbr,s.lean,priorR);
      const deskShift=expectedTypes.map(tilt=>tilt/100+priorR.normal(0,.02)) as [number,number,number];
      const expectedGap=deskShift[0]-deskShift[1];
      forecastMargins.set(s.abbr,forecastMargin);expectedTilts.set(s.abbr,deskShift[0]);expectedModeByState.set(s.abbr,deskShift);tiltTotal+=expectedGap;
    }
    outEnv.nat=forecastMood;
    outEnv.earlyShift=tiltTotal/STATES.length;
    outEnv.nationalPoll.d=clamp(50+forecastMood/2+priorR.normal(0,1.2),25,70);
    outEnv.nationalPoll.r=clamp(100-outEnv.nationalPoll.d-priorR.range(1,4),20,70);
    outEnv.nationalPoll.other=100-outEnv.nationalPoll.d-outEnv.nationalPoll.r;
    outEnv.nationalPoll.generic=clamp(forecastMood+priorR.normal(0,2),-25,25);
    if(opts.modes.pres)storylineEffects=drawV4Storylines(truthR,forecastMargins,expectedTilts,clamp(.7+Math.abs(natShock)/10,.7,1.5));
    structureStrength=structureR!.range(.4,1.6);
    truthField=makeSwingField(structureR!,archetype,structureStrength,STATES.map(state=>state.abbr));
    const persisted=persistModeRegime(priorModeRegime,structureR!,archetype,structureStrength);
    modeRegime=persisted.regime;regimeSurprise=persisted.surprise;
    turnoutPartisan=structureR!.normal(0,.04);
    let fieldTotal=0, fieldWeight=0;
    for(const state of STATES){
      const rows=COUNTY_DATA[state.abbr]??[];
      const weights=rows.map(row=>row[6]?.[3]??row[2]*.42), total=sum(weights);
      const mean=total>0?sum(rows.map((row,index)=>weights[index]*fieldAt(truthField!,row[5])))/total:0;
      fieldStateMeans.set(state.abbr,mean);fieldTotal+=mean*state.turnout;fieldWeight+=state.turnout;
    }
    nationalFieldMean=fieldTotal/Math.max(1,fieldWeight);
  }
  if(priorR)priorPollWorld=makeV4PollWorld(opts.seed,pollNationalError,pollRegionErrors,pollHouseEffects);
  const aiRivals:Rival[]=[0,1,2].map((_,i)=>({name:['Beacon News','Meridian Network','Liberty Net'][i],short:['Beacon','Meridian','Liberty'][i],boldness:r.range(.985,.9995),delay:r.range(2,12)}));
  const humanRivals:Rival[]=(opts.humanRivals??[]).map(n=>({human:true,name:n,short:n.slice(0,10),boldness:2,delay:0}));
  const rivals:Rival[]=[...humanRivals,...aiRivals.slice(0,opts.aiRivalCount??3)];
  const contests:Contest[]=[];const stateMargins=new Map<string,number>(),sharedGeo=new Map<string,{units:Unit[];margins:number[]}>();
  // k scales each state's historical D-R lean before adding the national and regional environment.
  // Values below zero reverse the usual partisan map; values between zero and one soften it.
  const k=generationVersion < 3
    ? archetype==='Realignment'?r.range(.55,.75):1
    : archetype==='Upside-down night'?-1:archetype==='Realignment'?r.range(-.2,.65):archetype==='Chaos map'?r.range(-.6,.75):archetype==='Knife-edge'?r.range(.35,.8):1;
  const regionSd=generationVersion < 3 ? archetype==='Realignment'?4.5:1.3 : archetype==='Chaos map'?13:archetype==='Upside-down night'?5:archetype==='Realignment'?7:archetype==='Grounded election'?3:2;
  const stateSd=generationVersion >= 3 && archetype==='Chaos map'?12:archetype==='Upside-down night'?5:3.5;
  const trends=Object.fromEntries(REGIONS.map(x=>[x,r.normal(0,regionSd)]));
  for(const s of STATES){const m=k*s.lean+nat+(generationVersion < 3?1.5:0)+trends[s.region]+r.fat(0,stateSd,STATE_MARGIN_FAT_TAIL_PROBABILITY,STATE_MARGIN_FAT_TAIL_MULTIPLIER);stateMargins.set(s.abbr,m);}
  const presNames=[candidate(r,'D'),candidate(r,'R')]; if(indep)presNames.push({...name(r),party:'I',caucus:r.pick(['D','R'] as const)});else if(r.chance(.55))presNames.push(candidate(r,'L'));if(r.chance(.3))presNames.push(candidate(r,'G'));
  const v4PresNames=priorR?[candidate(priorR,'D'),candidate(priorR,'R')]:presNames;
  if(priorR&&priorIndep)v4PresNames.push({...name(priorR),party:'I',caucus:priorR.pick(['D','R'] as const)});
  else if(priorR&&priorR.chance(.55))v4PresNames.push(candidate(priorR,'L'));
  if(priorR&&priorR.chance(.3))v4PresNames.push(candidate(priorR,'G'));
  let shakeup:ShakeupPlan|undefined;
  if(generationVersion>=5&&opts.modes.pres) {
    const shakeR=makeRng(hashSeed(`${opts.seed}:shakeup:5`));
    const chance=({calm:.04,normal:.09,wild:.13,chaos:.18} as const)[opts.difficulty??'normal'];
    if(shakeR.chance(chance)) {
      const flavor=shakeR.pick(['spoiler','spoiler','spoiler','deadlock','deadlock','deadlock','plurality','plurality','majority','majority'] as const) as ShakeupFlavor;
      const party=shakeR.pick(['I','L','G'] as const),candidateName=name(shakeR),homeState=shakeR.pick(STATES),regions=[homeState.region,...shakeR.shuffle([...new Set(STATES.map(state=>state.region).filter(region=>region!==homeState.region))])];
      const goal=flavor==='spoiler'?shakeR.int(10,28):flavor==='deadlock'?shakeR.int(25,35):flavor==='plurality'?shakeR.int(210,220):shakeR.int(290,340);
      const byRegion=regions.flatMap(region=>STATES.filter(state=>state.region===region).sort((a,b)=>b.ev-a.ev));
      const strongholds:string[]=[homeState.abbr];let ev=homeState.ev;
      for(const state of byRegion) { if(ev>=goal)break;if(strongholds.includes(state.abbr))continue;if(flavor==='deadlock'&&(strongholds.length>=4||ev+state.ev>60))continue;if(flavor==='plurality'&&ev+state.ev>250)continue;strongholds.push(state.abbr);ev+=state.ev; }
      const index=v4PresNames.length;
      v4PresNames.push({...candidateName,id:'shakeup-v5',party,caucus:party==='I'?shakeR.pick(['D','R'] as const):undefined});
      const summary=flavor==='spoiler'?`${candidateName.name} draws a spoiler vote, reaching competitive levels in a few states.`:
        flavor==='deadlock'?`${candidateName.name} carries several states and leaves both major parties short of 270 electoral votes.`:
        flavor==='plurality'?`${candidateName.name} wins the most electoral votes without reaching 270.`:
        `${candidateName.name} wins at least 270 electoral votes.`;
      shakeup={version:1,flavor,candidates:[{index,party,name:candidateName.name,homeState:homeState.abbr,strongholds}],summary,downBallot:[]};
    }
  }
  if(opts.modes.pres) for(const s of STATES){
    const m=stateMargins.get(s.abbr)!;
    if(generationVersion>=4&&priorR&&truthR){
      // Preserve the presidential output stream; down-ballot races use office-specific v4 streams below.
      const legacyUnits=buildUnits(s,presNames,m,indep?.share??.012,env,r);
      const margins=legacyUnits.map(u=>(u.prior[0]-u.prior[1])*100+m-s.lean);
      sharedGeo.set(s.abbr,{units:legacyUnits.map(u=>({...u,batches:u.batches.map(b=>({...b,votes:[...b.votes]}))})),margins});
      addContest(s,'PRES',s.abbr,`${s.name} — President`,s.abbr==='ME'||s.abbr==='NE'?2:s.ev,presNames,legacyUnits,m,r,rivals,env);
      const forecastMargin=forecastMargins.get(s.abbr)!,stateShock=studentT4(truthR,Math.sqrt(3.5**2+1.5**2+3**2)*1.25);
      const rareMiss=truthR.chance(.11)?truthR.pick([-1,1])*truthR.range(17,23):0, storyShift=storylineEffects.margin.get(s.abbr)??0;
      const fieldShift=fieldStateMeans.get(s.abbr)!-nationalFieldMean;
      let stateTruth=forecastMargin+(natShock*.55+regionalShocks[s.region]*.65+stateShock*.18+rareMiss*.35+storyShift+fieldShift*.65)*.75;
      if(storylineEffects.photoFinish.has(s.abbr)){stateTruth=storylineEffects.photoFinish.get(s.abbr)!;}
      if(storylineEffects.photoFinish.has(s.abbr))downBallotTruthMargins.set(s.abbr,storylineEffects.photoFinish.get(s.abbr)!);
      else downBallotTruthMargins.set(s.abbr,stateTruth);
      presTruthMargins.set(s.abbr,stateTruth);
      const units=buildPresUnitsV4(s,v4PresNames,forecastMargin,stateTruth,priorIndep?.share??.012,outEnv,priorR,truthR,structureR!,storylineEffects,slowCountStates,slowCountTailDraws,truthField!,fieldStateMeans.get(s.abbr)??0,modeRegime!,turnoutPartisan);
      if(storylineEffects.photoFinish.has(s.abbr)) {
        const last=makePhotoFinishLast(units);
        forceFinalMargin(units,stateTruth);
        const detail=storylineEffects.details.find(x=>x.kind==='photoFinish'&&x.states.includes(s.abbr));
        if(detail&&last)setStoryStateUnits(storylineEffects,'photoFinish',s.abbr,[`${s.abbr}: ${last.name}, type 2 last`]);
      }
      const lateLean=storylineEffects.lateWindow.get(s.abbr);
      if(lateLean!==undefined) {
        const detail=storylineEffects.details.find(x=>x.kind==='lateBallotWindow'&&x.states.includes(s.abbr));
        const pct=(storylineEffects.latePct.get(s.abbr)??5)/100;
        const block=addLateBallotWindow(units,v4PresNames,priorIndep?.share??.012,s,outEnv,lateLean,pct);
        if(detail&&block)setStoryStateUnits(storylineEffects,'lateBallotWindow',s.abbr,[`${s.abbr}: ${block.name}, type 2 last`]);
      }
      const turnoutDetail=storylineEffects.details.find(x=>x.kind==='turnoutShock'&&x.states.includes(s.abbr));
      if(turnoutDetail)setStoryStateUnits(storylineEffects,'turnoutShock',s.abbr,units.filter(unit=>unit.urban>.7).map(unit=>`${s.abbr}: ${unit.name}`));
      contests.push(addContestV4(s,'PRES',s.abbr,`${s.name} — President`,s.abbr==='ME'||s.abbr==='NE'?2:s.ev,v4PresNames,units,forecastMargin,expectedModeByState.get(s.abbr)!,priorIndep?.share??.012,priorR,rivals,outEnv,priorPollWorld!));
    } else {
      const units=buildUnits(s,presNames,m,indep?.share??.012,env,r);const margins=units.map(u=>(u.prior[0]-u.prior[1])*100+m-s.lean);sharedGeo.set(s.abbr,{units:units.map(u=>({...u,batches:u.batches.map(b=>({...b,votes:[...b.votes]}))})),margins});contests.push(addContest(s,'PRES',s.abbr,`${s.name} — President`,s.abbr==='ME'||s.abbr==='NE'?2:s.ev,presNames,units,m,r,rivals,env));
    }
    yield;
  }
  const districtPresRefs:{abbr:string;index:number;label:string;title:string}[]=[];
  if(opts.modes.pres) for(const abbr of ['ME','NE']) {
    const s=STATES.find(x=>x.abbr===abbr)!,seats=s.house,cdMargins:Array<number>=[];
    for(let i=0;i<seats;i++)cdMargins.push(s.lean+r.normal(0,seats<=3?7:12));
    const mean=cdMargins.reduce((a,b)=>a+b,0)/seats;
    const cdForecasts=priorR?Array.from({length:seats},()=>priorR.normal(0,seats<=3?7:12)):[];
    const cdMean=cdForecasts.reduce((a,b)=>a+b,0)/Math.max(1,seats);
    for(let i=0;i<cdMargins.length;i++){
      const x=cdMargins[i];
      const m=x-mean+s.lean+stateMargins.get(abbr)!-s.lean+r.normal(0,2.5),c=[candidate(r,'D'),candidate(r,'R')];
      if(generationVersion>=4&&priorR&&truthR) {
        // Keep the presidential district draw sequence stable.
        const legacyUnits=buildUnits(s,c,m,0,env,r);addContest(s,'PRES_CD',`${abbr}-${i+1}`,`${s.name} ${i+1} — President`,1,c,legacyUnits,m,r,rivals,env);
        const stateForecast=forecastMargins.get(abbr)!,forecastMargin=stateForecast+cdForecasts[i]-cdMean;
        const trueMargin=presTruthMargins.get(abbr)!+(forecastMargin-stateForecast)+studentT4(truthR,3.5);
        const expectedTypeTilts=expectedModeByState.get(abbr)!;
        const v4Cands=[candidate(priorR,'D'),candidate(priorR,'R')];
        if(shakeup) v4Cands.push(...v4PresNames.slice(2).map(candidate=>({...candidate})));
        const units=buildPresUnitsV4(s,v4Cands,forecastMargin,trueMargin,0,outEnv,priorR,truthR,structureR!,storylineEffects,slowCountStates,slowCountTailDraws,truthField!,fieldStateMeans.get(abbr)??0,modeRegime!,turnoutPartisan);
        if(storylineEffects.photoFinish.has(abbr))makePhotoFinishLast(units);
        const lateLean=storylineEffects.lateWindow.get(abbr);
        if(lateLean!==undefined)addLateBallotWindow(units,v4Cands,0,s,outEnv,lateLean,(storylineEffects.latePct.get(abbr)??5)/100);
        districtPresRefs.push({abbr,index:i,label:`${abbr}-${i+1}`,title:`${s.name} ${i+1} — President`});
        contests.push(addContestV4(s,'PRES_CD',`${abbr}-${i+1}`,`${s.name} ${i+1} — President`,1,v4Cands,units,forecastMargin,expectedTypeTilts,0,priorR,rivals,outEnv,priorPollWorld!));
      } else {
        const u=buildUnits(s,c,m,0,env,r);contests.push(addContest(s,'PRES_CD',`${abbr}-${i+1}`,`${s.name} ${i+1} — President`,1,c,u,m,r,rivals,env));
      }
      yield;
    }
  }
  // Keep the public scenario label on the prior stream. Truth shocks stay in the lab reveal.
  if(generationVersion>=4&&priorR&&truthR){
    const signed=(value:number)=>`${value>=0?'D+':'R+'}${Math.abs(value).toFixed(1)}`;
    outEnv.archetype=`Prior world v4 (forecast mood ${signed(forecastMood)})`;
  }
  const v4DownBallot=generationVersion>=4&&!!priorR&&!!truthR&&!!structureR;
  let downBallotStory:V4StoryEffects=storylineEffects;
  const downBallotSlowCountStates=new Set<string>(),downBallotSlowCountTailDraws=new Map<string,number>(),downBallotStoryTailIds=new Set<string>();
  if(v4DownBallot&&!opts.modes.pres&&(opts.modes.sen||opts.modes.hou||opts.modes.gov)) {
    downBallotStory=drawV4Storylines(makeRng(hashSeed(truthSeed+':downballot:story:4')),forecastMargins,expectedTilts,clamp(.7+Math.abs(natShock)/10,.7,1.5));
    if(!opts.modes.pres)for(const detail of downBallotStory.details)detail.units=[];
    storylineEffects=downBallotStory;
    const stateTruthR=makeRng(hashSeed(truthSeed+':downballot:state:4'));
    for(const state of STATES) {
      const forecast=forecastMargins.get(state.abbr)??state.lean,stateShock=studentT4(stateTruthR,Math.sqrt(3.5**2+1.5**2+3**2)*1.25);
      const rareMiss=stateTruthR.chance(.11)?stateTruthR.pick([-1,1])*stateTruthR.range(17,23):0;
      const storyShift=downBallotStory.margin.get(state.abbr)??0,fieldShift=fieldStateMeans.get(state.abbr)!-nationalFieldMean;
      let truth=forecast+(natShock*.55+(regionalShocks[state.region]??0)*.65+stateShock*.18+rareMiss*.35+storyShift+fieldShift*.65)*.75;
      if(downBallotStory.photoFinish.has(state.abbr))truth=downBallotStory.photoFinish.get(state.abbr)!;
      downBallotTruthMargins.set(state.abbr,truth);
    }
  }
  const rngFor=(kind:DownBallotKind,stream:'prior'|'truth'|'structure')=>makeRng(hashSeed(
    stream==='prior'?`${opts.seed}:${kind.toLowerCase()}:prior:4`:`${truthSeed}:${kind.toLowerCase()}:${stream}:4`));
  const modeForKind=():ModeRegime=>({...modeRegime!,state:new Map()});
  const stateForecast=(state:StateInfo)=>forecastMargins.get(state.abbr)??state.lean;
  const stateTruth=(state:StateInfo)=>downBallotTruthMargins.get(state.abbr)??stateForecast(state);
  const expectedShift=(state:StateInfo)=>expectedModeByState.get(state.abbr)??[0,0,0] as [number,number,number];
  if(opts.modes.hou&&v4DownBallot) {
    const prior=rngFor('HOU','prior'),truth=rngFor('HOU','truth'),structure=rngFor('HOU','structure'),regime=modeForKind();
    for(const state of STATES) {
      const seats=state.house;if(!seats)continue;
      const rows=COUNTY_DATA[state.abbr]??[[state.name,'County',state.turnout*1000,0,0] as County];
      const districtStructure=Array.from({length:seats},()=>prior.normal(0,seats<=3?7:12)),meanStructure=sum(districtStructure)/seats;
      const stateRaces:Contest[]=[];
      for(let district=0;district<seats;district++) {
        const hasIncumbent=prior.chance(.88),candidateForecast=prior.normal(0,4.5),ticketForecast=prior.normal(0,3.5),districtForecast=districtStructure[district]-meanStructure;
        const unadjustedMargin=stateForecast(state)+districtForecast+candidateForecast+ticketForecast;
        const incumbent=hasIncumbent?(unadjustedMargin>=0?'D':'R'):null,incumbency=incumbent==='D'?3.5:incumbent==='R'?-3.5:0;
        const seatForecastOffset=districtForecast+incumbency+candidateForecast+ticketForecast;
        const cands=[candidate(prior,'D',{incumbent:incumbent==='D'}),candidate(prior,'R',{incumbent:incumbent==='R'})];
        const viableIndependent=prior.chance(.025),independentShare=viableIndependent?prior.range(.06,.18):0;
        if(viableIndependent)cands.push(candidate(prior,'I'));else if(prior.chance(.3))cands.push(candidate(prior,'L'));
        const truthIndependentShare=viableIndependent?clamp(independentShare+truth.normal(0,.02),.04,.25):0;
        const incumbentTruth=incumbency+(incumbent?truth.normal(0,1.3):0),candidateTruth=candidateForecast+truth.normal(0,2.8),ticketSplit=ticketForecast+truth.normal(0,2.5);
        const seatTruthOffset=districtForecast+incumbentTruth+candidateTruth+ticketSplit+truth.normal(0,2.2);
        const forecastMargin=stateForecast(state)+seatForecastOffset,chunks=prior.int(3,5),unitExpected=state.turnout*1000/seats/chunks;
        const label=`${state.abbr}-${String(district+1).padStart(2,'0')}`;
        const specs=opts.houseGeographyVersion!==undefined&&opts.houseGeographyVersion>=2?houseCountySpecs(state,label,rows):Array.from({length:chunks},(_,part)=>{const row=rows[(district*chunks+part)%rows.length];return {row,name:`${row[0]} (part ${part+1})`,expected:Math.max(500,Math.round(unitExpected))};});
        const units=buildDownBallotUnitsV4(state,'HOU',cands,specs,stateForecast(state),stateTruth(state),forecastMargin,seatForecastOffset,seatTruthOffset,independentShare,truthIndependentShare,outEnv,prior,truth,structure,truthField!,fieldStateMeans.get(state.abbr)??0,regime,expectedShift(state),downBallotStory,downBallotSlowCountStates,downBallotSlowCountTailDraws,turnoutPartisan,`HOU-${label}`);
        const volatility=.45+1.35*Math.exp(-((forecastMargin/14)**2));
        const forecastSd=(Math.abs(forecastMargin)<5?9.5:Math.abs(forecastMargin)<15?8.5:7.5)+(incumbent?0:.5);
        const contest=addDownBallotContestV4(state,'HOU',label,`${label} — House`,cands,units,forecastMargin,forecastSd,volatility,expectedShift(state),independentShare,incumbent,prior,rivals,priorPollWorld!);
        appendStoryUnits(downBallotStory,'turnoutShock',state.abbr,units.filter(unit=>unit.urban>.7).map(unit=>`${contest.id}: ${unit.name}`));
        contests.push(contest);stateRaces.push(contest);
        yield;
      }
      if(stateRaces.length) {
        const target=stateRaces.slice().sort((a,b)=>Math.abs((a.forecast?.margin??0))-Math.abs((b.forecast?.margin??0)))[0];
        if(downBallotStory.photoFinish.has(state.abbr)) {
          const last=makePhotoFinishLast(target.units),photoMargin=downBallotStory.photoFinish.get(state.abbr)!;
          forceFinalMargin(target.units,photoMargin);refreshContestResult(target);
          const detail=downBallotStory.details.find(item=>item.kind==='photoFinish'&&item.states.includes(state.abbr));
          if(detail&&last)appendStoryUnits(downBallotStory,'photoFinish',state.abbr,[`${target.id}: ${last.name}, type 2 last`]);
        }
        const lateLean=downBallotStory.lateWindow.get(state.abbr);
        if(lateLean!==undefined){const independentIndex=target.cands.findIndex(candidate=>candidate.party==='I'),independentShare=independentIndex>=0?target.priorState[independentIndex]??0:0,block=addDownBallotLateBallotWindow(target.units,target.cands,independentShare/(state.abbr===outEnv.indep?.home?2.2:1),state,outEnv,lateLean,(downBallotStory.latePct.get(state.abbr)??5)/100);refreshContestResult(target);if(block)appendStoryUnits(downBallotStory,'lateBallotWindow',state.abbr,[`${target.id}: ${block.name}, type 2 last`]);}
        if(downBallotStory.photoFinish.has(state.abbr)||lateLean!==undefined)downBallotStoryTailIds.add(target.id);
      }
      yield;
    }
  }
  if(opts.modes.gov&&v4DownBallot) {
    const prior=rngFor('GOV','prior'),truth=rngFor('GOV','truth'),structure=rngFor('GOV','structure'),regime=modeForKind();
    for(const abbr of GOVERNOR_STATES_2028) {
      const state=STATES.find(item=>item.abbr===abbr)!;
      const hasIncumbent=prior.chance(.65),candidateForecast=prior.normal(0,7),ticketForecast=prior.normal(0,7);
      const incumbent=hasIncumbent?(stateForecast(state)+candidateForecast+ticketForecast>=0?'D':'R'):null,incumbency=incumbent==='D'?4:incumbent==='R'?-4:0;
      const seatForecastOffset=incumbency+candidateForecast+ticketForecast;
      const cands=[candidate(prior,'D',{incumbent:incumbent==='D'}),candidate(prior,'R',{incumbent:incumbent==='R'})];
      const viableIndependent=prior.chance(.08),independentShare=viableIndependent?prior.range(.12,.35):0;
      if(viableIndependent)cands.push(candidate(prior,'I'));else if(prior.chance(.55))cands.push(candidate(prior,'L'));
      const truthIndependentShare=viableIndependent?clamp(independentShare+truth.normal(0,.035),.08,.42):0;
      const incumbentTruth=incumbency+(incumbent?truth.normal(0,2):0),candidateTruth=candidateForecast+truth.normal(0,4),ticketSplit=ticketForecast+truth.normal(0,4.5);
      const seatTruthOffset=incumbentTruth+candidateTruth+ticketSplit,forecastMargin=stateForecast(state)+seatForecastOffset;
      const rows=COUNTY_DATA[state.abbr]??[[state.name,'County',state.turnout*1000,0,0] as County],specs=rows.map(row=>({row,name:row[0]}));
      const units=buildDownBallotUnitsV4(state,'GOV',cands,specs,stateForecast(state),stateTruth(state),forecastMargin,seatForecastOffset,seatTruthOffset,independentShare,truthIndependentShare,outEnv,prior,truth,structure,truthField!,fieldStateMeans.get(state.abbr)??0,regime,expectedShift(state),downBallotStory,downBallotSlowCountStates,downBallotSlowCountTailDraws,turnoutPartisan);
      if(downBallotStory.photoFinish.has(state.abbr)){const last=makePhotoFinishLast(units);forceFinalMargin(units,downBallotStory.photoFinish.get(state.abbr)!);if(last)appendStoryUnits(downBallotStory,'photoFinish',state.abbr,[`GOV-${abbr}: ${last.name}, type 2 last`]);}
      const lateLean=downBallotStory.lateWindow.get(state.abbr);if(lateLean!==undefined){const block=addDownBallotLateBallotWindow(units,cands,truthIndependentShare/(state.abbr===outEnv.indep?.home?2.2:1),state,outEnv,lateLean,(downBallotStory.latePct.get(state.abbr)??5)/100);if(block)appendStoryUnits(downBallotStory,'lateBallotWindow',state.abbr,[`GOV-${abbr}: ${block.name}, type 2 last`]);}
      const volatility=.45+1.35*Math.exp(-((forecastMargin/14)**2)),forecastSd=(Math.abs(forecastMargin)<5?11:Math.abs(forecastMargin)<15?9.5:8.5)+(incumbent?0:1);
      const contest=addDownBallotContestV4(state,'GOV',abbr,`${state.name} — Governor`,cands,units,forecastMargin,forecastSd,volatility,expectedShift(state),independentShare,incumbent,prior,rivals,priorPollWorld!);
      appendStoryUnits(downBallotStory,'turnoutShock',state.abbr,units.filter(unit=>unit.urban>.7).map(unit=>`${contest.id}: ${unit.name}`));
      if(downBallotStory.photoFinish.has(state.abbr)||lateLean!==undefined)downBallotStoryTailIds.add(contest.id);
      contests.push(contest);
      yield;
    }
  }
  // Keep the original shuffle intact for legacy exports; new nights draw Senate races from the 50 states.
  const senateStates = generationVersion === 1 ? STATES.slice() : STATES.filter(s => s.abbr !== 'DC');
  if(opts.modes.sen&&v4DownBallot) {
    const prior=rngFor('SEN','prior'),truth=rngFor('SEN','truth'),structure=rngFor('SEN','structure'),regime=modeForKind();
    const selected=new Set(prior.shuffle(senateStates.filter(state=>state.abbr!=='DC')).slice(0,prior.int(32,36)).map(state=>state.abbr));
    for(const state of STATES)if(selected.has(state.abbr)) {
      const hasIncumbent=prior.chance(.6),candidateForecast=prior.normal(0,4.5),ticketForecast=prior.normal(0,2.5);
      const incumbent=hasIncumbent?(stateForecast(state)+candidateForecast+ticketForecast>=0?'D':'R'):null,incumbency=incumbent==='D'?4:incumbent==='R'?-4:0;
      const seatForecastOffset=incumbency+candidateForecast+ticketForecast;
      const cands=[candidate(prior,'D',{incumbent:incumbent==='D'}),candidate(prior,'R',{incumbent:incumbent==='R'})];
      const viableIndependent=prior.chance(.12),independentShare=viableIndependent?prior.range(.12,.4):0;
      if(viableIndependent)cands.push({...candidate(prior,'I',{caucus:prior.pick(['D','R'] as const)} )});else if(prior.chance(.7))cands.push(candidate(prior,'L'));
      const truthIndependentShare=viableIndependent?clamp(independentShare+truth.normal(0,.025),.08,.48):0;
      const incumbentTruth=incumbency+(incumbent?truth.normal(0,1.5):0),candidateTruth=candidateForecast+truth.normal(0,3),ticketSplit=ticketForecast+truth.normal(0,1.8);
      const seatTruthOffset=incumbentTruth+candidateTruth+ticketSplit,forecastMargin=stateForecast(state)+seatForecastOffset;
      const rows=COUNTY_DATA[state.abbr]??[[state.name,'County',state.turnout*1000,0,0] as County];
      const units=buildDownBallotUnitsV4(state,'SEN',cands,rows.map(row=>({row,name:row[0]})),stateForecast(state),stateTruth(state),forecastMargin,seatForecastOffset,seatTruthOffset,independentShare,truthIndependentShare,outEnv,prior,truth,structure,truthField!,fieldStateMeans.get(state.abbr)??0,regime,expectedShift(state),downBallotStory,downBallotSlowCountStates,downBallotSlowCountTailDraws,turnoutPartisan);
      if(downBallotStory.photoFinish.has(state.abbr)){const last=makePhotoFinishLast(units);forceFinalMargin(units,downBallotStory.photoFinish.get(state.abbr)!);if(last)appendStoryUnits(downBallotStory,'photoFinish',state.abbr,[`SEN-${state.abbr}: ${last.name}, type 2 last`]);}
      const lateLean=downBallotStory.lateWindow.get(state.abbr);if(lateLean!==undefined){const block=addDownBallotLateBallotWindow(units,cands,truthIndependentShare/(state.abbr===outEnv.indep?.home?2.2:1),state,outEnv,lateLean,(downBallotStory.latePct.get(state.abbr)??5)/100);if(block)appendStoryUnits(downBallotStory,'lateBallotWindow',state.abbr,[`SEN-${state.abbr}: ${block.name}, type 2 last`]);}
      const volatility=.45+1.35*Math.exp(-((forecastMargin/14)**2)),forecastSd=(Math.abs(forecastMargin)<5?9.5:Math.abs(forecastMargin)<15?8.5:7.5)+(incumbent?0:.5);
      const contest=addDownBallotContestV4(state,'SEN',state.abbr,`${state.name} — Senate`,cands,units,forecastMargin,forecastSd,volatility,expectedShift(state),independentShare,incumbent,prior,rivals,priorPollWorld!);
      appendStoryUnits(downBallotStory,'turnoutShock',state.abbr,units.filter(unit=>unit.urban>.7).map(unit=>`${contest.id}: ${unit.name}`));
      if(downBallotStory.photoFinish.has(state.abbr)||lateLean!==undefined)downBallotStoryTailIds.add(contest.id);
      contests.push(contest);
      yield;
    }
  }
  if(opts.modes.sen&&!v4DownBallot){const chosen=new Set(r.shuffle(senateStates).slice(0,r.int(32,36)).map(s=>s.abbr));for(const s of STATES)if(chosen.has(s.abbr)){const margin=stateMargins.get(s.abbr)!*.85+s.lean*.15+r.normal(0,4.5)+(r.chance(.6)?(r.chance(.5)?3:-3):0)+r.normal(0,1.5);const incumbent=r.chance(.6)?r.pick(['D','R'] as const):null;const c=[candidate(r,'D',{incumbent:incumbent==='D'}),candidate(r,'R',{incumbent:incumbent==='R'})];const viableI=r.chance(.12),iShare=viableI?r.range(.12,.4):0;if(viableI)c.push({...candidate(r,'I',{caucus:r.pick(['D','R'] as const)} )});else if(r.chance(.7))c.push(candidate(r,'L'));const geo=sharedGeo.get(s.abbr);const units=geo?buildUnits(s,c,margin,iShare,env,r,geo):buildUnits(s,c,margin,iShare,env,r);contests.push(addContest(s,'SEN',s.abbr,`${s.name} — Senate`,0,c,units,margin,r,rivals,env));yield;}}
  if(opts.modes.hou&&!v4DownBallot){for(const s of STATES){const seats=s.house;if(!seats)continue;let ds=Array.from({length:seats},()=>r.normal(0,seats<=3?7:12));const avg=ds.reduce((a,b)=>a+b,0)/seats;ds=ds.map(x=>s.lean+x-avg);if(seats>2&&r.chance(.4)){const disadvantaged=s.lean>=0?'R':'D',sign=disadvantaged==='D'?1:-1;for(let i=0;i<Math.ceil(seats*.25);i++)ds[i]=sign*35+r.normal(0,3);const dmean=ds.reduce((a,b)=>a+b,0)/seats;ds=ds.map(x=>x-dmean+s.lean);}
    const timeline=buildUnits(s,[candidate(r,'D'),candidate(r,'R')],s.lean,0,env,r);
    for(let j=0;j<seats;j++){const margin=.8*(ds[j]+stateMargins.get(s.abbr)!-s.lean)+env.houseDelta+(r.chance(.88)?r.pick([-3,3]):0)+r.normal(0,3.5),incumbent=r.chance(.88)?r.pick(['D','R'] as const):null,c=[candidate(r,'D',{incumbent:incumbent==='D'}),candidate(r,'R',{incumbent:incumbent==='R'})];if(r.chance(.3))c.push(candidate(r,'L'));if(r.chance(.025))c.push(candidate(r,'I'));const chunks=r.int(3,5),rows=COUNTY_DATA[s.abbr]??[[s.name,'County',s.turnout*1000,0,0] as County], units:Unit[]=[];
      if(opts.houseGeographyVersion!==undefined&&opts.houseGeographyVersion>=2){
        const specs=houseCountySpecs(s,`${s.abbr}-${String(j+1).padStart(2,'0')}`,rows);
        const profiles=new Map(timeline.map(unit=>[unit.fips,unit]));
        const countyMean=sum(specs.map(spec=>(spec.row[6]?.[2]??s.lean)*spec.expected))/Math.max(1,sum(specs.map(spec=>spec.expected)));
        for(let index=0;index<specs.length;index++){
          const spec=specs[index],profile=profiles.get(spec.row[5]),urban=profile?.urban??.5;
          const profileTotal=profile?.batches.reduce((total,batch)=>total+sum(batch.votes),0)??0;
          const parts=profile?profile.batches.map(batch=>({t:batch.t,type:batch.type,fraction:sum(batch.votes)/Math.max(1,profileTotal)})):
            countyReportingParts(presCountProfile(s),urban,s.central,index,r).map(part=>({t:Math.round((s.close-18)*60+part.time),type:part.type,fraction:part.fraction}));
          const countyOffset=(spec.row[6]?.[2]??s.lean)-countyMean;
          const unit=makeUnit(spec.name,spec.expected,urban,parts,margin+countyOffset,s,c,0,env,r);
          unit.fips=spec.row[5];if(spec.row[6])unit.history=[spec.row[6][0],spec.row[6][1],spec.row[6][2]];
          units.push(unit);
        }
      }else for(let z=0;z<chunks;z++){const county=rows[(j*chunks+z)%rows.length][0];const expected=Math.max(500,Math.round(s.turnout*1000/seats/chunks));const profile=timeline[(j*chunks+z)%timeline.length];const parts=profile.batches.map(b=>({t:b.t,type:b.type,fraction:sum(b.votes)/Math.max(1,profile.batches.reduce((v,x)=>v+sum(x.votes),0))}));const u=makeUnit(`${county} (part)`,expected,profile.urban,parts,margin,s,c,0,env,r);units.push(u);}contests.push(addContest(s,'HOU',`${s.abbr}-${String(j+1).padStart(2,'0')}`,`${s.abbr}-${String(j+1).padStart(2,'0')} — House`,0,c,units,margin,r,rivals,env));yield;}}
  }
  const up = opts.modes.sen ? contests.filter(c => c.kind === 'SEN').length : 0;
  const holdovers = generationVersion === 1 ? 66 : 100 - up;
  const independentHoldoverChance = generationVersion === 1 ? .5 : .03;
  const seatWinner=r.chance(.5)?'D':'R';let dHold=0,rHold=0,iHoldD=0,iHoldR=0;for(let i=0;i<holdovers;i++){const p=r.chance(independentHoldoverChance)?'I':r.chance(.5)?'D':'R';if(p==='D')dHold++;else if(p==='R')rHold++;else if(r.chance(.55))iHoldD++;else iHoldR++;}
  const senBase={dHold,rHold,iHoldD,iHoldR,up,vpParty:seatWinner as 'D'|'R'};
  // A separate random stream keeps every existing federal race (and Senate holdovers)
  // byte-for-byte identical when governor coverage is added to the same night.
  if (opts.modes.gov&&!v4DownBallot) {
    const gr = makeRng(hashSeed(`${opts.seed}:governors:1`));
    for (const abbr of GOVERNOR_STATES_2028) {
      const s = STATES.find(state => state.abbr === abbr)!;
      const incumbent = gr.chance(.65) ? gr.pick(['D', 'R'] as const) : null;
      // Local candidate strength and incumbency allow split-ticket governor results.
      const margin = .55 * stateMargins.get(abbr)! + .45 * s.lean + gr.normal(0, 8) + (incumbent === 'D' ? 4 : incumbent === 'R' ? -4 : 0);
      const cands = [candidate(gr, 'D', { incumbent: incumbent === 'D' }), candidate(gr, 'R', { incumbent: incumbent === 'R' })];
      const viableIndependent = gr.chance(.08);
      const independentShare = viableIndependent ? gr.range(.12, .35) : 0;
      if (viableIndependent) cands.push(candidate(gr, 'I'));
      else if (gr.chance(.55)) cands.push(candidate(gr, 'L'));
      const units = buildUnits(s, cands, margin, independentShare, env, gr);
      const contest = addContest(s, 'GOV', abbr, `${s.name} — Governor`, 0, cands, units, margin, gr, rivals, env);
      contest.incumbentParty = incumbent;
      contests.push(contest);
      yield;
    }
  }
  yield;
  const order:Record<Kind,number>={PRES:0,PRES_CD:1,SEN:2,HOU:3,GOV:4};contests.sort((a,b)=>order[a.kind]-order[b.kind]||a.closeT-b.closeT||a.id.localeCompare(b.id));
  yield;
  const presidentialCandidates = opts.modes.pres ? normalizePresidentialNames(opts.presidentialCandidates) : undefined;
  applyPresidentialNames(contests, presidentialCandidates);
  if(generationVersion>=4&&priorR&&truthR){
    compressV4BatchTimes(contests,storylineEffects,slowCountTailDraws,downBallotSlowCountTailDraws,downBallotStoryTailIds);
    yield;
  }
  const scenario: Scenario = {generationVersion,...(shakeup?{shakeup}:{}),...(opts.houseGeographyVersion===undefined?{}:{houseGeographyVersion:opts.houseGeographyVersion}),...(generationVersion>=4&&priorR&&truthR?{lab:{version:4,storylines:[...storylineEffects.details.map(x=>`${x.kind}: ${x.states.join(', ')}`),...(shakeup?[`shakeup: ${shakeup.flavor}`]:[])],storylineDetails:storylineEffects.details,slowCountStates:[...slowCountStates],downBallotSlowCountStates:[...downBallotSlowCountStates],forecastMood,natShock,regionalShocks,truthNat,structureStrength,priorModeRegime:priorModeRegime?.name,modeRegime:modeRegime?.name,regimeSurprise}}:{}),...(presidentialCandidates ? {presidentialCandidates} : {}),...(opts.observer ? {observer:{station:pickStation(hashSeed(opts.seed),opts.observer.station),reckless:opts.observer.reckless??false,stationMode:opts.observer.stationMode??'ai'}}:{}),playMode:opts.playMode??'live',turnMinutes:opts.turnMinutes??2,seed:opts.seed,env:outEnv,contests,rivals,senBase,modes:opts.modes,network:opts.observer?pickStation(hashSeed(opts.seed),opts.observer.station).name:opts.network,assist:opts.assist,endT:Math.max(0,...contests.flatMap(c=>c.units.flatMap(u=>u.batches.map(batch=>batch.t))))};
  const result = generationVersion >= 4
    ? applyV4SituationModifiers(scenario, opts.difficulty ?? 'normal')
    : scenario;
  if(shakeup) {
    applyShakeupTruth(result.contests,shakeup);
    applyShakeupDownBallot(result.contests,shakeup,opts.seed);
    shakeup.candidates.forEach(candidateInfo=>{
      candidateInfo.name=result.contests.find(contest=>contest.kind==='PRES')?.cands[candidateInfo.index]?.name??candidateInfo.name;
    });
    result.shakeup=shakeup;
  }
  // House geography 3: district presidential races are cut last, from the final statewide truth (after the
  // difficulty modifiers and shake-up have rewritten it), so the district votes add back to the statewide votes.
  // The legacy district draws above still run, so every other race is unchanged.
  if(opts.houseGeographyVersion===3)for(const ref of districtPresRefs){
    const index=result.contests.findIndex(c=>c.kind==='PRES_CD'&&c.id===`PRES_CD-${ref.label}`);
    const statewideContest=result.contests.find(c=>c.kind==='PRES'&&c.state===ref.abbr)!;
    result.contests[index]=derivePresDistrictContest(STATES.find(state=>state.abbr===ref.abbr)!,ref.index,statewideContest,ref.label,ref.title,priorIndep?.share??.012,rivals,outEnv,priorPollWorld!,opts.seed);
  }
  return result;
}
