import { generateScenario } from '../src/sim/generate';
import { Game, fmtClock } from '../src/sim/engine';
import { hashSeed } from '../src/sim/rng';
import { deskPersonality } from '../src/sim/house-desk';

const args = process.argv.slice(2);
const value = (name: string) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const seed = value('--seed');
if (!seed) throw new Error('Usage: npm run observer:timeline -- --seed N [--reckless] [--coverage pres,sen,hou,gov]');
const coverage = (value('--coverage') ?? 'pres,sen,hou,gov').split(',').map(x => x.trim().toLowerCase());
const valid = new Set(['pres', 'sen', 'hou', 'gov']);
if (coverage.some(x => !valid.has(x))) throw new Error('Coverage must contain pres, sen, hou, or gov.');
const reckless = args.includes('--reckless');
const scenario = generateScenario({ seed, modes: { pres: coverage.includes('pres'), sen: coverage.includes('sen'), hou: coverage.includes('hou'), gov: coverage.includes('gov') }, network: 'Observer', assist: 'analyst', observer: { reckless } });
const game = new Game(scenario);
game.finishAll();
const personality = deskPersonality(hashSeed(seed), { reckless });
console.log(`${scenario.observer?.station.name} | ${reckless ? 'reckless' : 'cautious'} desk`);
console.log(`boldness ${personality.boldness.toFixed(2)} | delay ${personality.delay.toFixed(0)} min | caution ${personality.caution.toFixed(2)}`);
for (const event of game.observerEvents().events) {
  let detail = '';
  if (event.kind === 'pollsClosing') detail = `${event.units.length} units, weight ${event.weight.toFixed(1)}`;
  else if (event.kind === 'deskCall') detail = `${scenario.contests.find(c => c.id === event.contestId)?.label}: ${scenario.contests.find(c => c.id === event.contestId)?.cands[event.cand]?.name} (${event.tier}, ${Math.round(event.confidence * 100)}%, ${event.first ? 'first' : 'after rival'})`;
  else if (event.kind === 'deskRetraction') detail = `${event.contestId}, ${event.tier}`;
  else if (event.kind === 'rivalCall') detail = `${event.network}: ${event.contestId}, ${event.tier}`;
  else detail = `${event.contestId}, ${event.tier}`;
  console.log(`${fmtClock(event.t, scenario.env.year).padStart(9)}  ${event.kind.padEnd(15)} ${detail}`);
}
