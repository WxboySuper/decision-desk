import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { pathData } from '../src/ui/broadcast-graphics';
import { BoardGraphic } from '../src/ui/BroadcastBoards';
import { renderToStaticMarkup } from 'react-dom/server';

const game = new Game(generateScenario({ seed: 'BROADCAST-PATH-DATA', network: 'x', modes: { pres: true, sen: false, hou: true, gov: false }, assist: 'analyst', observer: {} }));
game.t = Math.max(...game.contests.map(contest => contest.closeT));
const candidate = (contest: typeof game.contests[number], party: 'D' | 'R') => contest.cands.findIndex(item => item.party === party);
const call = (contest: typeof game.contests[number], party: 'D' | 'R') => {
  game.calls.set(contest.id, { contestId: contest.id, cand: candidate(contest, party), t: game.t, pctIn: 1, verdict: 'confirmed', points: 0 });
};

const presidential = game.contests.filter(contest => contest.kind === 'PRES');
for (const contest of presidential.slice(8)) call(contest, 'D');
const largeUndecided = presidential.slice(0, 8).sort((a, b) => b.ev - a.ev);
for (const contest of largeUndecided.slice(0, 3)) {
  const dem = candidate(contest, 'D');
  const rep = candidate(contest, 'R');
  contest.votes = contest.cands.map((_, index) => index === dem ? 75 : index === rep ? 25 : 0);
}
const openState = largeUndecided[0].state;
game.contests.filter(contest => contest.state === openState && (contest.kind === 'PRES' || contest.kind === 'PRES_CD')).forEach(contest => { contest.closeT = game.t + 1; });
const noVoteState = largeUndecided[1].state;
game.contests.filter(contest => contest.state === noVoteState && (contest.kind === 'PRES' || contest.kind === 'PRES_CD')).forEach(contest => { contest.votes = contest.cands.map(() => 0); });
const pres = pathData(game, 'PRES');
assert.equal(pres.races.length, 8, 'presidential path limits the state chips to eight');
const undecidedPresidentialCount = new Set(game.contests.filter(contest => (contest.kind === 'PRES' || contest.kind === 'PRES_CD') && !game.calls.has(contest.id)).map(contest => contest.state)).size;
assert.equal(pres.hidden, Math.max(0, undecidedPresidentialCount - 8), 'presidential path reports hidden undecided states');
assert.equal(pres.races[0].state, largeUndecided[0].state, 'presidential path sorts undecided states by electoral votes');
assert.equal(pres.races[0].leader, 'D', 'presidential path reads the counted vote leader');
assert.equal(pres.races[0].pollsClosed, false, 'presidential path marks open polls');
assert.equal(pres.races.find(race => race.state === noVoteState)?.leader, null, 'presidential path leaves races with no votes neutral');

const house = game.contests.filter(contest => contest.kind === 'HOU');
const undecided = house.slice(0, 4);
for (const contest of house.slice(4)) call(contest, 'D');
const [demLead, repLead, noReturns, tied] = undecided;
demLead.votes = demLead.cands.map((_, index) => index === candidate(demLead, 'D') ? 60 : 0);
repLead.votes = repLead.cands.map((_, index) => index === candidate(repLead, 'R') ? 55 : 0);
noReturns.votes = noReturns.cands.map(() => 0);
tied.votes = tied.cands.map((_, index) => [candidate(tied, 'D'), candidate(tied, 'R')].includes(index) ? 10 : 0);
const hou = pathData(game, 'HOU');
assert.deepEqual(hou.houseLeads, { D: 1, R: 1, noVotes: 1, tied: 1 }, 'House path counts undecided vote leads, no returns and ties');
assert.equal(hou.standing.uncalled, undecided.length, 'House path derives its undecided seats from unaired calls');

const station = { name: 'Test', color: '#0066aa' };
const renderPath = (data: ReturnType<typeof pathData>) => renderToStaticMarkup(<BoardGraphic board={{ kind: 'presPath', data }} station={station} year={2028} />);
const calledOut = renderPath({ ...pres, standing: { ...pres.standing, d: 270, clinched: 'D' } });
assert.match(calledOut, /DEMOCRATS CLINCHED/, 'path board says when a party has clinched');
const cannotReach = renderPath({ ...pres, standing: { ...pres.standing, d: 250, r: 200, other: 80, total: 538, needed: 270, clinched: null } });
assert.match(cannotReach, /DEMOCRATS CANNOT REACH 270/, 'path board says when a party cannot reach the target');
const needsPath = renderPath({ ...pres, standing: { ...pres.standing, d: 200, r: 200, other: 0, total: 538, needed: 270, clinched: null } });
assert.match(needsPath, /NEEDS 70 OF 138 UNDECIDED/, 'path board shows needed seats against seats left');

console.log('broadcast path data tests passed (12 checks)');
