import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { mapCandidateColor, mapEntryFill, mapTipLines } from '../src/ui/GeoMap';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const game = new Game(generateScenario({ seed: 'primary-map', network: 'Map desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie' }));
const c = game.contests.find(contest => contest.state === 'IA')!;
const originalCandidate = c.cands[0];
game.calls.set(c.id, { contestId: c.id, cand: 0, t: 0, pctIn: 0.5, verdict: 'pending', points: 0 });
ok(mapEntryFill({ c, u: null }, game, 'results', false, true) === '#38a6e7', 'general Democratic calls retain their broadcast blue');
ok(mapTipLines({ c, u: null }, game).some(line => line.startsWith('Previous: 2024')), 'general maps retain their election history');

c.primary = { date: '2028-01-18', delegates: 40, allocation: 'proportional', threshold: 0.15 };
c.cands = [
  { ...originalCandidate, name: 'Alex North', last: 'North', color: '#2da5ee' },
  { ...originalCandidate, name: 'Jordan West', last: 'West', color: '#ee8b36' },
  { ...originalCandidate, name: 'Casey Green', last: 'Green', color: '#a77be9' },
  { ...originalCandidate, name: 'Morgan East', last: 'East', color: '#36bea3' },
];
c.votes = [20, 25, 15, 40]; c.total = 100; c.pctIn = 0.5;
const u = { ...c.units[0], rep: c.votes.slice(), total: 100, expected: 200, done: 1 };
ok(new Set(c.cands.map((_, i) => mapCandidateColor(c, i))).size === 4, 'same-party contenders receive distinct map colors');
game.calls.get(c.id)!.cand = 1;
ok(mapEntryFill({ c, u: null }, game, 'results', false, true) === '#ee8b36', 'state projection uses the called candidate color rather than the shared party color');
const countyFill = mapEntryFill({ c, u }, game, 'results', false, true);
ok(countyFill !== '#ee8b36', 'county returns remain independent of the statewide projection');
ok(countyFill === mapEntryFill({ c, u }, game, 'swing', false, true), 'primary maps cannot accidentally apply D–R swing to contender shares');
ok(countyFill === mapEntryFill({ c, u }, game, 'prior', false, true), 'primary maps do not expose a general-election prior layer');
ok(mapEntryFill({ c, u: { ...u, rep: [0, 0, 0, 0], total: 0 } }, game, 'results', false, true) === '#67717f', 'uncounted primary counties stay neutral');
ok(mapEntryFill({ c, u: { ...u, rep: [40, 40, 10, 10] } }, game, 'results', false, true) === '#67717f', 'tied primary counties stay neutral');
const lines = mapTipLines({ c, u: null }, game);
ok(c.cands.every(candidate => lines.some(line => line.startsWith(candidate.name))), 'tooltip includes every contender by full name');
ok(lines.some(line => line.includes('40 delegates')) && lines.some(line => line.includes('15% threshold')), 'state tooltip explains the delegate contest');
ok(!lines.some(line => /Previous:|Swing vs|\(D\)/.test(line)), 'primary tooltip does not show misleading party comparisons or historical D–R margins');
ok(!mapTipLines({ c, u }, game).some(line => line.includes('delegates')), 'county tooltip does not imply statewide delegates are allocated per county');
console.log(`Primary map checks passed (${checks} assertions).`);
