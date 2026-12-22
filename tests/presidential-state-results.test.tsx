import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import type { Candidate, Contest } from '../src/sim/types';
import { PresidentialStateResults, presidentialStateResultFacts } from '../src/ui/PresidentialStateResults';
import { captureStateCallResults } from '../src/ui/state-call-results';
import { modelFor } from '../src/sim/engine';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
function equal(actual: unknown, expected: unknown, message: string) { ok(Object.is(actual, expected), `${message}: expected ${String(expected)}, got ${String(actual)}`); }
const scenario = generateScenario({ seed: 'PRESIDENTIAL-STATE-REFERENCE', network: 'Test Desk', modes: { pres: true, sen: false, hou: false }, assist: 'rookie', presidentialCandidates: { D: 'María O’Neill', R: 'Alex Example Jr.' } });
const source = scenario.contests.find(contest => contest.kind === 'PRES' && contest.state === 'KY')!;
function fixture(): Contest {
  const contest = structuredClone(source);
  contest.cands = [
    { ...contest.cands.find(candidate => candidate.party === 'D')! },
    { ...contest.cands.find(candidate => candidate.party === 'R')! },
    { name: 'Casey Stone', last: 'Stone', party: 'I' },
  ];
  contest.votes = [146_504, 78_470, 5_061];
  contest.total = 230_035;
  contest.units = [{ ...contest.units[0], expected: 3_070_000, total: contest.total, done: 0 }];
  contest.unitsDone = 0;
  contest.pctIn = contest.total / 3_070_000;
  return contest;
}
function render(contest: Contest, winner = 0, candidates: Candidate[] = contest.cands) {
  return renderToStaticMarkup(<PresidentialStateResults contest={contest} candidates={candidates} winner={winner}/>);
}
function candidatePanels(markup: string) {
  return [...markup.matchAll(/<section[^>]*aria-label="([^"]+)"/g)].map(match => match[1]);
}

const contest = fixture();
const facts = presidentialStateResultFacts(contest, 0);
equal(facts.reported, 230_035, 'the board uses the actual reported statewide total');
equal(facts.expected, 3_070_000, 'the expected vote is the desk estimate');
equal(facts.remaining, 2_839_965, 'estimated remaining votes subtract reported returns');
equal(facts.difference, 68_034, 'candidate difference matches the reference totals');
equal(facts.opponent, 1, 'the Republican remains the Democrat’s opponent');
equal(facts.order.join(','), '1,0', 'Republican left and Democrat right regardless of winner');
const markup = render(contest);
const panels = candidatePanels(markup);
equal(panels.length, 2, 'the result board presents two candidate columns');
equal(panels[1], 'María O’Neill, 63.7 percent, 146,504 votes, projected winner', 'the Democratic winner stays right with the current percentage and votes');
equal(panels[0], 'Alex Example Jr., 34.1 percent, 78,470 votes', 'the Republican stays left with custom national name, suffix, and exact returns');
ok(markup.includes('Stone 2.2%'), 'the third candidate remains visible and is included in the percentage denominator');
ok(markup.includes('3,070,000') && markup.includes('2,839,965') && markup.includes('68,034'), 'reference estimates and difference are displayed on the result board');
ok(markup.includes('O’Neill') && markup.includes('Example Jr.'), 'custom surnames and suffixes appear in the visible candidate panels');

const trailingPanels = candidatePanels(render(contest, 1));
equal(trailingPanels[0], 'Alex Example Jr., 34.1 percent, 78,470 votes, projected winner', 'a called Republican stays left even when trailing in the reported vote');
equal(trailingPanels[1], 'María O’Neill, 63.7 percent, 146,504 votes', 'the live leader becomes the opponent instead of replacing the call');
equal(presidentialStateResultFacts(contest, 1).difference, 68_034, 'a trailing call still shows an unsigned vote difference');

