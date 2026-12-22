import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { EventCard } from '../src/ui/EventCards';
import type { NightEvent } from '../src/ui/broadcast-graphics-types';

const game = new Game(generateScenario({
  seed: 'BCR-EC-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: {},
}));
for (let i = 0; i < 2000 && !game.contests.some(contest => contest.total > 0); i++) game.runTo(game.t + 1);
assert.ok(game.contests.some(contest => contest.total > 0), 'observer game reaches real vote returns');

const senate = game.contests.find(contest => contest.kind === 'SEN')!;
const president = game.contests.find(contest => (contest.kind === 'PRES' || contest.kind === 'PRES_CD') && contest.state === senate.state)!;
const governor = game.contests.find(contest => contest.kind === 'GOV' && contest.state === senate.state);
const other = governor ?? senate;
const testParty: NightEvent['party'] = senate.cands.map(candidate => candidate.party).find((party): party is NonNullable<NightEvent['party']> => party === 'D' || party === 'R' || party === 'I') ?? 'D';
const oldParty: NightEvent['party'] = testParty === 'D' ? 'R' : 'D';
game.calls.set(president.id, { contestId: president.id, cand: 0, t: game.t, pctIn: 0.88, verdict: 'confirmed', points: 0 });
game.calls.set(other.id, { contestId: other.id, cand: 1, t: game.t, pctIn: 0.9, verdict: 'confirmed', points: 0 });
const kinds: (Omit<NightEvent, 'id' | 't'> & { marker: string })[] = [
  { kind: 'flip', contestId: senate.id, party: testParty, fromParty: oldParty, headline: 'DEMOCRATIC PICKUP', detail: 'A seat changed hands.', marker: 'ec-flip' },
  { kind: 'control', chamber: 'SEN', party: testParty, headline: 'REPUBLICANS WIN THE SENATE', detail: 'Control is projected.', marker: 'ec-control-title' },
  { kind: 'leadChange', contestId: senate.id, party: testParty, fromParty: oldParty, headline: 'LEAD CHANGE', detail: 'The leader switched.', marker: 'ec-leadChange' },
  { kind: 'upset', contestId: senate.id, party: testParty, fromParty: oldParty, headline: 'UPSET WATCH', detail: 'The incumbent is trailing.', marker: 'ec-upset' },
  { kind: 'splitTicket', contestIds: [president.id, other.id], headline: 'SPLIT TICKET', detail: 'The state split its vote.', marker: 'ec-split-halves' },
  { kind: 'voteDrop', contestId: senate.id, headline: 'VOTES COMING IN', detail: 'A large batch just arrived.', marker: 'ec-voteDrop' },
  { kind: 'milestone', headline: 'ALL POLLS ARE CLOSED', detail: 'Every region is now reporting.', marker: 'ec-milestone-body' },
];

let checks = 0;
for (const row of kinds) {
  const { marker, ...details } = row;
  const event: NightEvent = { id: `test-${row.kind}`, t: game.t, ...details, pctBefore: 0.2, pctAfter: 0.4, marginAfter: 1200 };
  const html = renderToStaticMarkup(<EventCard event={event} game={game} station={{ name: 'Harbor Eleven', color: '#0a6cff', accent: '#efdf17' }} onDone={() => {}}/>);
  assert.ok(html.includes(row.headline), `${row.kind} includes headline`); checks++;
  assert.ok(html.includes(row.detail), `${row.kind} includes detail`); checks++;
  assert.ok(html.includes(marker), `${row.kind} has its card marker`); checks++;
  if (row.kind === 'splitTicket') {
    assert.ok(html.includes(president.cands[0].name)); checks++;
    assert.ok(html.includes(other.cands[1].name)); checks++;
  }
}

const missing: NightEvent = { id: 'missing', t: game.t, kind: 'flip', contestId: 'not-a-contest', headline: 'MISSING RACE HEADLINE', detail: 'The fallback keeps this sentence.' };
const fallback = renderToStaticMarkup(<EventCard event={missing} game={game} station={{ name: 'Harbor Eleven', color: '#0a6cff' }} onDone={() => {}}/>);
assert.ok(fallback.includes(missing.headline)); checks++;
assert.ok(fallback.includes(missing.detail)); checks++;
assert.ok(fallback.includes('ec-fallback')); checks++;

console.log(`event cards tests passed (${checks} checks)`);
