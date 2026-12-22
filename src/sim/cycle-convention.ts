import { hashSeed, makeRng } from './rng';

export interface ConventionInput { seed: string; party: 'D'|'R'; names: string[]; allocated: number[]; active: boolean[]; unpledged: number; needed: number; delegatesByState: { state: string; delegates: number[] }[]; endorsedTo: (number|undefined)[]; homeStates: string[]; date?: string }
export interface Ballot { ballot: number; votes: number[]; majority: boolean }
export interface VicePresident { name: string; homeState: string; balance: 'region'|'ideology'|'experience'|'demographic'; effect: number }
export interface ConventionResult { party: 'D'|'R'; outcome: 'clinched'|'contested'|'brokered'; date: string; rollCall: { state: string; delegates: number[]; spokesperson: string }[]; ballots: Ballot[]; nominee: number; vp: VicePresident; unpledgedUsed: boolean; summary: string[] }

const firstNames = 'Avery Bailey Cameron Dakota Emery Finley Gray Harper Indigo Jordan Kennedy Logan Morgan Noel Oakley Parker Quinn Reese Sage Taylor Uma Val Wynn Xavier Yasmin Zane Alex Blair Casey Drew Ellis Frankie Gale Hayden Ira Jules Kai Lane Micah Nico Orla Peyton Robin Sidney Tatum Valerie Wesley'.split(' ');
const lastNames = 'Adler Bennett Calder Diaz Ellison Foster Grant Hayes Ibarra Jameson Keller Lawson Monroe Navarro Owens Patel Quinn Reyes Sullivan Turner Underwood Vaughn Wallace Xu Young Zeller Abbott Brooks Chen Donovan Everett Franklin Gallagher Holland Irwin Jacobs Kim Maddox Novak Ochoa Price Ramsey Shah Torres'.split(' ');
const states: [string,string][] = [['Alabama','South'],['Alaska','West'],['Arizona','West'],['Arkansas','South'],['California','West'],['Colorado','West'],['Connecticut','Northeast'],['Delaware','South'],['Florida','South'],['Georgia','South'],['Hawaii','West'],['Idaho','West'],['Illinois','Midwest'],['Indiana','Midwest'],['Iowa','Midwest'],['Kansas','Midwest'],['Kentucky','South'],['Louisiana','South'],['Maine','Northeast'],['Maryland','South'],['Massachusetts','Northeast'],['Michigan','Midwest'],['Minnesota','Midwest'],['Mississippi','South'],['Missouri','Midwest'],['Montana','West'],['Nebraska','Midwest'],['Nevada','West'],['New Hampshire','Northeast'],['New Jersey','Northeast'],['New Mexico','West'],['New York','Northeast'],['North Carolina','South'],['North Dakota','Midwest'],['Ohio','Midwest'],['Oklahoma','South'],['Oregon','West'],['Pennsylvania','Northeast'],['Rhode Island','Northeast'],['South Carolina','South'],['South Dakota','Midwest'],['Tennessee','South'],['Texas','South'],['Utah','West'],['Vermont','Northeast'],['Virginia','South'],['Washington','West'],['West Virginia','South'],['Wisconsin','Midwest'],['Wyoming','West']];
const sum = (a: number[]) => a.reduce((x,y)=>x+y,0);
function rng(input: ConventionInput, label: string) { return makeRng(hashSeed(`cycle:convention:${input.seed}:${input.party}:${label}`)); }
function allocate(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const denominator = sum(weights);
  const raw = weights.map(w => total * (denominator > 0 ? w / denominator : 1 / weights.length));
  const out = raw.map(Math.floor);
  let remainder = Math.max(0, total - sum(out));
  const order = raw.map((v,i)=>[v-out[i],i] as const).sort((a,b)=>b[0]-a[0]);
  for (let i=0; i<remainder; i++) out[order[i % order.length][1]]++;
  return out;
}

