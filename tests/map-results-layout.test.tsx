import type { ComponentProps, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';
import { Broadcast } from '../src/ui/Broadcast';
import { PresidentialTotals } from '../src/ui/PresidentialTotals';
import { TOO_CLOSE_COLOR } from '../src/ui/common';
import { preloadGeo } from '../src/ui/GeoMap';
import { Ctx, type View } from '../src/ui/store';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};
const game = new Game(generateScenario({ seed: 'MAP-RESULTS-LAYOUT', network: 'Map Test Desk', assist: 'rookie', playMode: 'turn', modes: { pres: true, sen: true, hou: true, gov: true } }));
function render(node: ReactNode, selected: string | null = null, view: View = 'broadcast') {
  return renderToStaticMarkup(<Ctx.Provider value={{ game, selected, select: noop, view, setView: noop, openReport: noop, openSaves: noop, mp: null }}>{node}</Ctx.Provider>);
}
function board(selected: string | null = null, props: Omit<ComponentProps<typeof Broadcast>, 'game'> = {}, view: View = 'broadcast') {
  return render(<Broadcast game={game} {...props}/>, selected, view);
}
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const candidateCards = (html: string) => [...html.matchAll(/<article\b[^>]*class="[^"]*\bmr-candidate\b[^"]*"[^>]*>[\s\S]*?<\/article>/g)].map(match => match[0]);
const stateGroup = (html: string, state: string) => html.match(new RegExp(`<g[^>]*data-state="${state}"[\\s\\S]*?<\\/g>`))?.[0] ?? '';
function returns(race: Contest) {
  game.t = Math.max(game.t, race.closeT + 15);
  if (race.cands.length === 2) race.cands.push({ name: 'Morgan Example', last: 'Example', party: 'I' });
  race.votes = race.cands.map((_, index) => index === 0 ? 653_210 : index === 1 ? 321_090 : index === 2 ? 25_700 : 0);
  race.total = 1_000_000;
  race.pctIn = .432;
  race.unitsDone = 0;
  race.model = { a: 0, b: 1, winner: 0, p: .8, projMargin: 332_120, projTotal: 2_314_815, sd: 200_000, remaining: 1_314_815, needs: .62 };
}

await preloadGeo();
const national = board();
ok(national.includes('bc-map-results') && national.includes('mr-scoreboard'), 'regular presidential overview uses the large-map layout and candidate scoreboard');
ok(candidateCards(national).length === 2, 'national map retains both major-party nominees');
ok(national.includes('data-state="PA"') && national.includes('Arrow up to zoom'), 'new overview keeps the interactive state map and keyboard zoom guidance');
ok(!national.includes('class="bc-results"'), 'regular overview no longer renders the old results panel');
const fullscreen = board(null, { clean: true });
ok(fullscreen.includes('bc-clean') && fullscreen.includes('bc-map-results'), 'fullscreen regular board uses the new layout rather than the projection layout');

for (const kind of ['PRES', 'SEN', 'HOU', 'GOV'] as const) {
  const race = game.contests.find(contest => contest.kind === kind)!;
  returns(race);
  const selected = board(race.id);
  if (kind === 'HOU') {
    ok(selected.includes('house-graphic') && selected.includes('house-district-view'), 'HOU: selected race uses the shared district view');
    ok(selected.includes('Analyze &amp; call') && !selected.includes('mr-scoreboard'), 'HOU: the shared district view keeps race desk analysis without a duplicate candidate card');
    const projection = board(race.id, { clean: true, projection: true });
    ok(projection.includes('house-district-view') && !projection.includes('Analyze &amp; call'), 'HOU: projection landing uses the shared district view without desk controls');
    continue;
  }
  ok(selected.includes('bc-map-results'), `${kind}: selected race uses the regular map layout`);
  const cards = candidateCards(selected);
  ok(cards.length === race.cands.length, `${kind}: selected scoreboard retains every candidate’s results`);
  for (const index of race.cands.map((_, index) => index)) {
    const card = cards.find(value => text(value).toLowerCase().includes(race.cands[index].last.toLowerCase())) ?? '';
    ok(!!card, `${kind}: current candidate ${index + 1} is represented in the scoreboard`);
    ok(text(card).includes(race.votes[index].toLocaleString('en-US')), `${kind}: candidate ${index + 1} shows their actual reported votes`);
    ok(text(card).replace(/\s/g, '').includes(`${(race.votes[index] / race.total * 100).toFixed(1)}%`), `${kind}: candidate ${index + 1} percentage uses all votes, including other candidates`);
  }
  ok(text(selected).replace(/\s/g, '').includes('43.2%'), `${kind}: reported progress comes from the selected race`);
  ok(selected.includes('TOO EARLY TO CALL'), `${kind}: changing the layout preserves the current desk status`);

  race.model!.p = .999;
  const confident = board(race.id);
  ok(confident.includes('TOO EARLY TO CALL') && !confident.includes('AWAITING YOUR CALL'), `${kind}: model readiness does not replace the uncalled on-air designation`);
  ok(!game.tooCloseCalls.has(race.id), `${kind}: changing the label does not invent a desk decision`);
  ok(game.projectTooClose(race.id).ok, `${kind}: the desk can explicitly designate an unresolved race too close`);
  ok(board(race.id).includes('TOO CLOSE TO CALL'), `${kind}: a recorded too-close decision takes priority over model readiness`);
  game.tooCloseCalls.delete(race.id);
  race.model!.p = .8;

  const projection = board(race.id, { clean: true, projection: true });
  ok(projection.includes('bc-map-results') && !projection.includes('class="bc-results"'), `${kind}: projection landing results use the shared redesigned layout`);
  ok(candidateCards(projection).length === race.cands.length && projection.includes('mr-scoreboard'), `${kind}: projection landing retains all candidate results`);
}

