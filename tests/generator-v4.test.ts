import fixture from './fixtures/v3-hashes.json' with { type: 'json' };
import { generateScenario } from '../src/sim/generate';
import { countyCoordinates } from '../src/sim/structure';
import { Game } from '../src/sim/engine';
import { GOVERNOR_STATES_2028, STATES } from '../src/sim/data';
import type { Contest, SetupOptions } from '../src/sim/types';

function ok(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function equal(actual: unknown, expected: unknown, message: string) { if (!Object.is(actual, expected)) throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`); }
function deepEqual(actual: unknown, expected: unknown, message: string) { if (JSON.stringify(actual) !== JSON.stringify(expected)) { const a=actual as Record<string,unknown>, b=expected as Record<string,unknown>; const fields=Object.keys(a).filter(key=>JSON.stringify(a[key])!==JSON.stringify(b[key])); throw new Error(`${message}; differing fields: ${fields.join(', ')}`); } }
async function sha256(value: string): Promise<string> { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join(''); }
function baseOptions(seed: string, generationVersion: 1 | 2 | 3 | 4, modes: SetupOptions['modes']): SetupOptions {
  return { seed, generationVersion, modes, network: 'Baseline', assist: 'analyst' };
}
function finalMargin(c: Contest): number { return (c.finalVotes[0] - c.finalVotes[1]) / Math.max(1, c.finalVotes[0] + c.finalVotes[1]) * 100; }
function shareMargin(shares: number[]): number { return (shares[0] - shares[1]) / Math.max(1e-9, shares[0] + shares[1]) * 100; }
function std(values: number[]): number { const mean = values.reduce((a, b) => a + b, 0) / values.length; return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length); }
function rms(values: number[]): number { return Math.sqrt(values.reduce((total, value) => total + value * value, 0) / values.length); }
function pollLeaderDiffers(c: Contest): boolean { return !!c.pollAvg && (c.pollAvg[0] >= c.pollAvg[1]) !== (c.winner === 0); }
function signedPrior(value: number): string { return `${value >= 0 ? 'D+' : 'R+'}${Math.abs(value).toFixed(1)}`; }
function deskProjection(c: Contest): unknown {
  return { id:c.id,kind:c.kind,state:c.state,stateName:c.stateName,label:c.label,title:c.title,ev:c.ev,closeT:c.closeT,cands:c.cands,unitWord:c.unitWord,forecast:c.forecast,priorState:c.priorState,shiftHat:c.shiftHat,preSd:c.preSd,polls:c.polls,pollAvg:c.pollAvg,exit:c.exit,rating:c.rating,ratingParty:c.ratingParty,preExpect:c.preExpect,weight:c.weight,incumbentParty:c.incumbentParty,units:c.units.map(u=>({name:u.name,fips:u.fips,history:u.history,basis:u.basis,expected:u.expected,plannedBatchCount:u.plannedBatchCount,expShare:u.expShare,prior:u.prior,urban:u.urban})) };
}
function withoutBatchTimes(contests: Contest[]): unknown { return contests.map(contest=>({...contest,units:contest.units.map(unit=>({...unit,batches:unit.batches.map(batch=>({...batch,t:0}))}))})); }

equal(Object.keys(fixture.hashes).length, 180, 'legacy fixture covers 30 seeds per version and mode set');
const legacyHashes=fixture.hashes as Record<string,string>;
for (const version of [1, 2, 3] as const) for (const mode of ['all', 'pres'] as const) for (let i = 0; i < 30; i++) {
  const seed = `v3-${version}-${mode}-${String(i).padStart(2, '0')}`;
  const modes = mode === 'all' ? { pres: true, sen: true, hou: true, gov: true } : { pres: true, sen: false, hou: false, gov: false };
  const scenario = generateScenario(baseOptions(seed, version, modes));
  const digest = await sha256(JSON.stringify(scenario));
  equal(digest, legacyHashes[`${version}/${mode}/${seed}`], `v${version} ${mode} hash ${seed}`);
}
console.log(`v1-v3 fixtures: ${Object.keys(fixture.hashes).length} hashes match base commit ${fixture.baseCommit}`);

let changedPresResults = 0, checkedPresResults = 0, changedSchedules=0, changedStorylines=0, changedStructure=0, changedRegime=0, changedSurprise=0;
for (let i = 0; i < 50; i++) {
  const seed = `v4-independent-${String(i).padStart(3, '0')}`;
  const first = generateScenario({ ...baseOptions(seed, 4, { pres: true, sen: false, hou: false }), labTruthSalt: 'salt-a' });
  const second = generateScenario({ ...baseOptions(seed, 4, { pres: true, sen: false, hou: false }), labTruthSalt: 'salt-b' });
  if(first.lab!.structureStrength!==second.lab!.structureStrength)changedStructure++;
  if(first.lab!.modeRegime!==second.lab!.modeRegime)changedRegime++;
  if(first.lab!.regimeSurprise!==second.lab!.regimeSurprise)changedSurprise++;
  equal(first.lab!.priorModeRegime,second.lab!.priorModeRegime,`${seed} prior mode regime depends only on prior stream`);
  deepEqual(first.env, second.env, `${seed} public environment depends only on prior stream`);
  deepEqual(first.env.nationalPoll, second.env.nationalPoll, `${seed} national poll depends only on prior stream`);
  const forecastMood = first.lab!.forecastMood;
  const expectedArchetype = `Prior world v4 (forecast mood ${signedPrior(forecastMood)})`;
  ok(first.env.archetype.startsWith('Prior world v4 (forecast mood '), `${seed} v4 archetype prefix`);
  equal(first.env.archetype, expectedArchetype, `${seed} v4 archetype values`);
  const firstPres = first.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD');
  const secondPres = second.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD');
  if(JSON.stringify(first.lab?.storylineDetails)!==JSON.stringify(second.lab?.storylineDetails))changedStorylines++;
  equal(firstPres.length, secondPres.length, `${seed} contest counts`);
  for (let j = 0; j < firstPres.length; j++) {
    const a = firstPres[j], b = secondPres[j];
    deepEqual(deskProjection(a), deskProjection(b), `${seed}:${a.id} desk data depends only on prior stream`);
    for(const unit of a.units){
      ok(unit.expShare.every(value=>value>=0)&&Math.abs(unit.expShare.reduce((total,value)=>total+value,0)-1)<1e-9,`${seed}:${a.id}:${unit.name} has valid expected reporting shares`);
      if(unit.fips)ok(unit.basis?.length===6&&unit.basis.every(Number.isFinite),`${seed}:${a.id}:${unit.name} exposes six public county covariates`);
    }
    if(JSON.stringify(a.units.map(u=>u.batches.map(batch=>[batch.t,batch.type])))!==JSON.stringify(b.units.map(u=>u.batches.map(batch=>[batch.t,batch.type]))))changedSchedules++;
    if (a.kind === 'PRES') { checkedPresResults++; if (JSON.stringify(a.finalVotes) !== JSON.stringify(b.finalVotes)) changedPresResults++; }
  }
}
ok(changedPresResults / checkedPresResults >= .9, `truth salt changed ${changedPresResults}/${checkedPresResults} presidential results`);
ok(changedSchedules>0, 'truth salt did not change any actual batch schedules');
ok(changedStorylines>0, 'truth salt did not change any storyline reveal');
ok(changedStructure>0&&changedRegime>0,'truth salt did not change structure strength and mode regime');
ok(changedSurprise>0,'truth salt did not change the truth-regime surprise draw');
console.log(`prior/truth independence: complete desk projection matched for 50 seeds; storylines changed in ${changedStorylines} scenarios; structure strength in ${changedStructure}; mode regime in ${changedRegime}; batch schedules changed in ${changedSchedules} state contests; presidential results changed in ${changedPresResults}/${checkedPresResults} contests`);

const pollKinds=['PRES','PRES_CD','SEN','GOV','HOU'] as const;
type PollKind=typeof pollKinds[number];
type RatingName='Safe'|'Likely'|'Lean'|'Toss-up';
const ratings:RatingName[]=['Safe','Likely','Lean','Toss-up'];
const blankNumbers=()=>Object.fromEntries(pollKinds.map(kind=>[kind,0])) as Record<PollKind,number>;
const pollErrorByKind=Object.fromEntries(pollKinds.map(kind=>[kind,[] as number[]])) as Record<PollKind,number[]>;
const ratingCounts=Object.fromEntries(pollKinds.map(kind=>[kind,Object.fromEntries(ratings.map(rating=>[rating,0]))])) as Record<PollKind,Record<RatingName,number>>;
const ratingWrong=blankNumbers(),likelyWrong=blankNumbers(),ratingTotal=blankNumbers(),pollCoverage=blankNumbers(),contestTotal=blankNumbers(),exitTotal=blankNumbers(),truthChanged=blankNumbers(),truthChecked=blankNumbers();
const perNightPresErrors:number[]=[];
const perNightOfficeErrors=Object.fromEntries((['SEN','GOV','HOU'] as const).map(kind=>[kind,[] as number[]])) as Record<'SEN'|'GOV'|'HOU',number[]>;
const populationCounts:Record<'LV'|'RV'|'A',number>={LV:0,RV:0,A:0};
let sponsorPollCount=0,housePollCount=0,houseCompetitivePollCount=0,houseNoPollCount=0,likelyWrongTotal=0;
const largeHouseStates=new Set(['CA','TX','FL','NY','PA','IL']);
for(let seedIndex=0;seedIndex<30;seedIndex++) {
  const seed=`v4-poll-firewall-${String(seedIndex).padStart(2,'0')}`;
  const allModes={pres:true,sen:true,hou:true,gov:true};
  const first=generateScenario(baseOptions(seed,4,allModes));
  const salted=generateScenario({...baseOptions(seed,4,allModes),labTruthSalt:'poll-firewall'});
  deepEqual(first.env,salted.env,`${seed} every public environment field is prior-only`);
  const saltedById=new Map(salted.contests.map(contest=>[contest.id,contest]));
  for(const contest of first.contests) {
    const kind=contest.kind as PollKind,other=saltedById.get(contest.id)!;
    contestTotal[kind]++;
    deepEqual(deskProjection(contest),deskProjection(other),`${seed}:${contest.id} every desk field is identical across truth salts`);
    const truth=JSON.stringify([contest.finalVotes,contest.winner,contest.units.map(unit=>unit.batches)]);
    const saltedTruth=JSON.stringify([other.finalVotes,other.winner,other.units.map(unit=>unit.batches)]);
    truthChecked[kind]++;if(truth!==saltedTruth)truthChanged[kind]++;
    ratingTotal[kind]++;ratingCounts[kind][contest.rating]++;
    const actualParty=contest.cands[contest.winner]?.party;
    if(contest.ratingParty!==actualParty){ratingWrong[kind]++;if(contest.rating==='Likely'){likelyWrong[kind]++;likelyWrongTotal++;}}
    if(contest.pollAvg) {
      pollCoverage[kind]++;
      pollErrorByKind[kind].push(shareMargin(contest.pollAvg)-finalMargin(contest));
      if(contest.kind==='HOU'&&Math.abs(contest.forecast?.margin??99)<10)houseCompetitivePollCount++;
      if(contest.kind==='HOU')housePollCount++;
    }
    if(contest.kind==='HOU'&&!contest.polls.length)houseNoPollCount++;
    if(contest.kind==='PRES'||contest.kind==='SEN'||contest.kind==='GOV')ok(!!contest.exit,`${contest.id} statewide exit poll exists`);
    if(contest.kind==='PRES_CD')equal(contest.exit,null,`${contest.id} district race has no exit poll`);
    if(contest.kind==='HOU'&&contest.exit)ok(largeHouseStates.has(contest.state),`${contest.id} House exit poll is in a large state`);
    if(contest.exit) {
      exitTotal[kind]++;
      ok(contest.exit.n>=450&&contest.exit.n<=2200,`${contest.id} exit sample size is plausible`);
      ok(Math.abs(contest.exit.shares.reduce((total,share)=>total+share,0)-1)<1e-9,`${contest.id} exit shares sum to one`);
    }
    for(const poll of contest.polls) {
      populationCounts[poll.pop]++;
      ok(poll.daysOut>=1&&poll.daysOut<=45,`${contest.id} poll field date is plausible`);
      ok(poll.n>=400&&poll.n<=2400,`${contest.id} poll sample size is plausible`);
      ok(poll.undecided>=.025&&poll.undecided<=.16,`${contest.id} undecided share is plausible`);
      if(poll.sponsor)sponsorPollCount++;
    }
  }
  const nightErrors=first.contests.filter(contest=>contest.kind==='PRES'&&contest.pollAvg).map(contest=>shareMargin(contest.pollAvg!)-finalMargin(contest));
  perNightPresErrors.push(nightErrors.reduce((total,error)=>total+error,0)/nightErrors.length);
  for(const kind of ['SEN','GOV','HOU'] as const) {
    const errors=first.contests.filter(contest=>contest.kind===kind&&contest.pollAvg).map(contest=>shareMargin(contest.pollAvg!)-finalMargin(contest));
    if(errors.length)perNightOfficeErrors[kind].push(errors.reduce((total,error)=>total+error,0)/errors.length);
  }
}
for(const kind of pollKinds) {
  const errors=pollErrorByKind[kind],coverage=pollCoverage[kind]/Math.max(1,contestTotal[kind]);
  const mean=errors.reduce((total,error)=>total+error,0)/Math.max(1,errors.length),errorRms=rms(errors);
  const wrongRate=ratingWrong[kind]/Math.max(1,ratingTotal[kind]);
  const targetRms=kind==='SEN'?[4.5,7.5]:kind==='GOV'?[5,8.5]:kind==='HOU'?[6,10]:kind==='PRES'?[2.8,5.5]:null;
  if(targetRms)ok(errorRms>=targetRms[0]&&errorRms<=targetRms[1],`${kind} poll-average RMS ${errorRms.toFixed(2)} must be within ${targetRms[0]}-${targetRms[1]} points`);
  if(kind==='PRES')ok(coverage===1,`${kind} polling coverage ${(100*coverage).toFixed(1)}% must include every state`);
  if(kind==='SEN'||kind==='GOV')ok(coverage>=.65,`${kind} polling coverage ${(100*coverage).toFixed(1)}% must include most races`);
  if(kind==='HOU')ok(coverage>.03&&coverage<.3,`${kind} polling coverage ${(100*coverage).toFixed(1)}% must cover only some seats`);
  ok(Math.abs(mean)<2.5,`${kind} poll error mean ${mean.toFixed(2)} must stay near zero`);
  const shares=Object.fromEntries(ratings.map(rating=>[rating,ratingCounts[kind][rating]/Math.max(1,ratingTotal[kind])])) as Record<RatingName,number>;
  ok(ratingCounts[kind].Safe+ratingCounts[kind].Likely+ratingCounts[kind].Lean+ratingCounts[kind]['Toss-up']===ratingTotal[kind],`${kind} rating shares must cover every race exactly once`);
  ok(shares.Safe>=.25&&shares.Safe<=.85&&shares.Likely>=.05&&shares.Likely<=.45&&shares.Lean>=.03&&shares.Lean<=.35&&shares['Toss-up']>=.015&&shares['Toss-up']<=.30,`${kind} rating distribution is outside plausible ranges`);
  const wrongRateLimit=kind==='SEN'||kind==='GOV' ? 0.06 : kind==='HOU' ? 0.05 : kind==='PRES' ? 0.06 : 0.25;
  ok(wrongRate>0&&wrongRate<=wrongRateLimit,`${kind} rating wrong-party rate ${(100*wrongRate).toFixed(2)}% must be nonzero and at most ${(100*wrongRateLimit).toFixed(0)}%`);
  ok(truthChanged[kind]>0,`${kind} truth salt did not change any final result`);
  const ratingSummary=ratings.map(rating=>`${rating} ${(100*ratingCounts[kind][rating]/Math.max(1,ratingTotal[kind])).toFixed(1)}%`).join(', ');
  console.log(`30-seed ${kind}: polls ${pollCoverage[kind]}/${contestTotal[kind]} (${(100*coverage).toFixed(1)}%), poll error mean/RMS ${mean.toFixed(2)}/${errorRms.toFixed(2)}, ratings ${ratingSummary}, wrong ${(100*wrongRate).toFixed(2)}%, truth salt changed ${truthChanged[kind]}/${truthChecked[kind]}`);
}
const presPollRms=rms(pollErrorByKind.PRES);
for(const kind of ['SEN','GOV','HOU'] as const) {
  const nightSd=std(perNightOfficeErrors[kind]);
  ok(nightSd>1.5,`${kind} night-average polling error SD ${nightSd.toFixed(2)} must show substantial shared error`);
  ok(Math.min(...perNightOfficeErrors[kind].map(Math.abs))<2&&Math.max(...perNightOfficeErrors[kind].map(Math.abs))>3,`${kind} nights should include close and poor poll averages`);
}
ok(std(perNightPresErrors)>1.5,`night-level presidential poll error SD ${std(perNightPresErrors).toFixed(2)} must show shared systematic error`);
ok(Math.min(...perNightPresErrors.map(Math.abs))<1.5&&Math.max(...perNightPresErrors.map(Math.abs))>3,`polling nights should include both close and poor averages`);
ok(likelyWrongTotal>0,'at least one honest Likely rating must flip');
ok(sponsorPollCount>0,'v4 polls must include disclosed partisan sponsor polls');
ok(populationCounts.LV>0&&populationCounts.RV>0&&populationCounts.A>0,'poll coverage must include LV, RV and adult samples');
ok(housePollCount>0&&houseCompetitivePollCount/housePollCount>.75&&houseNoPollCount>contestTotal.HOU*.7,'House polling must be sparse and concentrated in competitive districts');
ok(exitTotal.PRES===contestTotal.PRES&&exitTotal.SEN===contestTotal.SEN&&exitTotal.GOV===contestTotal.GOV&&exitTotal.PRES_CD===0,'exit polls are limited to statewide races');
ok(exitTotal.HOU>0&&exitTotal.HOU<contestTotal.HOU*.05,'only a few large-state House races get exit polls');
console.log(`30-seed poll structure: PRES per-night error SD ${std(perNightPresErrors).toFixed(2)} (range ${Math.min(...perNightPresErrors).toFixed(2)} to ${Math.max(...perNightPresErrors).toFixed(2)}); exit samples PRES/SEN/GOV/HOU=${exitTotal.PRES}/${exitTotal.SEN}/${exitTotal.GOV}/${exitTotal.HOU}; sponsor polls=${sponsorPollCount}`);
for(const kind of ['SEN','GOV','HOU'] as const)console.log(`30-seed ${kind} per-night average error SD ${std(perNightOfficeErrors[kind]).toFixed(2)} (range ${Math.min(...perNightOfficeErrors[kind]).toFixed(2)} to ${Math.max(...perNightOfficeErrors[kind]).toFixed(2)})`);

for(let seedIndex=0;seedIndex<3;seedIndex++) {
  const seed=`v4-poll-modes-${seedIndex}`;
  const all=generateScenario(baseOptions(seed,4,{pres:true,sen:true,gov:true,hou:true}));
  for(const [kind,modes] of [['PRES',{pres:true,sen:false,gov:false,hou:false}],['PRES_CD',{pres:true,sen:false,gov:false,hou:false}],['SEN',{pres:false,sen:true,gov:false,hou:false}],['GOV',{pres:false,sen:false,gov:true,hou:false}],['HOU',{pres:false,sen:false,gov:false,hou:true}]] as const) {
    const only=generateScenario(baseOptions(seed,4,modes)),onlyById=new Map(only.contests.map(contest=>[contest.id,contest]));
    for(const contest of all.contests.filter(contest=>contest.kind===kind))deepEqual(deskProjection(contest),deskProjection(onlyById.get(contest.id)!),`${seed}:${contest.id} poll fields do not depend on enabled modes`);
  }
}
console.log('poll mode independence: all kinds match their single-mode generation');

const statisticalContests: Contest[] = [];
for (let i = 0; i < 200; i++) {
  statisticalContests.push(...generateScenario(baseOptions(`v4-stat-${String(i).padStart(3, '0')}`, 4, { pres: true, sen: false, hou: false })).contests.filter(c => c.kind === 'PRES'));
}
const withPolls = statisticalContests.filter(c => c.pollAvg && c.forecast);
const pollResiduals = withPolls.map(c => shareMargin(c.pollAvg!) - finalMargin(c));
const exitResiduals = withPolls.filter(c => c.exit).map(c => shareMargin(c.exit!.shares) - finalMargin(c));
const meanPollResidual = pollResiduals.reduce((a, b) => a + b, 0) / pollResiduals.length;
const competitive = withPolls.filter(c => Math.abs(c.forecast!.margin) < 5);
const competitiveMismatch = competitive.filter(pollLeaderDiffers).length / competitive.length;
const statewidePollCoverage = statisticalContests.filter(c => c.polls.length >= 2).length / statisticalContests.length;
ok(rms(pollResiduals) >= 2.8 && rms(pollResiduals) <= 5.4, `statewide presidential poll error RMS ${rms(pollResiduals)} must be about 3-5 points`);
ok(rms(exitResiduals) >= 3.5, `exit poll residual RMS ${rms(exitResiduals)} must be at least 3.5`);
ok(Math.abs(meanPollResidual) < 2, `poll residual mean ${meanPollResidual} must be under 2 points`);
ok(competitiveMismatch >= .1 && competitiveMismatch <= .45, `competitive poll leader mismatch ${competitiveMismatch} must be 10%-45%`);
equal(statewidePollCoverage,1,'every statewide presidential race has multiple polls');
console.log(`200-seed stats: statewide poll error RMS ${rms(pollResiduals).toFixed(2)}; exit error RMS ${rms(exitResiduals).toFixed(2)}; poll mean ${meanPollResidual.toFixed(2)}; competitive mismatch ${(competitiveMismatch * 100).toFixed(1)}%; poll coverage ${(statewidePollCoverage * 100).toFixed(1)}%`);

const deterministicOptions = baseOptions('v4-determinism-a', 4, { pres: true, sen: true, hou: true, gov: true });
const deterministicA = generateScenario(deterministicOptions), deterministicB = generateScenario(deterministicOptions);
deepEqual(deterministicA, deterministicB, 'same seed and options must produce identical JSON');
ok(JSON.stringify(deterministicA) !== JSON.stringify(generateScenario({ ...deterministicOptions, seed: 'v4-determinism-b' })), 'different seeds must produce different JSON');
console.log('determinism: same seed matches; different seed differs');

const checkpoints=[.1,.25,.5,.75], checkpointStats={v3:checkpoints.map(()=>({n:0,high:0,disagreements:0})),v4:checkpoints.map(()=>({n:0,high:0,disagreements:0}))};
for(const version of [3,4] as const)for(let i=0;i<30;i++) {
  const scenario=generateScenario(baseOptions(`v4-checkpoint-${String(i).padStart(2,'0')}`,version,{pres:true,sen:false,hou:false,gov:false}));
  const game=new Game(scenario), races=scenario.contests.filter(contest=>contest.kind==='PRES');
  const seen=new Set<string>();
  while(!game.isFinished()) {
    game.stepNextBatch();
    for(const race of races)for(let k=0;k<checkpoints.length;k++) {
      const key=`${race.id}/${k}`;
      if(seen.has(key)||race.pctIn+1e-9<checkpoints[k]||!race.model)continue;
      seen.add(key);const stat=checkpointStats[`v${version}`][k];stat.n++;
      if((race.model.callConfidence??race.model.p)>=.9) {stat.high++;if(race.model.winner!==race.winner)stat.disagreements++;}
    }
  }
}
for(const version of [3,4] as const)console.log(`30-seed v${version} checkpoint scan (share races >=0.9 model confidence; disagreements among high-confidence readings): ${checkpoints.map((pct,k)=>`${Math.round(pct*100)}% ${checkpointStats[`v${version}`][k].high}/${checkpointStats[`v${version}`][k].n} (${(100*checkpointStats[`v${version}`][k].high/checkpointStats[`v${version}`][k].n).toFixed(1)}%), disagreements ${checkpointStats[`v${version}`][k].disagreements}`).join('; ')}`);

const storyCounts=[0,0,0,0], storyKinds:Record<string,number>={earlyVoteFlip:0,regionalSurge:0,pollingMiss:0,turnoutShock:0,photoFinish:0,lateBallotWindow:0};
let earlyFlipChecked=0,earlyFlipCorrect=0;
const tailResiduals:number[]=[];
const structureStrengths:number[]=[], countyRows:{margin:number;weight:number}[]=[];
const regimeGaps=new Map<string,number[]>(), regimeErrors=new Map<string,number[]>();
const surpriseErrors:number[]=[], gapErrors:number[]=[];
const similarStateShocks:{x:number;y:number}[]=[];
let spatialN=0,spatialW=0,spatialCross=0,spatialSquares=0;
const countRaces: {seed:string;state:string;last:number;cause:string[]}[]=[],countNightEnds:number[]=[];
const racesBySeed=new Map<string,number[]>();
function storyUnit(scenario:ReturnType<typeof generateScenario>,reference:string):{race:Contest|undefined;unit:Contest['units'][number]|undefined} {
  const prefixed=reference.match(/^((?:SEN|GOV|HOU)-[A-Z]{2}(?:-\d{2})?): (.+?)(?:, type 2.*)?$/);
  const legacy=reference.match(/^([A-Z]{2}): (.+?)(?:, type 2.*)?$/);
  const race=prefixed?scenario.contests.find(contest=>contest.id===prefixed[1]):legacy?scenario.contests.find(contest=>contest.kind==='PRES'&&contest.state===legacy[1]):undefined;
  const unitName=prefixed?.[2]??legacy?.[2];
  return {race,unit:race?.units.find(unit=>unit.name===unitName)};
}
for(let i=0;i<40;i++) {
  const scenario=generateScenario(baseOptions(`v4-story-${String(i).padStart(2,'0')}`,4,{pres:true,sen:true,hou:true,gov:true}));
  ok(!!scenario.lab!.priorModeRegime&&!!scenario.lab!.modeRegime,`night ${i} reveals both prior and truth mode regimes`);
  ok(!scenario.lab!.regimeSurprise||scenario.lab!.priorModeRegime!==scenario.lab!.modeRegime,`night ${i} surprise draws a different truth regime`);
  structureStrengths.push(scenario.lab!.structureStrength!);
  const details=scenario.lab!.storylineDetails??[];
  ok(details.length<=3,`night ${i} has at most three storylines`); storyCounts[details.length]++;
  for(const detail of details) {
    storyKinds[detail.kind]=(storyKinds[detail.kind]??0)+1;
    for(const state of detail.states)ok(scenario.contests.some(c=>c.kind==='PRES'&&c.state===state),`${detail.kind} reveal names an existing state ${state}`);
    if(detail.kind==='photoFinish')for(const state of detail.states) {
      const race=scenario.contests.find(c=>c.kind==='PRES'&&c.state===state)!;
      ok(Math.abs(finalMargin(race))>=.04&&Math.abs(finalMargin(race))<=.62,`${state} photo finish landed within 0.05-0.6 points`);
    }
    if(detail.kind==='earlyVoteFlip')for(const state of detail.states) {
      const race=scenario.contests.find(c=>c.kind==='PRES'&&c.state===state)!;
      const expectedEarlyTilt=race.shiftHat[0];
      if(Math.abs(expectedEarlyTilt)<.02)continue;
      let weightedEarlyResidual=0,earlyVotes=0;
      for(const unit of race.units){
        const early=unit.batches.filter(batch=>batch.type===0).reduce((total,batch)=>[total[0]+batch.votes[0],total[1]+batch.votes[1]],[0,0]);
        const all=unit.batches.reduce((total,batch)=>[total[0]+batch.votes[0],total[1]+batch.votes[1]],[0,0]),weight=early[0]+early[1];
        if(!weight)continue;
        weightedEarlyResidual+=weight*((early[0]-early[1])/weight-(all[0]-all[1])/Math.max(1,all[0]+all[1]));earlyVotes+=weight;
      }
      earlyFlipChecked++;
      if((weightedEarlyResidual/Math.max(1,earlyVotes))*Math.sign(expectedEarlyTilt)<0)earlyFlipCorrect++;
    }
    if(detail.kind==='turnoutShock'||detail.kind==='photoFinish'||detail.kind==='lateBallotWindow') {
      ok((detail.units?.length??0)>0,`${detail.kind} reveal lists affected units`);
      for(const target of detail.units??[]) {
        const {race,unit}=storyUnit(scenario,target);
        ok(!!race&&!!unit,`${detail.kind} unit reveal resolves to a generated unit: ${target}`);
        if(detail.kind==='photoFinish'||detail.kind==='lateBallotWindow') {
          if(detail.kind==='photoFinish') {
            const resultMargin=finalMargin(race!);
            ok(Math.abs(resultMargin)>=.04&&Math.abs(resultMargin)<=.62,`${race!.id} photo-finish result landed within .05-.6 points`);
          }
          const unitLate=unit.batches.filter(batch=>batch.type===2).sort((a,b)=>a.t-b.t).at(-1)!;
          const raceLast=Math.max(...race!.units.flatMap(candidate=>candidate.batches.map(batch=>batch.t)));
          ok(!!unitLate&&unitLate.t===raceLast,`${detail.kind} reveal block is the final reported contest block: ${target}`);
        }
      }
    }
    if(detail.kind==='turnoutShock')for(const target of detail.units??[]) {
      const {unit}=storyUnit(scenario,target);if(!unit)continue;
      const actual=unit.batches.reduce((total,batch)=>total+batch.votes.reduce((a,b)=>a+b,0),0), shift=(actual/unit.expected-1)*Math.sign(detail.magnitude);
      ok(shift>=-.05&&shift<=.45,`${scenario.seed} ${target} turnout delta ${(100*shift).toFixed(1)}% lies outside the revealed effect after county swing coupling`);
    }
    if(detail.kind==='lateBallotWindow')for(const target of detail.units??[]) {
      const {race,unit}=storyUnit(scenario,target);if(!race||!unit)continue;
      const block=unit.batches.filter(batch=>batch.type===2).sort((a,b)=>a.t-b.t).at(-1)!;
      const raceTotal=race.finalVotes.reduce((a,b)=>a+b,0),fraction=block.votes.reduce((a,b)=>a+b,0)/raceTotal;
      const isDownBallot=target.startsWith('SEN-')||target.startsWith('GOV-')||target.startsWith('HOU-');
      ok(fraction>=.025&&fraction<=(isDownBallot ? 0.5 : 0.085),`${target} late block includes a 3-8% window with its planned type-2 batch`);
    }
  }
  for(const c of scenario.contests.filter(r=>r.kind==='PRES'&&r.forecast))tailResiduals.push(Math.abs(finalMargin(c)-c.forecast!.margin)-1.6*c.forecast!.sd);
  ok(scenario.endT<=168*60,`${scenario.seed} scenario end ${scenario.endT} exceeds seven days`);
  for(const contest of scenario.contests)for(const unit of contest.units)for(const batch of unit.batches)ok(batch.t<=168*60,`${scenario.seed} ${contest.id} batch exceeds seven days`);
  countNightEnds.push(scenario.endT);
  for(const race of scenario.contests.filter(contest=>contest.kind==='PRES')) {
    const last=Math.max(...race.units.flatMap(unit=>unit.batches.map(batch=>batch.t)));
    const causes=(scenario.lab?.storylineDetails??[]).filter(detail=>(detail.kind==='photoFinish'||detail.kind==='lateBallotWindow')&&detail.states.includes(race.state)).map(detail=>detail.kind);
    if(scenario.lab?.slowCountStates?.includes(race.state))causes.push('slowCount');
    countRaces.push({seed:scenario.seed,state:race.state,last,cause:causes});
    racesBySeed.set(scenario.seed,[...(racesBySeed.get(scenario.seed)??[]),last]);
    const totals=(type:number)=>race.units.flatMap(unit=>unit.batches.filter(batch=>batch.type===type)).reduce((all,batch)=>[all[0]+batch.votes[0],all[1]+batch.votes[1]],[0,0]);
    const early=totals(0),eday=totals(1),earlyMargin=(early[0]-early[1])/Math.max(1,early[0]+early[1])*100,edayMargin=(eday[0]-eday[1])/Math.max(1,eday[0]+eday[1])*100;
    const truthGap=earlyMargin-edayMargin, deskGap=(race.shiftHat[0]-race.shiftHat[1])*100, absError=Math.abs(truthGap-deskGap);
    const regime=scenario.lab!.modeRegime!, gaps=regimeGaps.get(regime)??[];gaps.push(truthGap);regimeGaps.set(regime,gaps);
    const errors=regimeErrors.get(regime)??[];errors.push(absError);regimeErrors.set(regime,errors);gapErrors.push(absError);
    if(scenario.lab!.regimeSurprise)surpriseErrors.push(absError);
    const stateMargin=finalMargin(race), points:{x:number;y:number;value:number}[]=[];
    for(const unit of race.units) {
      const d=unit.batches.reduce((n,b)=>n+b.votes[0],0),r=unit.batches.reduce((n,b)=>n+b.votes[1],0),weight=d+r;
      if(weight<=0)continue;
      const countySwing=(d-r)/weight*100-(unit.prior[0]-unit.prior[1])*100;
      const margin=countySwing-(stateMargin-race.forecast!.margin);countyRows.push({margin,weight});
      if(unit.fips) {const xy=countyCoordinates(unit.fips);if(xy)points.push({x:xy[0],y:xy[1],value:margin});}
    }
    const mean=points.reduce((sum,point)=>sum+point.value,0)/Math.max(1,points.length);
    spatialN+=points.length;
    for(const point of points)spatialSquares+=(point.value-mean)**2;
    for(let pi=0;pi<points.length;pi++) {
      const point=points[pi];
      const nearest=points.map((other,index)=>({index,distance:index===pi?Infinity:Math.hypot(point.x-other.x,point.y-other.y)})).sort((a,b)=>a.distance-b.distance).slice(0,6);
      for(const neighbor of nearest){spatialCross+=(point.value-mean)*(points[neighbor.index].value-mean);spatialW++;}
    }
  }
  const stateRows=scenario.contests.filter(contest=>contest.kind==='PRES'&&contest.forecast).map(race=>{
    const basis=Array(6).fill(0),weight=race.units.reduce((total,unit)=>total+unit.expected,0);
    for(const unit of race.units)for(let k=0;k<6;k++)basis[k]+=(unit.basis?.[k]??0)*unit.expected/Math.max(1,weight);
    const region=STATES.find(state=>state.abbr===race.state)!.region;
    const shock=finalMargin(race)-race.forecast!.margin-scenario.lab!.natShock-scenario.lab!.regionalShocks[region];
    return {basis,shock};
  });
  for(let a=0;a<stateRows.length;a++)for(let b=a+1;b<stateRows.length;b++){
    const left=stateRows[a],right=stateRows[b],dot=left.basis.reduce((total,value,k)=>total+value*right.basis[k],0);
    const normA=Math.sqrt(left.basis.reduce((total,value)=>total+value*value,0)),normB=Math.sqrt(right.basis.reduce((total,value)=>total+value*value,0));
    if(dot/Math.max(1e-9,normA*normB)>=.65)similarStateShocks.push({x:left.shock,y:right.shock});
  }
}
for(const kind of Object.keys(storyKinds))ok(storyKinds[kind]>0,`storyline kind ${kind} fired in 40 seeds`);
ok(earlyFlipChecked>0&&earlyFlipCorrect/earlyFlipChecked>=.7,`early vote flips opposed the desk's expected sign in ${earlyFlipCorrect}/${earlyFlipChecked} affected state races`);
const tailRate=tailResiduals.filter(x=>x>0).length/tailResiduals.length;
ok(tailRate>0&&tailRate<=.02,`calibrated presidential truth tail beyond 1.6 forecast SD was ${(100*tailRate).toFixed(1)}%, expected to be rare but nonzero`);
console.log(`40-seed storyline distribution: nights with 0/1/2/3 = ${storyCounts.join('/')}; kind counts ${Object.entries(storyKinds).map(([k,v])=>`${k} ${v}`).join(', ')}; >1.6 forecast-SD misses ${Math.round(tailRate*1000)/10}% (${tailResiduals.filter(x=>x>0).length}/${tailResiduals.length})`);
const countyWeight=countyRows.reduce((total,row)=>total+row.weight,0),countyMean=countyRows.reduce((total,row)=>total+row.margin*row.weight,0)/countyWeight;
const countyVariance=countyRows.reduce((total,row)=>total+row.weight*(row.margin-countyMean)**2,0)/countyWeight;
const countySd=Math.sqrt(countyVariance),countyKurtosis=countyRows.reduce((total,row)=>total+row.weight*(row.margin-countyMean)**4,0)/countyWeight/(countyVariance**2)-3;
const moransI=spatialN/Math.max(1,spatialW)*spatialCross/Math.max(1e-9,spatialSquares);
const median=(values:number[])=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
console.log(`40-seed structure report: county within-state swing SD ${countySd.toFixed(2)} pts (reference 3.13-4.75); excess kurtosis ${countyKurtosis.toFixed(2)} (reference 2.5-12.6); county-neighbor Moran's I ${moransI.toFixed(2)} (reference 0.42-0.47)`);
console.log(`40-seed early-minus-election-day margin gap by regime: ${[...regimeGaps].map(([regime,gaps])=>`${regime} ${median(gaps).toFixed(1)} pts (n=${gaps.length})`).join('; ')}`);
const percentile=(values:number[],q:number)=>values.slice().sort((a,b)=>a-b)[Math.ceil(q*values.length)-1];
console.log(`40-seed desk-gap absolute error: median ${median(gapErrors).toFixed(1)} pts; p90 ${percentile(gapErrors,.9).toFixed(1)}; max ${Math.max(...gapErrors).toFixed(1)}; surprise-night median ${median(surpriseErrors).toFixed(1)} (n=${surpriseErrors.length}); by truth regime ${[...regimeErrors].map(([regime,errors])=>`${regime} med ${median(errors).toFixed(1)}/p90 ${percentile(errors,.9).toFixed(1)} (n=${errors.length})`).join('; ')}`);
console.log(`40-seed structureStrength min/median/max: ${Math.min(...structureStrengths).toFixed(2)}/${median(structureStrengths).toFixed(2)}/${Math.max(...structureStrengths).toFixed(2)}`);
const sx=similarStateShocks.reduce((sum,pair)=>sum+pair.x,0)/similarStateShocks.length,sy=similarStateShocks.reduce((sum,pair)=>sum+pair.y,0)/similarStateShocks.length;
const stateCorrelation=similarStateShocks.reduce((sum,pair)=>sum+(pair.x-sx)*(pair.y-sy),0)/Math.sqrt(similarStateShocks.reduce((sum,pair)=>sum+(pair.x-sx)**2,0)*similarStateShocks.reduce((sum,pair)=>sum+(pair.y-sy)**2,0));
console.log(`40-seed state shock correlation for state covariate cosine >=0.65: r=${stateCorrelation.toFixed(2)} across ${similarStateShocks.length} state-pair observations`);

const quantile=(values:number[],q:number)=>values.slice().sort((a,b)=>a-b)[Math.ceil(q*values.length)-1]/60;
const lastTimes=countRaces.map(race=>race.last),over20=countRaces.filter(race=>race.last>20*60),over30=countRaces.filter(race=>race.last>30*60),over48=countRaces.filter(race=>race.last>48*60),over72=countRaces.filter(race=>race.last>72*60),over96=countRaces.filter(race=>race.last>96*60);
const bin20to30=countRaces.filter(race=>race.last>20*60&&race.last<=30*60),bin30to48=countRaces.filter(race=>race.last>30*60&&race.last<=48*60),bin48to72=countRaces.filter(race=>race.last>48*60&&race.last<=72*60),bin72to96=countRaces.filter(race=>race.last>72*60&&race.last<=96*60);
console.log(`40-seed races (N=${countRaces.length}): median/p75/p90/p95/p99/max ${[.5,.75,.9,.95,.99,1].map(q=>quantile(lastTimes,q).toFixed(1)).join('/')}h; >20/>30/>48/>72/>96h ${[over20,over30,over48,over72,over96].map(races=>`${races.length} (${(100*races.length/countRaces.length).toFixed(2)}%)`).join(' / ')}`);
console.log(`40-seed race bins (20,30]/(30,48]/(48,72]/(72,96]h: ${[bin20to30,bin30to48,bin48to72,bin72to96].map(races=>`${races.length} (${(100*races.length/countRaces.length).toFixed(2)}%)`).join(' / ')}`);
console.log(`40-seed night end (N=${countNightEnds.length}): median/p90/max ${[.5,.9,1].map(q=>quantile(countNightEnds,q).toFixed(1)).join('/')}h; <=96h ${countNightEnds.filter(end=>end<=96*60).length}; >120h ${countNightEnds.filter(end=>end>120*60).length}; nights with nothing >24h ${[...racesBySeed.values()].filter(races=>races.every(last=>last<=24*60)).length}; max races >72h/night ${Math.max(...[...racesBySeed.values()].map(races=>races.filter(last=>last>72*60).length))}`);
const nightEndBins=[['<=24h',(end:number)=>end<=24*60],['(24,36]h',(end:number)=>end>24*60&&end<=36*60],['(36,48]h',(end:number)=>end>36*60&&end<=48*60],['(48,60]h',(end:number)=>end>48*60&&end<=60*60],['(60,72]h',(end:number)=>end>60*60&&end<=72*60],['(72,96]h',(end:number)=>end>72*60&&end<=96*60],['(96,120]h',(end:number)=>end>96*60&&end<=120*60],['>120h',(end:number)=>end>120*60]] as const;
console.log(`40-seed night-end bins: ${nightEndBins.map(([label,inside])=>`${label} ${countNightEnds.filter(inside).length}`).join(' / ')}`);
ok(quantile(lastTimes,.5)>=14&&quantile(lastTimes,.5)<=18,`median last batch ${quantile(lastTimes,.5).toFixed(1)}h is outside 14-18h`);
for(const [label,races,min,max] of [['>20h',over20,.12,.20],['>30h',over30,.06,.10],['>48h',over48,.03,.06],['>72h',over72,.004,.01]] as const)ok(races.length/countRaces.length>=min&&races.length/countRaces.length<=max,`${label} rate ${(100*races.length/countRaces.length).toFixed(2)}% is outside ${(min*100).toFixed(1)}-${(max*100).toFixed(1)}%`);
for(const [label,races,min] of [['20-30h',bin20to30,.007],['30-48h',bin30to48,.007],['48-72h',bin48to72,.007],['72-96h',bin72to96,.003]] as const)ok(races.length/countRaces.length>=min,`${label} bin ${(100*races.length/countRaces.length).toFixed(2)}% is below ${(min*100).toFixed(1)}%`);
ok(over96.length/countRaces.length<=.004,`${over96.length}/${countRaces.length} races exceed 96h`);
for(const race of over48)ok(race.cause.length>0,`${race.seed} ${race.state} exceeds 48h without photoFinish, lateBallotWindow, or slow-count`);
for(const [seed,races] of racesBySeed)ok(races.filter(last=>last>72*60).length<=1,`${seed} has more than one race beyond 72h`);
ok(quantile(countNightEnds,.5)>=36&&quantile(countNightEnds,.5)<=60,`median night end ${quantile(countNightEnds,.5).toFixed(1)}h is outside 36-60h`);
ok(countNightEnds.filter(end=>end<=96*60).length/countNightEnds.length>=.85,'fewer than 85% of nights end by 96h');
ok(countNightEnds.filter(end=>end>120*60).length/countNightEnds.length<=.10,'more than 10% of nights end after 120h');
ok(countNightEnds.filter(end=>end>168*60).length===0,'a night ends after 168h');
ok(racesBySeed.size===40&&[...racesBySeed.values()].filter(races=>races.every(last=>last<=24*60)).length/racesBySeed.size<=.25,'more than 25% of nights have no presidential race beyond 24h');
const variability=Array.from({length:10},(_,i)=>{
  const scenario=generateScenario(baseOptions(`v4-variability-${String(i).padStart(2,'0')}`,4,{pres:true,sen:false,hou:false}));
  const races=scenario.contests.filter(c=>c.kind==='PRES');
  const firstByState=Object.fromEntries(races.map(c=>[c.state,Math.min(...c.units.flatMap(u=>u.batches.map(b=>b.t)))]));
  const closest=races.slice().sort((a,b)=>Math.abs(a.forecast!.margin)-Math.abs(b.forecast!.margin)).slice(0,10);
  const closestOrder=closest.slice().sort((a,b)=>firstByState[a.state]-firstByState[b.state]||a.state.localeCompare(b.state)).map(c=>c.state);
  return {seed:scenario.seed,firstByState,closestOrder};
});
const compareVariability=(a:typeof variability[number],b:typeof variability[number])=>{
  const common=Object.keys(a.firstByState).filter(state=>state in b.firstByState);
  const firstDelta=common.reduce((total,state)=>total+Math.abs(a.firstByState[state]-b.firstByState[state]),0)/common.length;
  const orderChanges=a.closestOrder.reduce((n,state,i)=>n+(b.closestOrder[i]!==state?1:0),0);
  return {firstDelta,orderChanges};
};
for(const nights of [2,5,10]) {
  const sample=variability.slice(0,nights),differences=sample.slice(1).map(item=>compareVariability(sample[0],item));
  const meanFirst=differences.length?differences.reduce((n,x)=>n+x.firstDelta,0)/differences.length:0;
  const meanOrder=differences.length?differences.reduce((n,x)=>n+x.orderChanges,0)/differences.length:0;
  console.log(`${nights}-night variability: ${sample.length} seeds; unique first-report profiles ${new Set(sample.map(x=>JSON.stringify(x.firstByState))).size}; unique closest-10 reporting orders ${new Set(sample.map(x=>x.closestOrder.join(','))).size}; mean first-time delta vs seed 0 ${meanFirst.toFixed(1)} min; mean closest-10 order changes ${meanOrder.toFixed(1)}/10`);
}
for(const item of variability.slice(1)) {
  const delta=compareVariability(variability[0],item);
  console.log(`  ${item.seed}: first-report mean abs delta ${delta.firstDelta.toFixed(1)} min; closest-10 order changes ${delta.orderChanges}/10; order ${item.closestOrder.join(' ')}`);
}

const compatOptions = { ...baseOptions('v4-nonpres-compat', 3, { pres: true, sen: true, hou: true, gov: true }), modes: { pres: true, sen: true, hou: true, gov: true } };
const compatV3 = generateScenario(compatOptions), compatV4 = generateScenario({ ...compatOptions, generationVersion: 4 });
const compatSen=compatV4.contests.filter(contest=>contest.kind==='SEN'),compatGov=compatV4.contests.filter(contest=>contest.kind==='GOV'),compatHouse=compatV4.contests.filter(contest=>contest.kind==='HOU');
ok(compatSen.length>=32&&compatSen.length<=36,`v4 Senate has ${compatSen.length} regularly scheduled seats`);
equal(compatGov.length,GOVERNOR_STATES_2028.length,'v4 Governor contests follow the 2028 state schedule');
equal(compatHouse.length,435,'v4 House has 435 districts');
equal(compatV4.senBase.up,compatSen.length,'Senate balance uses generated v4 seats');
equal(compatV4.senBase.dHold+compatV4.senBase.rHold+compatV4.senBase.iHoldD+compatV4.senBase.iHoldR+compatV4.senBase.up,100,'Senate holdovers plus up seats total 100');
ok(JSON.stringify(compatV4.contests.filter(contest=>contest.kind==='SEN'||contest.kind==='GOV'||contest.kind==='HOU'))!==JSON.stringify(compatV3.contests.filter(contest=>contest.kind==='SEN'||contest.kind==='GOV'||contest.kind==='HOU')),'v4 down-ballot contests must use the v4 generator');
for(const contest of [...compatSen,...compatGov,...compatHouse]) {
  ok(!!contest.forecast&&Number.isFinite(contest.forecast.margin)&&contest.forecast.sd>0&&contest.forecast.volatility>0,`${contest.id} has a finite v4 forecast`);
  ok(contest.units.every(unit=>unit.basis?.length===6&&unit.basis.every(Number.isFinite)),`${contest.id} exposes county-basis covariates`);
  ok(contest.units.every(unit=>unit.expShare.every(Number.isFinite)&&Math.abs(unit.expShare.reduce((total,value)=>total+value,0)-1)<1e-9),`${contest.id} has valid prior expected reporting shares`);
  ok(contest.units.every(unit=>unit.plannedBatchCount===unit.batches.length),`${contest.id} exposes only the prior-known planned report count`);
}
console.log(`v4 down-ballot layout: SEN=${compatSen.length}, GOV=${compatGov.length}, HOU=${compatHouse.length}; Senate balance ${compatV4.senBase.dHold+compatV4.senBase.rHold+compatV4.senBase.iHoldD+compatV4.senBase.iHoldR}+${compatV4.senBase.up}=100`);

const downBallotKinds=['SEN','GOV','HOU'] as const;
const incumbentStats=Object.fromEntries(downBallotKinds.map(kind=>[kind,{contests:0,open:0,violations:0}])) as Record<typeof downBallotKinds[number],{contests:number;open:number;violations:number}>;
for(let seedIndex=0;seedIndex<30;seedIndex++) {
  const seed=`v4-incumbent-prior-${String(seedIndex).padStart(2,'0')}`;
  const scenario=generateScenario(baseOptions(seed,4,{pres:true,sen:true,hou:true,gov:true}));
  for(const contest of scenario.contests.filter(item=>downBallotKinds.includes(item.kind as typeof downBallotKinds[number]))) {
    const kind=contest.kind as typeof downBallotKinds[number],stats=incumbentStats[kind];
    let winnerIndex=0;
    contest.priorState.forEach((share,index)=>{if(share>contest.priorState[winnerIndex])winnerIndex=index;});
    const priorWinner=contest.priorState[winnerIndex]>0?contest.cands[winnerIndex]?.party:null;
    const flagged=contest.cands.filter(candidate=>candidate.incumbent);
    stats.contests++;
    if(contest.incumbentParty===null)stats.open++;
    if(contest.incumbentParty===null) {
      if(flagged.length!==0||!contest.open)stats.violations++;
    } else if(contest.incumbentParty!==priorWinner||flagged.length!==1||flagged[0].party!==contest.incumbentParty||contest.open)stats.violations++;
  }
}
for(const [kind,stats] of Object.entries(incumbentStats) as [typeof downBallotKinds[number],typeof incumbentStats[keyof typeof incumbentStats]][]) {
  const openRate=stats.open/stats.contests;
  const [minOpen,maxOpen]=kind==='HOU'?[.08,.16]:kind==='GOV'?[.25,.45]:[.30,.50];
  equal(stats.violations,0,`${kind} v4 incumbent/prior-winner violations across 30 all-mode seeds`);
  ok(openRate>=minOpen&&openRate<=maxOpen,`${kind} open-seat rate ${(openRate*100).toFixed(1)}% is outside ${(minOpen*100).toFixed(0)}-${(maxOpen*100).toFixed(0)}%`);
  console.log(`${kind} incumbent invariant: ${stats.violations} violations in ${stats.contests} contests; ${stats.open}/${stats.contests} open (${(openRate*100).toFixed(1)}%)`);
}

const firewallTotals=Object.fromEntries(downBallotKinds.map(kind=>[kind,{contests:0,changed:0,scheduleChanged:0}])) as Record<typeof downBallotKinds[number],{contests:number;changed:number;scheduleChanged:number}>;
for(let seedIndex=0;seedIndex<12;seedIndex++) {
  const seed=`v4-downballot-firewall-${String(seedIndex).padStart(2,'0')}`,modes={pres:true,sen:true,hou:true,gov:true};
  const first=generateScenario({...baseOptions(seed,4,modes),labTruthSalt:'prior-firewall-a'});
  const second=generateScenario({...baseOptions(seed,4,modes),labTruthSalt:'prior-firewall-b'});
  for(const kind of downBallotKinds) {
    const a=first.contests.filter(contest=>contest.kind===kind),b=second.contests.filter(contest=>contest.kind===kind);
    equal(a.length,b.length,`${seed} ${kind} count is fixed by the prior stream`);
    for(let index=0;index<a.length;index++) {
      deepEqual(deskProjection(a[index]),deskProjection(b[index]),`${seed}:${a[index].id} desk fields are independent of labTruthSalt`);
      equal(a[index].incumbentParty,b[index].incumbentParty,`${seed}:${a[index].id} incumbent party is independent of labTruthSalt`);
      deepEqual(a[index].cands.map(candidate=>candidate.incumbent),b[index].cands.map(candidate=>candidate.incumbent),`${seed}:${a[index].id} incumbent flags are independent of labTruthSalt`);
      firewallTotals[kind].contests++;
      if(JSON.stringify(a[index].finalVotes)!==JSON.stringify(b[index].finalVotes))firewallTotals[kind].changed++;
      if(JSON.stringify(a[index].units.map(unit=>unit.batches.map(batch=>[batch.t,batch.type])))!==JSON.stringify(b[index].units.map(unit=>unit.batches.map(batch=>[batch.t,batch.type]))))firewallTotals[kind].scheduleChanged++;
      deepEqual(a[index].units.map(unit=>unit.plannedBatchCount),b[index].units.map(unit=>unit.plannedBatchCount),`${seed}:${a[index].id} planned batch counts are prior-stream only`);
    }
  }
}
for(const kind of downBallotKinds) {
  ok(firewallTotals[kind].changed>0,`${kind} truth stream never changed a result across labTruthSalt values`);
  ok(firewallTotals[kind].scheduleChanged>0,`${kind} truth stream never changed a reporting schedule across labTruthSalt values`);
  console.log(`${kind} firewall: ${firewallTotals[kind].contests} contests had identical desk fields; results changed ${firewallTotals[kind].changed} times; schedules changed ${firewallTotals[kind].scheduleChanged} times`);
}

const modeSeed='v4-downballot-mode-independence',presOnly=generateScenario(baseOptions(modeSeed,4,{pres:true,sen:false,hou:false,gov:false}));
const presidentialProjection=(scenario:ReturnType<typeof generateScenario>)=>scenario.contests.filter(contest=>contest.kind==='PRES'||contest.kind==='PRES_CD');
for(const addedMode of ['sen','hou','gov'] as const) {
  const modes={pres:true,sen:false,hou:false,gov:false};modes[addedMode]=true;
  deepEqual(presidentialProjection(generateScenario(baseOptions(modeSeed,4,modes))),presidentialProjection(presOnly),`adding ${addedMode} changes v4 presidential contests`);
}
console.log('mode independence: PRES and PRES_CD output is unchanged when SEN, HOU, or GOV is enabled');

const noPresidentTruthChanges:Record<typeof downBallotKinds[number],number>={SEN:0,GOV:0,HOU:0};
for(let seedIndex=0;seedIndex<2;seedIndex++) {
  const seed=`v4-downballot-only-${seedIndex}`,modes={pres:false,sen:true,hou:true,gov:true};
  const first=generateScenario({...baseOptions(seed,4,modes),labTruthSalt:'truth-a'});
  const repeat=generateScenario({...baseOptions(seed,4,modes),labTruthSalt:'truth-a'});
  const salted=generateScenario({...baseOptions(seed,4,modes),labTruthSalt:'truth-b'});
  deepEqual(first.contests,repeat.contests,`${seed} down-ballot-only generation is deterministic`);
  ok(!first.contests.some(contest=>contest.kind==='PRES'||contest.kind==='PRES_CD'),`${seed} down-ballot-only mode emitted presidential races`);
  for(const kind of downBallotKinds) {
    const a=first.contests.filter(contest=>contest.kind===kind),b=salted.contests.filter(contest=>contest.kind===kind);
    equal(a.length,b.length,`${seed} ${kind} count stays fixed without presidential mode`);
    for(let index=0;index<a.length;index++)deepEqual(deskProjection(a[index]),deskProjection(b[index]),`${seed}:${a[index].id} no-president desk fields remain salt-independent`);
    if(a.some((contest,index)=>JSON.stringify(contest.finalVotes)!==JSON.stringify(b[index].finalVotes)))noPresidentTruthChanges[kind]++;
  }
}
for(const kind of downBallotKinds)ok(noPresidentTruthChanges[kind]>0,`${kind} truth does not respond to labTruthSalt when presidential mode is disabled`);
console.log(`down-ballot-only mode: deterministic; salt changed results for ${downBallotKinds.map(kind=>`${kind} ${noPresidentTruthChanges[kind]}/2`).join(', ')}`);

const allModeTimes:number[]=[];
for(let sample=0;sample<3;sample++) {
  const start=performance.now();generateScenario(baseOptions(`v4-all-modes-speed-${sample}`,4,{pres:true,sen:true,hou:true,gov:true}));allModeTimes.push(performance.now()-start);
}
allModeTimes.sort((a,b)=>a-b);
console.log(`all-mode generation median: ${allModeTimes[1].toFixed(1)}ms`);
ok(allModeTimes[1]<500,`all-mode generation median ${allModeTimes[1].toFixed(1)}ms exceeds 500ms`);

const reportContests: Contest[] = [];
for (let i = 0; i < 150; i++) reportContests.push(...generateScenario(baseOptions(`v4-report-${String(i).padStart(3, '0')}`, 4, { pres: true, sen: false, hou: false })).contests.filter(c => c.kind === 'PRES'));
const reportPolled = reportContests.filter(c => c.pollAvg);
const reportMismatch = reportPolled.filter(pollLeaderDiffers).length;
const meanAbsPollError = reportPolled.reduce((a, c) => a + Math.abs(finalMargin(c) - shareMargin(c.pollAvg!)), 0) / reportPolled.length;
const withinOne = reportContests.filter(c => Math.abs(finalMargin(c)) <= 1).length;
console.log(`150-seed report: poll leader differed from winner ${reportMismatch}/${reportPolled.length} polled PRES contests; mean absolute poll error ${meanAbsPollError.toFixed(2)} points; races ending within 1 point ${withinOne}/${reportContests.length}`);

console.log('generator v4 checks passed');
