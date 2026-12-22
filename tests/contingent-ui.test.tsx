import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { ContingentElection } from '../src/ui/ContingentElection';
import { Report } from '../src/ui/Report';
import { Setup } from '../src/ui/Setup';
import { contingentResult, presidentialStatus } from '../src/ui/contingent';
import { PresidentialTotals } from '../src/ui/PresidentialTotals';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};
const make = (seed: string) => new Game(generateScenario({ seed, generationVersion: 5, difficulty: 'normal', modes: { pres: true, sen: true, hou: true, gov: true }, network: 'Desk', assist: 'analyst', playMode: 'live' }));

const deadlock = make('SHAKEUP32');
ok(deadlock.scenario.shakeup?.flavor === 'deadlock', 'SHAKEUP32 is the documented deadlock seed');
ok(presidentialStatus(deadlock) === 'open', 'before any calls the race is open');
ok(contingentResult(deadlock)?.result.decidedBy === 'contingent', 'the deadlock night has no 270 winner and goes to the House');
// call every presidential race correctly: the desk should say no one can reach 270, then hand it to the House
for (const contest of deadlock.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD')) deadlock.calls.set(contest.id, { contestId: contest.id, cand: contest.winner, t: 0, pctIn: 1, verdict: 'confirmed', points: 0 });
ok(presidentialStatus(deadlock) === 'contingent', 'all races called with nobody at 270 is a contingent election');
const html = renderToStaticMarkup(<ContingentElection game={deadlock} onClose={noop}/>);
ok(html.includes('No one reached 270') && html.includes('12th Amendment'), 'the House panel explains the contingent election');
ok((html.match(/contingent-tile/g) ?? []).length >= 50, 'the House panel shows all 50 delegations');
ok(renderToStaticMarkup(<PresidentialTotals game={deadlock}/>).includes('THE HOUSE DECIDES'), 'Road to 270 says the House decides');

const normal = make('SHAKEUP0');
ok(!normal.scenario.shakeup, 'an ordinary night has no shake-up');
ok(renderToStaticMarkup(<ContingentElection game={normal} onClose={noop}/>) === '', 'no House panel on an ordinary night');
ok(!renderToStaticMarkup(<Report game={normal} onClose={noop} onNew={noop}/>).includes('Shake-up night'), 'ordinary night report has no shake-up section');

const setup = renderToStaticMarkup(<Setup onStart={noop} busy={false}/>);
ok(setup.includes('Try a shake-up'), 'setup advertises shake-up seeds');
console.log(`contingent ui ok (${checks} checks)`);
