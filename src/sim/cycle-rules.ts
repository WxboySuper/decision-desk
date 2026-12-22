import counties from './counties.json';
import houseMembership from './house-counties-119.json';
import { STATES } from './data';
import type { CycleCalendar } from './cycle-calendar';
import { hashSeed, makeRng } from './rng';

export type DelegateAllocation = 'proportional' | 'winner-take-all' | 'winner-take-all-if-majority' | 'hybrid';
export interface DelegateRule {
  state: string; party: 'D' | 'R'; date: string; format: 'primary' | 'caucus'; statewide: number;
  districts: { district: string; delegates: number }[]; unpledged: number; allocation: DelegateAllocation;
  threshold: number; districtAllocation: 'proportional' | 'winner-take-all'; bonus: number;
}
export interface PartyPools { party: 'D' | 'R'; pledged: number; unpledged: number; total: number; needed: number }
export interface DistrictWeights { district: string; weights: number[] }
type CountyRow = [string, string, number, number, number, string?];
type HousePiece = [string, string, boolean];
const countyData = counties as unknown as Record<string, CountyRow[]>;
const houseData = houseMembership as unknown as Record<string, HousePiece[]>;
const statesByAbbr = new Map(STATES.map(state => [state.abbr, state]));
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const rngFor = (seed: string, label: string) => makeRng(hashSeed(`cycle:rules:${seed}:${label}`));

/** Map county row positions to House districts. Split counties divide evenly. */
export function districtWeights(state: string): DistrictWeights[] {
  const rows = countyData[state] ?? [];
  const districts = Object.keys(houseData).filter(id => id.startsWith(`${state}-`)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!districts.length) return [{ district: `${state}-AL`, weights: rows.map(() => 1) }];
  const fipsToIndex = new Map(rows.map((row, index) => [row[5], index]));
  const appearances = new Map<string, number>();
  for (const district of districts) {
    for (const [fips] of houseData[district]) appearances.set(fips, (appearances.get(fips) ?? 0) + 1);
  }
  return districts.map(district => {
    const weights = rows.map(() => 0);
    for (const [fips] of houseData[district]) {
      const index = fipsToIndex.get(fips);
      if (index !== undefined) weights[index] = 1 / (appearances.get(fips) ?? 1);
    }
    if (district === districts[0]) {
      rows.forEach((row, index) => {
        if (!appearances.has(row[5] ?? '')) weights[index] = 1;
      });
    }
    return { district, weights };
  });
}

