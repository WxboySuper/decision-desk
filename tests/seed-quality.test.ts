import assert from 'node:assert/strict';
import { hashSeed, makeRng } from '../src/sim/rng';

// Mirrors the first draw in generateScenario (src/sim/generate.ts): hash the seed, skip one int, draw the weighted archetype.
const NAMES = ['Grounded election','Knife-edge','Blue wave','Red wave','Polling miss','Third-party shake-up','Realignment','Split decision','Chaos map','Upside-down night'];
const WEIGHTS = [28,12,10,10,8,8,8,6,6,4];
const total = WEIGHTS.reduce((a, b) => a + b, 0);
const first = (seed: string) => { const r = makeRng(hashSeed(seed)); r.int(0, 8); return r.weighted(NAMES, WEIGHTS); };

function chiSquare(seeds: string[]) {
  const counts = new Map<string, number>();
  for (const s of seeds) counts.set(first(s), (counts.get(first(s)) ?? 0) + 1);
  let chi = 0;
  NAMES.forEach((n, i) => { const e = (seeds.length * WEIGHTS[i]) / total; chi += ((counts.get(n) ?? 0) - e) ** 2 / e; });
  return chi;
}
// 9 degrees of freedom: 99.9th percentile is 27.9.
const LIMIT = 27.9;
const N = 5000;
const sequential = Array.from({ length: N }, (_, i) => 'AAAAA' + i);
const padded = Array.from({ length: N }, (_, i) => 'NIGHT' + String(i).padStart(5, '0'));
const words = ['SUPER BLUE WAVE', 'BLUE WAVE', 'RED WAVE', 'KNIFE EDGE', 'LEARN'];
let x = 12345; const rnd = () => (x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const alnum = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const random = Array.from({ length: N }, () => Array.from({ length: 8 }, () => alnum[Math.floor(rnd() * alnum.length)]).join(''));
for (const [name, set] of [['sequential', sequential], ['zero padded', padded], ['random', random]] as const) {
  const chi = chiSquare(set);
  assert.ok(chi < LIMIT, `${name} seeds: archetype frequencies deviate from weights (chi2 ${chi.toFixed(1)})`);
}

// Consecutive seeds should not produce correlated first draws.
const draws = sequential.map((s) => makeRng(hashSeed(s)).next());
const mean = draws.reduce((a, b) => a + b, 0) / draws.length;
let num = 0, den = 0;
for (let i = 0; i < draws.length; i++) { den += (draws[i] - mean) ** 2; if (i) num += (draws[i] - mean) * (draws[i - 1] - mean); }
assert.ok(Math.abs(num / den) < 0.05, `lag-1 correlation of consecutive seeds too high (${(num / den).toFixed(3)})`);
// The phrase typed into the seed box carries no meaning: wave-named seeds are not systematically that wave.
const named = words.map(first);
assert.ok(new Set(named).size > 1, 'phrase seeds all landed on the same archetype');
console.log('seed quality ok');
