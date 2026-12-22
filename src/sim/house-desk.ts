import type { DeskAction, DeskObservation, DeskPersonality, ObserverTier } from './observer-types';

/** Hash one desk seed into a private stream. This never touches the game RNG. */
function hashSeed(seed: number, salt: string): number {
  let hash = 2166136261;
  const input = `${seed}|${salt}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Create stable desk traits from a separate stream salted for house desks. */
export function deskPersonality(seed: number, opts: { reckless?: boolean } = {}): DeskPersonality {
  const random = makeRng(hashSeed(seed, 'house-desk'));
  const reckless = opts.reckless === true;
  const baseBoldness = 0.80 + random() * 0.17;
  return {
    // A lower threshold makes a reckless desk more willing to call early.
    boldness: reckless ? Math.max(0.60, baseBoldness - (0.12 + random() * 0.08)) : baseBoldness,
    delay: 20 + random() * 220,
    caution: 0.05 + random() * 0.15,
    reckless,
  };
}

/**
 * A station desk that only receives the public DeskObservation contract.
 * Give it a separately seeded random function for its call-time jitter.
 */
export class HouseDesk {
  private readonly jitterRng: () => number;

  constructor(readonly personality: DeskPersonality, rng: () => number) {
    this.jitterRng = rng;
  }

  observe(o: DeskObservation, current?: { cand: number; calledAt: number }): DeskAction {
    if (current) {
      const calledConfidence = o.leader === current.cand ? o.confidence : 1 - o.confidence;
      if (o.leader !== current.cand && o.confidence >= this.personality.boldness - this.personality.caution) {
        return { type: 'retract' };
      }
      if (calledConfidence < this.personality.boldness - this.personality.caution) {
        return { type: 'retract' };
      }
      return { type: 'hold' };
    }

    if (o.pctIn < 0.05 || o.confidence < this.personality.boldness) return { type: 'hold' };
    const jitter = 0.5 + this.jitterRng() * 1;
    // `delay` is in seconds; the sim clock runs in minutes.
    return { type: 'call', cand: o.leader, at: o.t + (this.personality.delay * jitter) / 60 };
  }
}

/** Map a contest kind to the desk's on-air tier. */
export function deskTier(kind: string): ObserverTier {
  switch (kind) {
    case 'PRES':
    case 'PRES_CD': return 'PRES';
    case 'SEN': return 'SEN';
    case 'GOV': return 'GOV';
    case 'HOU': return 'HOU';
    default: throw new Error(`Unknown contest kind: ${kind}`);
  }
}