const multipleOthers = fixture();
multipleOthers.cands.push({ name: 'Taylor Green', last: 'Green', party: 'G' });
multipleOthers.votes = [146_504, 78_470, 2_761, 2_300];
const multipleMarkup = render(multipleOthers);
equal(candidatePanels(multipleMarkup)[1], panels[1], 'all minor-candidate votes remain in the denominator rather than renormalizing the top two');
ok(multipleMarkup.includes('Stone 1.2% · Green 1.0%'), 'every other candidate receives a visible share in the footer');
multipleOthers.votes = [146_504, 20_000, 61_231, 2_300];
equal(presidentialStateResultFacts(multipleOthers, 0).opponent, 1, 'the Republican column does not disappear when an independent gains votes');
ok(candidatePanels(render(multipleOthers))[0].startsWith('Alex Example Jr.,'), 'the Republican stays left even when a third party overtakes them');
ok(render(multipleOthers).includes('Stone 26.6%'), 'the independent’s live share is retained in the footer');
const independentPanels = candidatePanels(render(multipleOthers, 2));
ok(independentPanels[0].startsWith('Casey Stone,') && independentPanels[0].endsWith('projected winner'), 'an actual independent winner is shown in the comparison');
ok(independentPanels[1].startsWith('María O’Neill,'), 'the Democrat remains right opposite an independent winner');

const completed = fixture();
completed.unitsDone = completed.units.length;
completed.pctIn = 1;
const completeFacts = presidentialStateResultFacts(completed, 0);
equal(completeFacts.remaining, 0, 'completed counts never retain outstanding votes from an old turnout estimate');
equal(completeFacts.expected, completed.total, 'completed-count expected total reconciles to the actual count');
ok(render(completed).includes('<b>100.0</b><span>% IN</span>'), 'completed counts display one hundred percent counted');
const underestimated = fixture();
underestimated.units[0].expected = 200_000;
equal(presidentialStateResultFacts(underestimated, 0).remaining, 4_000, 'unfinished counties retain the game model’s reserve when turnout exceeds estimates');
equal(presidentialStateResultFacts(underestimated, 0).expected, underestimated.total + 4_000, 'the expected total includes the same outstanding reserve as the game');

const guarded = fixture();
const forbidden = () => { throw new Error('Projection result read hidden future returns'); };
Object.defineProperty(guarded, 'finalVotes', { get: forbidden });
Object.defineProperty(guarded, 'winner', { get: forbidden });
for (const unit of guarded.units) for (const batch of unit.batches.slice(unit.done)) Object.defineProperty(batch, 'votes', { get: forbidden });
equal(JSON.stringify(presidentialStateResultFacts(guarded, 0)), JSON.stringify(facts), 'facts depend only on desk-visible returns and expected votes');
equal(render(guarded), markup, 'rendering never reads final votes, the hidden winner, or unreported batch payloads');

const noReturns = fixture();
noReturns.votes = [0, 0, 0]; noReturns.total = 0; noReturns.pctIn = 0; noReturns.units[0].total = 0;
ok(candidatePanels(render(noReturns)).every(label => label.includes('0.0 percent, 0 votes')), 'a call before the first returns has valid zero percentages');
ok(!render(noReturns).includes('NaN') && !render(noReturns).includes('Infinity'), 'empty returns cannot introduce invalid display numbers');

// Completed counties contribute no remaining votes; the race desk model is authoritative.
const mixed = fixture();
mixed.units.push({ ...mixed.units[0], total: 400_000, expected: 900_000, done: mixed.units[0].batches.length });
mixed.total += 400_000;
mixed.model = modelFor(mixed);
const mixedResults = captureStateCallResults(mixed);
equal(mixedResults.remaining, mixed.model.remaining, 'projection outstanding estimate matches the actual model, not statewide expected minus reported');
equal(mixedResults.expected, mixed.model.projTotal, 'expected total agrees with the current race desk model');
equal(mixedResults.pctIn, mixed.pctIn, 'percent counted preserves the game’s progress estimate');
const mixedMarkup = render(mixed);
ok(mixedMarkup.includes(`<b>${(mixed.pctIn * 100).toFixed(1)}</b><span>% IN</span>`), 'header uses the same one-decimal percent counted as the live board');
ok(mixedMarkup.includes(`height:${mixed.pctIn * 100}%`), 'vote meter uses the same progress estimate as the header');

// Candidate source arrays can differ in legacy saves and split districts.
const reversed = fixture();
reversed.cands = [reversed.cands[1], reversed.cands[0], reversed.cands[2]];
reversed.votes = [reversed.votes[1], reversed.votes[0], reversed.votes[2]];
equal(candidatePanels(render(reversed, 1)).join('|'), panels.join('|'), 'party columns and returns stay attached to the correct people with reversed source indices');

console.log(`Presidential state results checks passed (${checks} assertions).`);
