import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { RaceDetail } from '../src/ui/RaceDetail';
import { summarizePolls, pollRecency } from '../src/ui/poll-presentation';
import { Ctx } from '../src/ui/store';
import type { Candidate, Poll } from '../src/sim/types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const candidates: Candidate[] = [
  { name: 'Alex Rivera', last: 'Rivera', party: 'D' },
  { name: 'Blake Morgan', last: 'Morgan', party: 'R' },
];
const polls: Poll[] = [
  { pollster: 'North Star', daysOut: 2, n: 1000, pop: 'LV', shares: [.52, .48], undecided: 0 },
  { pollster: 'Civic Data', daysOut: 7, n: 500, pop: 'RV', shares: [.56, .44], undecided: 0 },
];

const summary = summarizePolls(polls, candidates);
ok(summary !== null, 'polls produce a summary');
ok(summary?.leader.last === 'Rivera' && summary.runnerUp.last === 'Morgan', 'summary names the average leader and runner-up');
ok(summary?.count === 2, 'summary reports the number of polls');
ok(summary?.newestDaysOut === 2, 'summary reports the newest poll');
ok(summary !== null && summary.points.length === 2, 'the plot gets one point per poll');
ok(summary !== null && summary.points[0].low < summary.points[0].margin && summary.points[0].margin < summary.points[0].high, 'each poll gets a sampling range around its margin');
ok(summary !== null && summary.low < summary.margin && summary.margin < summary.high, 'the average gets a combined sampling range');
ok(pollRecency(0) === 'latest poll is from election day', 'election day polling is described plainly');
ok(pollRecency(1) === 'latest poll is 1 day before election day', 'one day uses singular wording');
ok(summarizePolls([], candidates) === null, 'no public polls have no numerical summary');
ok(summarizePolls(polls, candidates.slice(0, 1)) === null, 'one-candidate contests have no margin summary');

const game = new Game(generateScenario({ seed: 'POLL-PRESENTATION-UI', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {} }));
const contest = game.contests.find(item => item.polls.length > 0)!;
const noop = () => {};
const markup = renderToStaticMarkup(<Ctx.Provider value={{ game, mp: null, selected: contest.id, select: noop, view: 'overview', setView: noop, openReport: noop, openSaves: noop }}><RaceDetail game={game} id={contest.id} /></Ctx.Provider>);
ok(markup.includes('poll-dot-plot'), 'race details render the poll dot plot');
ok(markup.includes('95% sampling range') && markup.includes('latest poll is'), 'race details render uncertainty and recency labels');
ok(markup.includes('positive values favor') || markup.includes('Positive values favor'), 'the plot explains which direction favors the leader');
ok(markup.includes('class="stat-label" tabindex="0" title="Share of expected votes reported so far. This appears after polls close."'), 'vote counted explains the reporting share and can receive keyboard focus');
ok(markup.includes('class="stat-label" tabindex="0" title="Total votes counted so far across this race&#x27;s reporting areas."'), 'votes reported explains the total and can receive keyboard focus');
ok(markup.includes('class="stat-label" tabindex="0" title="Current vote margin between the leader and the runner-up. It is not a projection."'), 'lead explains the raw margin and can receive keyboard focus');

console.log(`poll presentation: passed (${checks} checks)`);