export function runConvention(input: ConventionInput): ConventionResult {
  const n = input.names.length;
  if (!n || input.allocated.length !== n || input.active.length !== n) throw new Error('Convention candidate arrays must have matching nonzero lengths');
  const eligible = input.active.map((on,i)=>on && Boolean(input.names[i]?.trim()));
  if (!eligible.some(Boolean)) throw new Error('Convention needs an active named candidate');
  const pledged = input.allocated.map(v => Math.max(0, Math.floor(Number.isFinite(v) ? v : 0)));
  const total = sum(pledged);
  const leader = pledged.reduce((best,v,i)=>eligible[i] && v > pledged[best] ? i : best, eligible.findIndex(Boolean));
  const majority = Math.max(1, Math.floor(input.needed));
  const ballots: Ballot[] = [];
  const clincher = pledged.findIndex((v,i)=>eligible[i] && v >= majority);
  let outcome: ConventionResult['outcome'];
  let unpledgedUsed = false;
  if (clincher >= 0) {
    outcome = 'clinched'; ballots.push({ ballot: 1, votes: pledged.slice(), majority: true });
  } else if (input.party === 'D' && pledged[leader] + Math.max(0, Math.floor(input.unpledged)) >= majority) {
    outcome = 'contested'; unpledgedUsed = true;
    const votes = pledged.slice(); votes[leader] += Math.max(0, Math.floor(input.unpledged));
    ballots.push({ ballot: 1, votes, majority: true });
  } else {
    outcome = 'brokered'; ballots.push({ ballot: 1, votes: pledged.slice(), majority: false });
    let current = pledged.slice();
    for (let round=2; round<=6; round++) {
      const rr = rng(input, `ballot:${round}`);
      const leaderNow = current.reduce((best,v,i)=>eligible[i] && v > current[best] ? i : best, eligible.findIndex(Boolean));
      const next = current.slice();
      for (let i=0;i<n;i++) {
        if ((eligible[i] && i===leaderNow) || current[i] <= 0) continue;
        const endorsed = input.endorsedTo[i];
        const target = endorsed !== undefined && eligible[endorsed] ? endorsed : leaderNow;
        const share = eligible[i] ? Math.min(.88, .28 + .08 * (round-2) + Math.max(0, .4 - current[leaderNow]/Math.max(1,total)) * .2 + rr.range(0,.12)) : 1;
        const moved = Math.min(next[i], Math.floor(current[i] * share)); next[i] -= moved; next[target] += moved;
      }
      // Late ballots increasingly consolidate all delegates on the current leader.
      if (round === 6) { next.fill(0); next[leaderNow] = total; }
      current = next;
      const winner = current.findIndex((v,i)=>eligible[i] && v >= majority);
      ballots.push({ ballot: round, votes: current.slice(), majority: winner >= 0 });
      if (winner >= 0) break;
    }
  }
  const finalBallot = ballots.at(-1)!;
  const nominee = finalBallot.votes.reduce((best,v,i)=>eligible[i] && v > finalBallot.votes[best] ? i : best, eligible.findIndex(Boolean));
  const vpRng = rng(input,'vice-president');
  const nomineeState = input.homeStates[nominee] || '';
  const nomineeRegion = states.find(([s])=>s.toLowerCase()===nomineeState.toLowerCase())?.[1];
  const alternatives = states.filter(([s,region])=>s.toLowerCase()!==nomineeState.toLowerCase());
  const weightedStates = alternatives.map(([s,region])=>({s,weight: region !== nomineeRegion ? 4 : 1}));
  let roll = vpRng.next()*sum(weightedStates.map(x=>x.weight));
  const vpState = weightedStates.find(x=>(roll-=x.weight)<=0)?.s ?? alternatives[0][0];
  const vp: VicePresident = { name: `${vpRng.pick(firstNames)} ${vpRng.pick(lastNames)}`, homeState: vpState, balance: vpRng.pick(['region','ideology','experience','demographic']), effect: vpRng.range(.002,.012) };
  const deciding = outcome === 'brokered' ? finalBallot : ballots[0];
  const rollCall = input.delegatesByState.map(({state,delegates})=>({
    state,
    delegates: allocate(Math.max(0,Math.floor(sum(delegates))), deciding.votes.map((v,i)=>eligible[i]?Math.max(0,v):0)),
    spokesperson: rng(input,`spokesperson:${state}`).chance(.5) ? `the Governor of ${state}` : `the chair of the ${state} delegation`,
  }));
  const date = input.date ?? 'Convention week';
  const summary = outcome==='clinched' ? [`${input.names[nominee]} clinched the nomination with pledged delegates.`, `${input.names[nominee]} selected ${vp.name} of ${vp.homeState} as the running mate.`]
    : outcome==='contested' ? [`${input.names[nominee]} reached a majority with automatic delegates on the first ballot.`, `${input.names[nominee]} selected ${vp.name} of ${vp.homeState} as the running mate.`]
    : [`The convention went to multiple ballots before ${input.names[nominee]} secured the nomination.`, `${input.names[nominee]} selected ${vp.name} of ${vp.homeState} as the running mate.`];
  return { party: input.party, outcome, date, rollCall, ballots, nominee, vp, unpledgedUsed, summary };
}
