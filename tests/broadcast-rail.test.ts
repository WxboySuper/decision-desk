// Broadcast rail rules, checked without rendering: which candidates a race block shows, the shares its vote meter
// draws, the two-sided chamber meter, and the roll that moves a figure to its new value.
import assert from 'node:assert/strict';
import { balanceShares, railCandidates, raceMeter, railFitRem, railNameSize, rollValue } from '../src/ui/broadcast-rail';
import { displayNameEm } from '../src/ui/name-fit';
import type { Contest } from '../src/sim/types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; assert.deepEqual(actual, expected, message); };
const near = (actual: number, expected: number, message: string) => { checks++; assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: expected ${expected}, got ${actual}`); };

/** A contest with only the fields the rail reads: candidates, votes, pre-election expectation and percent in. */
const race = (votes: number[], pctIn: number): Contest => ({
  id: 'race-test',
  cands: votes.map((_, i) => ({ name: `Candidate ${i}`, party: 'O' })),
  votes,
  preExpect: votes.map(() => 0),
  pctIn,
}) as unknown as Contest;

// Three-way races show all three candidates, in vote order.
eq(railCandidates(race([50, 30], 0.5), undefined), [0, 1], 'a two-way race shows both candidates');
eq(railCandidates(race([40, 35, 25], 0.5), undefined), [0, 1, 2], 'a three-way race shows all three candidates');
eq(railCandidates(race([10, 40, 30, 20], 0.5), undefined), [1, 2, 3], 'a bigger field shows the top three by votes');
eq(railCandidates(race([50, 30, 20, 10], 0.5), 3), [3, 0, 1], 'a projected winner leads, then the rest by votes');

// The vote meter: each shown candidate, the rest of the counted vote, then what is still uncounted. Shares add to 1.
const twoWay = raceMeter(race([600, 300, 100], 0.5), [0, 1]);
eq(twoWay.map(p => p.key), ['cand:0', 'cand:1', 'other', 'uncounted'], 'the meter has a part per shown candidate, the rest, then uncounted');
near(twoWay[0]!.share, 0.3, 'the first candidate takes its share of the counted 50%');
near(twoWay[1]!.share, 0.15, 'the second candidate takes its share of the counted 50%');
near(twoWay[2]!.share, 0.05, 'the rest of the counted vote is what the shown candidates do not take');
near(twoWay[3]!.share, 0.5, 'half the race is still uncounted');
near(twoWay.reduce((sum, p) => sum + p.share, 0), 1, 'the meter shares add to one');

const threeWay = raceMeter(race([40, 35, 25], 0.8), [0, 1, 2]);
near(threeWay.reduce((sum, p) => sum + p.share, 0), 1, 'a three-way meter adds to one');
near(threeWay[3]!.share, 0, 'when every candidate is shown there is no other share');
near(threeWay[4]!.share, 0.2, 'a race 80% in leaves 20% uncounted');

const noVotes = raceMeter(race([0, 0], 0), [0, 1]);
eq(noVotes, [{ key: 'uncounted', share: 1 }], 'a race with no votes is all uncounted');

const overCounted = raceMeter(race([10, 10], 1.4), [0, 1]);
near(overCounted.reduce((sum, p) => sum + p.share, 0), 1, 'a percent in above one is clamped to the whole race');
eq(overCounted[overCounted.length - 1]!.share, 0, 'nothing is left uncounted once the race is fully in');

// Chamber meter: D seats from the left, R seats from the right, the rest of the chamber in the middle.
const senate = balanceShares(35, 31, 100);
near(senate.dShare, 0.35, 'D seats take their share of the chamber');
near(senate.rShare, 0.31, 'R seats take their share of the chamber');
eq(senate.left, 34, 'the seats still to call sit in the middle');
near(senate.leftShare, 0.34, 'the middle is the rest of the chamber');

const fallback = balanceShares(3, 2, 0);
eq(fallback.left, 0, 'with no chamber total, the meter is sized to the seats called');
near(fallback.dShare + fallback.rShare, 1, 'the two sides fill the meter when nothing is left');

const empty = balanceShares(0, 0, 0);
eq([empty.dShare, empty.rShare, empty.leftShare], [0, 0, 0], 'an empty chamber draws an empty meter');

// The roll: starts at the old value, lands on the new one, and never overshoots.
near(rollValue(10, 50, 0), 10, 'a roll starts at the old value');
near(rollValue(10, 50, 1), 50, 'a roll lands on the new value');
near(rollValue(10, 50, 3), 50, 'progress past the end holds the new value');
ok(rollValue(0, 100, 0.5) > 50 && rollValue(0, 100, 0.5) < 100, 'a roll is partway at the midpoint');
ok(rollValue(0, 100, 0.25) < rollValue(0, 100, 0.5), 'a roll moves forward as time passes');

// Nothing is cut off with an ellipsis: a title, a name or a box line shrinks to fit its slot, so the longest state name
// and a long surname show whole.
const LONGEST = "DISTRICT OF COLUMBIA";
const fitted = railFitRem(LONGEST, 1.45, 13.6);
ok(displayNameEm(LONGEST) * fitted <= 13.6 + 1e-9, "the longest state name fits its race block on one line");
ok(fitted <= 1.45 && fitted >= 1.2, "a state name that fits keeps a readable size (it is " + fitted + "rem)");
ok(railFitRem("NEW HAMPSHIRE", 1.8, 13.6) <= 1.8, "a closing-box state name is capped at its maximum size");
ok(railNameSize("OKONKWO-ABIOLA", 2.1, 11.3).startsWith("min(2.1rem, calc((100cqw - 11.3rem) * 0.94 / "), "a surname sizes against its own segment width");

console.log(`broadcast rail: ${checks} checks passed`);
