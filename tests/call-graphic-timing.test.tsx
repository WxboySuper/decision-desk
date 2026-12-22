import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';
import { CallGraphic } from '../src/ui/CallGraphic';
import { callGraphicTiming, PRESIDENTIAL_STATE_REVEAL_MS } from '../src/ui/call-graphic-timing';
import { Ctx } from '../src/ui/store';
import { captureStateCallResults, type StateCallResults } from '../src/ui/state-call-results';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};
const game = new Game(generateScenario({ seed: 'STATE-COMPARISON-HOLD', network: 'Test Desk', modes: { pres: true, sen: true, hou: true }, assist: 'rookie' }));
const pres = game.contests.find(contest => contest.kind === 'PRES')!;
const district = game.contests.find(contest => contest.kind === 'PRES_CD')!;
const senate = game.contests.find(contest => contest.kind === 'SEN')!;
const house = game.contests.find(contest => contest.kind === 'HOU')!;
for (const contest of [pres, district]) {
  const timing = callGraphicTiming(contest);
  ok(timing.resultsMs === 12_700, `${contest.kind}: county map lands after the completed comparison hold`);
  ok(timing.resultsMs - PRESIDENTIAL_STATE_REVEAL_MS >= 10_000, `${contest.kind}: intro time does not consume the ten-second comparison hold`);
  ok(timing.autoAdvanceMs === 16_000, `${contest.kind}: multiplayer and decisive-state auto advance wait for the longer presentation`);
  ok(timing.autoAdvanceMs - timing.resultsMs >= 3_300, `${contest.kind}: the county result remains visible before the next projection`);
}
for (const contest of [senate, house, { ...pres, primary: { version: 1, date: '2028-02-01', delegates: 40, allocation: 'proportional', threshold: .15 } } as Contest]) {
  const timing = callGraphicTiming(contest);
  ok(timing.resultsMs === 4_700 && timing.autoAdvanceMs === 7_500, `${contest.primary ? 'primary' : contest.kind}: existing timing is unchanged`);
}

function render(contest: Contest, candidateIndex = 0, incorrect = false, autoAdvance = false, results?: StateCallResults) {
  return renderToStaticMarkup(<Ctx.Provider value={{ game, mp: null, selected: contest.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><CallGraphic game={game} contestId={contest.id} results={results} displayCall={{ candidateIndex, network: 'Other Network', incorrect }} autoAdvance={autoAdvance} onContinue={noop}/></Ctx.Provider>);
}
const stateMarkup = render(pres);
ok(stateMarkup.includes('animation-delay:12400ms'), 'the actual presidential overlay stays visible until the county-map fade at 12.4 seconds');
ok(stateMarkup.includes('Show results') && stateMarkup.includes('Replay animation'), 'players can skip directly to map results or replay the longer presentation');
ok(stateMarkup.includes('Return to game'), 'manual return remains available during a state call');
ok(stateMarkup.includes('data-landed="false"'), 'the overlay starts in the animation state before readiness');
const multiplayerMarkup = render(pres, 0, false, true);
ok(multiplayerMarkup.includes('animation-delay:12400ms') && multiplayerMarkup.includes('Show results'), 'shared report calls use the same long hold and manual results control');
const senateMarkup = render(senate);
ok(senateMarkup.includes('animation-delay:4400ms') && !senateMarkup.includes('Show results'), 'Senate calls retain their existing fade and controls');
const houseMarkup = render(house, 0, false, true);
ok(houseMarkup.includes('data-house-call-art') && houseMarkup.includes('animation-delay:4400ms'), 'House calls use their own animation and the shared results fade');
ok(houseMarkup.includes('data-landed="false"') && houseMarkup.includes('Replay animation'), 'House projections start before results land and can be replayed');
ok(!render(house, 0, true).includes('state-call-animation-layer'), 'House corrections go directly to corrected results');
const correctionMarkup = render(pres, 0, true);
ok(!correctionMarkup.includes('state-call-animation-layer') && !correctionMarkup.includes('Show results'), 'known miscalls show corrections immediately instead of celebrating a projected winner');

// Legacy split districts can have different local names and candidate ordering.
// Both comparison columns must still identify the national tickets and preserve the called index.
const democratic = pres.cands.find(candidate => candidate.party === 'D')!;
const republican = pres.cands.find(candidate => candidate.party === 'R')!;
democratic.name = 'Alice National'; democratic.last = 'National';
republican.name = 'Martin Federal'; republican.last = 'Federal';
district.cands = [{ ...republican, name: 'Local Republican', last: 'Republican' }, { ...democratic, name: 'Local Democrat', last: 'Democrat' }];
district.votes = [60, 40]; district.total = 100;
const districtMarkup = render(district, 1);
const comparison = districtMarkup.slice(districtMarkup.indexOf('data-presidential-state-results'), districtMarkup.indexOf('class="state-call-intro"'));
ok(comparison.includes('Alice National, 40.0 percent, 40 votes, projected winner'), 'a normalized district winner keeps the explicit called index despite differing local names');
ok(comparison.includes('Martin Federal, 60.0 percent, 60 votes'), 'the opponent column also uses the national ticket');
ok(!comparison.includes('Local Democrat') && !comparison.includes('Local Republican'), 'local split-district identities cannot leak into the presidential comparison');
ok(districtMarkup.includes('animation-delay:12400ms'), 'split districts receive the same longer presentation as statewide calls');

// A queued card/replay must use its accepted-call snapshot while the map can show newer returns.
district.pctIn = .1234;
const callResults = captureStateCallResults(district);
district.votes[0] = 600; district.votes[1] = 400;
district.total = 1000; district.pctIn = .9;
const queuedMarkup = render(district, 1, false, false, callResults);
const queuedCard = queuedMarkup.slice(queuedMarkup.indexOf('data-presidential-state-results'), queuedMarkup.indexOf('class="state-call-intro"'));
ok(queuedCard.includes('Martin Federal, 60.0 percent, 60 votes'), 'the left Republican panel uses the call-time total rather than newer live returns');
ok(queuedCard.includes('Alice National, 40.0 percent, 40 votes, projected winner'), 'the right Democratic winner uses the same call-time snapshot');
ok(!queuedCard.includes('400 votes') && !queuedCard.includes('600 votes'), 'subsequent vote batches cannot leak into a queued card');
ok(queuedCard.includes('<b>12.3</b><span>% IN</span>'), 'the reporting percentage retains the game’s call-time value to its displayed precision');
ok(!queuedCard.includes('<b>90.0</b><span>% IN</span>'), 'the live percentage cannot replace the captured percentage');
const panels = [...queuedCard.matchAll(/<section class="([^"]*)" aria-label="([^"]+)"/g)];
ok(panels.length === 2 && panels[0][2].startsWith('Martin Federal,') && panels[1][2].startsWith('Alice National,'), 'Republican-left and Democrat-right positions survive a Democratic projection');
ok(!panels[0][1].includes('is-winner') && panels[1][1].includes('is-winner'), 'the winner treatment belongs on the right Democratic panel');
const repeatedCard = render(district, 1, false, false, callResults);
ok(repeatedCard === queuedMarkup, 'rendering the same recorded call again preserves its exact figures and positions');
console.log(`Call graphic timing checks passed (${checks} assertions).`);
