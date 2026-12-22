import basisData from './county-basis.json';
import { clamp, type RNG } from './rng';

const BASIS = basisData as unknown as Record<string, number[]>;
export const BASIS_DIM = 6;

export function basisFor(fips?: string): number[] {
  const values = fips ? BASIS[fips] : undefined;
  return values ? values.slice(2) : Array(BASIS_DIM).fill(0);
}

function coordinates(fips?: string): [number, number] | undefined {
  const values = fips ? BASIS[fips] : undefined;
  return values ? [values[0], values[1]] : undefined;
}
export function countyCoordinates(fips?: string): [number, number] | undefined { return coordinates(fips); }

export interface SwingField {
  load: number[];
  bumps: { x: number; y: number; amp: number; length: number }[];
  urbanGradient: Map<string, number>;
  idiosyncraticSd: number;
}

export function makeSwingField(r: RNG, archetype: string, strength: number, states: string[]): SwingField {
  const archetypeScale = archetype === 'Chaos map' ? 2.1 : archetype === 'Realignment' ? 1.7
    : archetype === 'Upside-down night' ? 1.4 : archetype === 'Knife-edge' ? 0.85 : 1;
  const load = [0, 0, 0.35, 0, 0, 0].map(mean => (mean + r.normal(0, 1)) * r.range(0.8, 2.2) * archetypeScale * strength);
  const bumps = Array.from({ length: 45 }, () => ({
    x: r.range(0, 4700), y: r.range(0, 3000),
    amp: r.fat(0, 3 * Math.sqrt(archetypeScale) * strength, 0.1, 2.2),
    length: r.range(70, 190),
  }));
  const urbanGradient=new Map(states.map(state=>[state,r.normal(0,1.5)*strength]));
  return { load, bumps, urbanGradient, idiosyncraticSd: r.range(1.6, 2.6) * strength };
}

export function fieldAt(field: SwingField, fips?: string): number {
  const basis = basisFor(fips), xy = coordinates(fips);
  let value = field.load.reduce((total, loading, i) => total + loading * basis[i], 0);
  if (xy) for (const bump of field.bumps) value += bump.amp * Math.exp(-Math.hypot(xy[0] - bump.x, xy[1] - bump.y) / bump.length);
  return value;
}

export interface ModeRegime { name: string; mail: number; eip: number; late: number; strength: number; state: Map<string, { mail: number; eip: number; late: number }>; }

const REGIME_NAMES = ['2020-like', '2024-like', 'low-gap', 'reversed'] as const;
function drawRegimeName(r: RNG, archetype: string, avoidName?: string): string {
  if (archetype === 'Upside-down night' && avoidName !== 'reversed') return 'reversed';
  const names=avoidName?REGIME_NAMES.filter(candidate=>candidate!==avoidName):REGIME_NAMES;
  return r.weighted([...names],names.map(candidate=>candidate==='2024-like'?50:candidate==='2020-like'?25:candidate==='low-gap'?20:5));
}

export function makeModeRegime(r: RNG, archetype: string, strength: number, avoidName?: string): ModeRegime {
  const name = drawRegimeName(r, archetype, avoidName);
  const base = name === '2020-like' ? r.range(35, 50) : name === '2024-like' ? r.range(20, 35)
    : name === 'low-gap' ? r.range(5, 15) : -r.range(8, 20);
  return { name, mail: base * strength, eip: (name === '2020-like' ? r.range(-6, 4) : r.range(-4, 4)) * strength, late: r.normal(7, 4) * strength, strength, state: new Map() };
}

const MAIL_HEAVY = new Set(['WA', 'OR', 'CO', 'UT', 'HI', 'NV', 'CA', 'VT', 'DC', 'AZ', 'MT']);
const EARLY_IN_PERSON = new Set(['TX', 'GA', 'NC', 'TN', 'OK', 'AR', 'LA', 'SC', 'KY', 'WV', 'IN', 'NM', 'AL', 'MS']);
export function mailFraction(abbr: string): number {
  return MAIL_HEAVY.has(abbr) ? 0.92 : EARLY_IN_PERSON.has(abbr) ? 0.2 : ['FL', 'VA', 'OH'].includes(abbr) ? 0.5 : 0.72;
}

function stateComponents(regime: ModeRegime, abbr: string, lean: number, r: RNG) {
  let state = regime.state.get(abbr);
  if (!state) {
    const late = abbr === 'AZ' && regime.name !== 'reversed' ? r.normal(-6, 5 * regime.strength) : regime.late + 0.06 * lean + r.normal(0, 4 * regime.strength);
    state = { mail: regime.mail + r.normal(0, 5 * regime.strength), eip: regime.eip + r.normal(0, 3 * regime.strength), late };
    regime.state.set(abbr, state);
  }
  return state;
}

/** Generate a truth regime that usually resembles the prior-cycle mode pattern. */
export function persistModeRegime(prior: ModeRegime, r: RNG, archetype: string, strength: number): { regime: ModeRegime; surprise: boolean } {
  const surprise = r.chance(0.1);
  if (surprise) return { regime: makeModeRegime(r, archetype, strength, prior.name), surprise };
  const scale = () => r.range(0.5, 1.3);
  const regime: ModeRegime = {
    name: prior.name,
    mail: prior.mail * scale() + r.normal(0, 8 * strength),
    eip: prior.eip * scale() + r.normal(0, 8 * strength),
    late: prior.late * scale() + r.normal(0, 8 * strength),
    strength,
    state: new Map(),
  };
  for (const [abbr, old] of prior.state) {
    regime.state.set(abbr, {
      mail: old.mail * scale() + r.normal(0, 8 * strength),
      eip: old.eip * scale() + r.normal(0, 8 * strength),
      late: old.late * scale() + r.normal(0, 8 * strength),
    });
  }
  return { regime, surprise };
}

/** Desk expectation from prior-cycle state mode components, in D-R margin points. */
export function expectedModeTilts(regime: ModeRegime, abbr: string, lean: number, r: RNG): [number, number, number] {
  const state = stateComponents(regime, abbr, lean, r), mail = mailFraction(abbr);
  const early = mail * state.mail + (1 - mail) * state.eip;
  const late = state.late;
  return [early, 0, late];
}

export function countyTilts(regime: ModeRegime, abbr: string, lean: number, countyPrior: number, r: RNG): [number, number, number] {
  const state = stateComponents(regime, abbr, lean, r);
  const eip = state.eip + 0.12 * clamp(countyPrior - lean, -40, 40);
  const early = mailFraction(abbr) * state.mail + (1 - mailFraction(abbr)) * eip + r.normal(0, 6 * regime.strength);
  return [early, 0, state.late + r.normal(0, 5 * regime.strength)];
}

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Apply type offsets in log odds while preserving the unit's weighted two-party share exactly. */
export function conservedTypeShares(p: number, fractions: [number, number, number], tilts: [number, number, number]): [number, number, number] {
  const target = clamp(p, 0.01, 0.99), base = logit(target);
  const offsets = tilts.map(tilt => logit(clamp(target + tilt / 200, 0.005, 0.995)) - base);
  let low = -12, high = 12;
  for (let i = 0; i < 52; i++) {
    const center = (low + high) / 2;
    const weighted = fractions.reduce((sum, fraction, index) => sum + fraction * sigmoid(base + center + offsets[index]), 0);
    if (weighted > target) high = center; else low = center;
  }
  const center = (low + high) / 2;
  return offsets.map(offset => sigmoid(base + center + offset)) as [number, number, number];
}
