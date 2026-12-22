import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { pickSpotlight } from '../src/ui/observer-rundown';

function ok(value: unknown, message: string) { if (!value) throw new Error(message); }
function equal(a: unknown, b: unknown, message: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${message}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}

const options = (seed: string) => ({
  seed,
  network: 'Observer',
  assist: 'analyst' as const,
  modes: { pres: true, sen: true, hou: true, gov: true },
  observer: {},
});

function makeGame(seed: string) { return new Game(generateScenario(options(seed))); }

const beforePolls = makeGame('OBSERVER-RUNDOWN');
equal(pickSpotlight(beforePolls, new Set()), [], 'no race is eligible before polls close');

const game = makeGame('OBSERVER-RUNDOWN');
const twin = makeGame('OBSERVER-RUNDOWN');
let steps = 0;
while (!pickSpotlight(game, new Set(), 400).some(pick => pick.reason !== 'closing') && steps++ < 10000) {
  game.stepNextBatch();
  twin.stepNextBatch();
}
ok(steps < 10000, 'the scenario reaches an eligible race');
const picks = pickSpotlight(game, new Set(), 400);
equal(picks, pickSpotlight(twin, new Set(), 400), 'identical game states produce identical spotlights');
ok(picks.length > 0, 'eligible races produce spotlights');
ok(picks.every(pick => game.contests.some(contest => contest.id === pick.contestId && contest.closeT <= game.t && !contest.primary)), 'spotlights only include closed, non-primary races');

const selected = picks.find(pick => pick.reason !== 'closing')!;
const selectedContest = game.contests.find(contest => contest.id === selected.contestId)!;
ok(!game.calls.has(selected.contestId), 'spotlight excludes races already called by the desk');
equal(pickSpotlight(game, new Set([selected.contestId])).some(pick => pick.contestId === selected.contestId), false, 'spotlight respects its exclude set');
equal(pickSpotlight(game, new Set(), 0), [], 'zero limit returns no spotlights');
ok(pickSpotlight(game, new Set(), 1).length <= 1, 'limit is respected');

const originalVotes = [...selectedContest.votes];
const top = Math.max(100, originalVotes[0] ?? 0, originalVotes[1] ?? 0);
selectedContest.votes = [top, top - 1];
const closeScore = pickSpotlight(game, new Set(), 20).find(pick => pick.contestId === selected.contestId)!.score;
selectedContest.votes = [top, Math.floor(top * 0.2)];
const farScore = pickSpotlight(game, new Set(), 20).find(pick => pick.contestId === selected.contestId)!.score;
ok(closeScore > farScore, 'a closer reported margin scores higher');
selectedContest.votes = originalVotes;

console.log('observer rundown tests passed');
// Early in the night, with nothing reporting yet, freshly closed races are still worth a cut.
{
  const early = makeGame('OBSERVER-RUNDOWN');
  for (let guard = 0; guard < 400 && early.t < 1; guard++) early.stepNextBatch();
  const fresh = pickSpotlight(early, new Set(), 3);
  ok(early.t >= 0, 'the night has reached the first closing');
  ok(fresh.length > 0 && fresh.every(pick => pick.reason === 'closing' || pick.reason === 'reporting' || pick.reason === 'close' || pick.reason === 'uncalled' || pick.reason === 'bellwether'), 'freshly closed polls give the early broadcast something to show');
}
console.log('observer rundown early-night checks passed');
