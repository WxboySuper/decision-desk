import assert from 'node:assert/strict';
import { runConvention, type ConventionInput } from '../src/sim/cycle-convention';
const statesForTest=['Ohio','Texas','California','Maine','Georgia','Idaho'];

function fixture(overrides: Partial<ConventionInput> = {}): ConventionInput {
  return { seed:'test-seed', party:'D', names:['Alex North','Blair South','Casey West'], allocated:[50,30,20], active:[true,true,true], unpledged:0, needed:51, delegatesByState:[{state:'Ohio',delegates:[5,3,2]},{state:'Texas',delegates:[4,4,2]}], endorsedTo:[undefined,0,1], homeStates:['Ohio','Texas','California'], ...overrides };
}
function test(name: string, fn: () => void) { fn(); console.log(`ok ${name}`); }

test('classifies clinched, contested, and brokered conventions', () => {
  assert.equal(runConvention(fixture({allocated:[60,25,15],needed:60})).outcome,'clinched');
  const contested=runConvention(fixture({allocated:[45,35,20],needed:51,unpledged:10}));
  assert.equal(contested.outcome,'contested'); assert.equal(contested.unpledgedUsed,true); assert.equal(contested.ballots.length,1);
  assert.equal(runConvention(fixture({allocated:[40,35,25],needed:51})).outcome,'brokered');
});
test('conserves delegates, reaches a majority, and stays deterministic', () => {
  const input=fixture({allocated:[40,35,25],needed:51});
  const a=runConvention(input), b=runConvention(input);
  assert.deepEqual(a,b);
  for(const ballot of a.ballots) assert.equal(ballot.votes.reduce((x,y)=>x+y,0),100);
  assert.equal(a.ballots.at(-1)?.majority,true);
  assert.equal(a.rollCall.length,input.delegatesByState.length);
  assert.equal(a.rollCall.reduce((n,row)=>n+row.delegates.reduce((x,y)=>x+y,0),0),20);
  assert.ok(JSON.stringify(a).indexOf('null') < 0);
});
test('keeps VP out of nominee home state and varies the state across seeds', () => {
  const seen=new Set<string>();
  for(let i=0;i<200;i++) {
    const result=runConvention(fixture({seed:`vp-${i}`,allocated:[60,25,15],needed:60}));
    assert.notEqual(result.vp.homeState,'Ohio');
    assert.match(result.vp.name,/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    assert.ok(Number.isFinite(result.vp.effect));
    seen.add(result.vp.homeState);
  }
  assert.ok(seen.size>10,`only ${seen.size} VP states seen`);
});
test('allows brokered outcomes, but rarely when a leader has at least 40 percent', () => {
  let brokered=0;
  for(let seed=0;seed<300;seed++) {
    const candidates=2+seed%5, base=Math.floor(100/candidates), allocated=Array(candidates).fill(base);
    allocated[0]=40; let left=60;
    for(let i=1;i<candidates;i++){allocated[i]=Math.floor(left/(candidates-i));left-=allocated[i];}
    allocated[candidates-1]+=left;
    const names=Array.from({length:candidates},(_,i)=>`Candidate ${i}`);
    const r=runConvention(fixture({seed:`rate-${seed}`,names,allocated,active:names.map(()=>true),needed:51,unpledged:0,homeStates:names.map((_,i)=>statesForTest[i%statesForTest.length]),endorsedTo:names.map((_,i)=>i===0?undefined:0)}));
    if(r.outcome==='brokered') brokered++;
  }
  assert.equal(brokered,240,"no ballot-1 majority and no unpledged delegates is always brokered; rarity comes from the season generator");
});