/** Hamilton apportionment. Ties go to the earlier input position. */
function apportion(total: number, weights: readonly number[]): number[] {
  const safeTotal = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
  const clean = weights.map(value => Number.isFinite(value) ? Math.max(0, value) : 0);
  const denominator = sum(clean);
  if (!safeTotal || !denominator) return clean.map(() => 0);
  const raw = clean.map(value => value * safeTotal / denominator);
  const result = raw.map(Math.floor);
  const order = raw.map((value, index) => ({ index, remainder: value - result[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0, left = safeTotal - sum(result); i < left; i++) result[order[i % order.length].index]++;
  return result;
}

function jurisdictionWeights(state: string, party: 'D' | 'R'): number {
  const info = statesByAbbr.get(state);
  if (!info) return 1.5; // small territory allocation
  const lean = party === 'D' ? info.lean : -info.lean;
  return Math.max(1, info.ev) * Math.max(.7, 1 + lean / 250);
}

function stateDelegateSplit(state: string, amount: number): { statewide: number; districts: { district: string; delegates: number }[] } {
  const geography = districtWeights(state);
  if (!statesByAbbr.has(state) || geography.length === 1 && geography[0].district.endsWith('-AL')) {
    return { statewide: amount, districts: [] };
  }
  // Democratic statewide delegates include at-large and PLEO, with most delegates assigned by CD.
  const districtTotal = Math.round(amount * .72);
  const districtCounts = apportion(districtTotal, geography.map(() => 1));
  return {
    statewide: amount - districtTotal,
    districts: geography.map((entry, index) => ({ district: entry.district, delegates: districtCounts[index] })),
  };
}

export function generateDelegateRules(seed: string, calendar: CycleCalendar, party: 'D' | 'R'): { rules: DelegateRule[]; pools: PartyPools } {
  const slots = [...calendar.slots].sort((a, b) => a.date.localeCompare(b.date) || a.state.localeCompare(b.state));
  const weights = slots.map(slot => jurisdictionWeights(slot.state, party));
  if (party === 'D') {
    const rng = rngFor(seed, 'D:pools');
    const pledged = rng.int(3900, 4100);
    const automatic = Math.round(pledged * rng.range(.14, .16));
    const territories = slots.map((slot, index) => slot.territory ? index : -1).filter(index => index >= 0);
    const stateIndexes = slots.map((slot, index) => !slot.territory ? index : -1).filter(index => index >= 0);
    const territoryPool = territories.map(() => rng.int(5, 10));
    const territoryTotal = sum(territoryPool);
    const statePool = apportion(pledged - territoryTotal, stateIndexes.map(index => weights[index]));
    const delegateCounts = Array(slots.length).fill(0);
    stateIndexes.forEach((index, i) => delegateCounts[index] = statePool[i]);
    territories.forEach((index, i) => delegateCounts[index] = territoryPool[i]);
    const automaticCounts = apportion(automatic, weights);
    const rules = slots.map((slot, index) => {
      const split = stateDelegateSplit(slot.state, delegateCounts[index]);
      return {
        state: slot.state, party, date: slot.date, format: slot.format.D, statewide: split.statewide,
        districts: split.districts, unpledged: automaticCounts[index], allocation: 'proportional' as const,
        threshold: rngFor(seed, `D:threshold:${slot.state}`).range(.15, .15), districtAllocation: 'proportional' as const, bonus: 0,
      };
    });
    return { rules, pools: { party, pledged, unpledged: automatic, total: pledged + automatic, needed: Math.floor(pledged / 2) + 1 } };
  }

  const poolRng = rngFor(seed, 'R:pools');
  const total = poolRng.int(2300, 2500);
  const unboundPerSlot = slots.map(() => 3);
  const unbound = sum(unboundPerSlot);
  const bonusCounts = slots.map(slot => slot.territory ? 0 : rngFor(seed, `R:bonus:${slot.state}`).int(0, 2));
  const basePool = Math.max(0, total - unbound - sum(bonusCounts));
  const stateCounts = apportion(basePool, weights);
  const wtaStart = rngFor(seed, 'R:wta-start').int(14, 21); // March 14-21, inclusive
  const wtaStartDate = `${calendar.cycleYear}-03-${String(wtaStart).padStart(2, '0')}`;
  const rules = slots.map((slot, index) => {
    const bonus = bonusCounts[index];
    const split = stateDelegateSplit(slot.state, stateCounts[index]);
    const local = rngFor(seed, `R:rule:${slot.state}`);
    let allocation: DelegateAllocation;
    if (slot.date >= wtaStartDate) allocation = 'winner-take-all';
    else {
      const choice = local.next();
      allocation = choice < .38 ? 'proportional' : choice < .75 ? 'winner-take-all-if-majority' : 'hybrid';
    }
    const districtAllocation: DelegateRule['districtAllocation'] = allocation === 'hybrid' || allocation === 'winner-take-all' ? 'winner-take-all' : 'proportional';
    return {
      state: slot.state, party, date: slot.date, format: slot.format.R,
      statewide: split.statewide, districts: split.districts, unpledged: unboundPerSlot[index], allocation,
      threshold: local.range(0, .2), districtAllocation, bonus,
    };
  });
  // RNC members are counted as pledged once the state winner receives them.
  return { rules, pools: { party, pledged: total, unpledged: 0, total, needed: Math.floor(total / 2) + 1 } };
}

function cleanVotes(countyVotes: number[][], candidates: number): number[] {
  const result = Array(candidates).fill(0);
  for (const row of countyVotes) row.forEach((value, index) => {
    if (index < candidates && Number.isFinite(value)) result[index] += Math.max(0, value);
  });
  return result;
}

function allocatePool(votes: readonly number[], seats: number, method: 'proportional' | 'winner-take-all' | 'winner-take-all-if-majority', threshold: number): number[] {
  const result = votes.map(() => 0);
  const total = sum(votes);
  if (!total || !result.length || seats <= 0) return result;
  const winner = votes.indexOf(Math.max(...votes));
  if (method === 'winner-take-all' || method === 'winner-take-all-if-majority' && votes[winner] / total > .5) {
    result[winner] = seats;
    return result;
  }
  let eligible = votes.map(value => value / total + 1e-12 >= threshold ? value : 0);
  if (!sum(eligible)) eligible = [...votes];
  return apportion(seats, eligible);
}

/** Allocate pledged delegates from reported county votes. `active` is intentionally ignored. */
export function allocateDelegates(
  rule: DelegateRule,
  countyVotes: number[][],
  suppliedWeights: ReturnType<typeof districtWeights> = districtWeights(rule.state),
  active?: boolean[],
): { statewide: number[]; districts: number[][]; total: number[] } {
  void active;
  const candidates = Math.max(active?.length ?? 0, ...countyVotes.map(row => row.length), 0);
  const statewideVotes = cleanVotes(countyVotes, candidates);
  const statewideMethod = rule.allocation === 'hybrid' ? 'winner-take-all' : rule.allocation;
  const statewide = allocatePool(statewideVotes, rule.statewide, statewideMethod, rule.threshold);
  if (rule.bonus > 0 && sum(statewideVotes) > 0 && candidates) {
    const winner = statewideVotes.indexOf(Math.max(...statewideVotes));
    statewide[winner] += Math.floor(rule.bonus);
  }
  const districts = rule.districts.map((district, districtIndex) => {
    const mapping = suppliedWeights.find(item => item.district === district.district) ?? suppliedWeights[districtIndex];
    const weights = mapping?.weights ?? [];
    const votes = Array(candidates).fill(0);
    countyVotes.forEach((row, countyIndex) => row.forEach((value, candidate) => {
      if (candidate < candidates && Number.isFinite(value)) votes[candidate] += Math.max(0, value) * (weights[countyIndex] ?? 0);
    }));
    if (!sum(votes)) statewideVotes.forEach((value, candidate) => votes[candidate] = value);
    const method = rule.allocation === 'winner-take-all' ? 'winner-take-all' : rule.districtAllocation;
    return allocatePool(votes, district.delegates, method, rule.threshold);
  });
  const total = statewide.map((value, index) => value + districts.reduce((acc, row) => acc + (row[index] ?? 0), 0));
  if (rule.party === 'R' && rule.unpledged > 0 && sum(statewideVotes) > 0 && candidates) {
    const winner = statewideVotes.indexOf(Math.max(...statewideVotes));
    total[winner] += rule.unpledged;
  }
  return { statewide, districts, total };
}