const presidentialDistrict = game.contests.find(contest => contest.kind === 'PRES_CD')!;
returns(presidentialDistrict);
presidentialDistrict.model!.p = .999;
ok(board(presidentialDistrict.id).includes('TOO EARLY TO CALL') && !board(presidentialDistrict.id).includes('AWAITING YOUR CALL'), 'presidential districts also keep the too-early designation when the model is ready');
ok(game.projectTooClose(presidentialDistrict.id).ok && board(presidentialDistrict.id).includes('TOO CLOSE TO CALL'), 'presidential districts display recorded too-close projections');
game.tooCloseCalls.delete(presidentialDistrict.id);

const presidential = game.contests.find(contest => contest.kind === 'PRES')!;
returns(presidential);
const before = board(presidential.id);
presidential.votes[0] = 520_000;
presidential.votes[1] = 454_300;
const updated = board(presidential.id);
ok(text(before).includes('653,210') && !text(updated).includes('653,210'), 'new returns replace earlier scoreboard values');
ok(text(updated).includes('520,000') && text(updated).replace(/\s/g, '').includes('52.0%'), 'scoreboard reflects the same current vote totals and percentages');

presidential.votes[0] = 500_250;
presidential.votes[1] = 499_750;
presidential.votes.fill(0, 2);
presidential.model!.p = .6;
ok(!board(presidential.id).includes('TOO CLOSE TO CALL'), 'a close margin alone does not record a too-close projection');
ok(game.projectTooClose(presidential.id).ok, 'fixture records an explicit too-close projection');
const close = board(presidential.id);
ok(close.includes('TOO CLOSE TO CALL'), 'selected scoreboard identifies the recorded too-close projection');
const yellow = stateGroup(close, presidential.state);
ok(yellow.includes(`fill="${TOO_CLOSE_COLOR}"`), 'regular map retains yellow fill for a too-close state');
ok(/<path[^>]*stroke="#fff"/.test(yellow), 'yellow state retains white geographic borders');
const selection = close.match(new RegExp(`<g[^>]*data-highlight-state="${presidential.state}"[\\s\\S]*?<\\/g>`))?.[0] ?? '';
ok(selection.includes('stroke="#fff"'), 'selected yellow state also retains a white outline');

ok(game.call(presidential.id, 1).ok, 'fixture records a winner call');
const called = board(presidential.id);
ok(called.includes('PROJECTED WINNER') && !called.includes('TOO CLOSE TO CALL'), 'a winner projection supersedes the earlier too-close status');
ok(!stateGroup(called, presidential.state).includes(`fill="${TOO_CLOSE_COLOR}"`), 'winner call supersedes the yellow map fill');
const nationalCalled = candidateCards(board()).find(card => text(card).toLowerCase().includes(presidential.cands[1].last.toLowerCase())) ?? '';
ok(new RegExp(`>\\s*${presidential.ev}\\s*<`).test(nationalCalled), 'national scoreboard credits the called state’s actual electoral votes to its nominee');
const ownProjection = board(presidential.id, { clean: true, projection: true });
ok(ownProjection.includes('PROJECTED WINNER') && ownProjection.includes('bc-map-results'), 'winner landing screen uses the new layout with its projection status');
const publicCall = board(presidential.id, { clean: true, displayCall: { candidateIndex: 0, network: 'Another Desk' } });
ok(publicCall.includes('bc-map-results') && !publicCall.includes('class="bc-results"'), 'public multiplayer calls use the redesigned results even without the projection flag');
ok(publicCall.includes('Another Desk projects'), 'public call artwork retains the calling network attribution');

for (const view of ['senate', 'house'] as const) {
  const chamber = board(null, {}, view);
  if (view === 'house') {
    ok(chamber.includes('house-graphic') && chamber.includes('aria-pressed="true">Map'), 'house: the shared House graphic opens on Map');
    ok(chamber.includes('Semicircle') && chamber.includes('Tiles'), 'house: national House graphic offers semicircle and tiles views');
  } else {
    ok(chamber.includes('chamber-map-surface') && !chamber.includes('chamber-arch') && !chamber.includes('bc-map-results'), `${view}: the chamber board opens on the map`);
    ok(chamber.includes('chamber-totals'), `${view}: existing chamber totals remain present`);
  }
}
const totals = render(<PresidentialTotals game={game}/>);
ok(totals.includes('pres-totals-scoreboard') && totals.includes('ROAD TO 270'), 'presidential totals alternate retains its dedicated scoreboard');
ok(!totals.includes('mr-scoreboard') && !totals.includes('bc-map-results'), 'regular map layout does not replace the presidential totals alternate');

console.log(`Map results layout checks passed (${checks} assertions).`);
