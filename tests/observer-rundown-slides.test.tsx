import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { ObserverRundown } from '../src/ui/ObserverRundown';
import { nextClosing, raceTag, rundownSlides } from '../src/ui/observer-rundown-slides';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };

const make = (seed: string) => new Game(generateScenario({ seed, network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));

const game = make('RUNDOWN-SLIDES');
// Before the first polls close there is a countdown and only chamber balances.
const early = rundownSlides(game);
ok(early.length === 4 && early.every(s => s.kind === 'balance'), 'an opening rundown shows one balance per covered chamber');
const countdown = nextClosing(game);
ok(countdown && countdown.mmss === '05:00' && countdown.label === '6:00 PM ET', 'the clock counts down to the first closing (5 minutes before 6:00 PM)');
ok(renderToStaticMarkup(<ObserverRundown game={game} />).includes('POLL CLOSINGS'), 'the yellow box shows the poll-closing countdown');

// Run to mid-night: races and projections join the loop, interleaved with balances.
for (let guard = 0; game.t < 300 && guard < 4000; guard++) game.stepNextBatch();
const mid = rundownSlides(game);
const kinds = new Set(mid.map(s => s.kind));
ok(kinds.has('balance') && kinds.has('race'), 'mid-night shows balances and races');
ok(new Set(mid.map(s => s.id)).size === mid.length, 'slide ids are unique so rotation never repeats a panel in one pass');
ok(mid.filter(s => s.kind === 'race').length <= 4 && mid.filter(s => s.kind === 'winner').length <= 3, 'caps keep the loop short');
const raceSlide = mid.find(s => s.kind === 'race');
if (raceSlide && raceSlide.kind === 'race') {
  const contest = game.byId.get(raceSlide.contestId)!;
  ok(raceTag(contest).startsWith(contest.kind === 'SEN' ? 'SENATE' : contest.kind === 'GOV' ? 'GOVERNOR' : contest.kind === 'HOU' ? 'HOUSE' : 'PRESIDENT'), 'race tags lead with the office');
}
const markup = renderToStaticMarkup(<ObserverRundown game={game} />);
ok(markup.includes('observer-rundown') && markup.includes('obr-clock'), 'the rundown renders its panel and clock');

// The race already on the main screen is never repeated in the loop.
const featured = mid.find(slide => slide.kind === 'race');
if (featured && featured.kind === 'race') {
  const without = rundownSlides(game, new Set([featured.contestId]));
  ok(without.every(slide => slide.kind === 'balance' || slide.contestId !== featured.contestId), 'the featured race is skipped by the rundown');
  const featuredMarkup = renderToStaticMarkup(<ObserverRundown game={game} featured={featured.contestId} />);
  ok(!featuredMarkup.includes(raceTag(game.byId.get(featured.contestId)!)) || without.length > 0, 'the rundown still renders with a featured race');
}

// Deterministic: two identical nights build identical rundowns.
const twinA = make('RUNDOWN-TWIN'); const twinB = make('RUNDOWN-TWIN');
for (let guard = 0; twinA.t < 240 && guard < 4000; guard++) { twinA.stepNextBatch(); twinB.stepNextBatch(); }
ok(JSON.stringify(rundownSlides(twinA)) === JSON.stringify(rundownSlides(twinB)), 'identical nights build identical rundowns');
console.log(`observer rundown slides tests passed (${checks} checks)`);
