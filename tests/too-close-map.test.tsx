import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { TOO_CLOSE_CALL, type Contest, type SetupOptions } from '../src/sim/types';
import { activeTooClose, tileStyle, TOO_CLOSE_COLOR } from '../src/ui/common';
import { GeoMap, mapEntryFill, mapTipLines, preloadGeo } from '../src/ui/GeoMap';
import { StateMap } from '../src/ui/StateMap';
import { Ctx, type MpCtx, type UiCtx } from '../src/ui/store';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
function equal(actual: unknown, expected: unknown, message: string) { checks++; if (!Object.is(actual, expected)) throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`); }
const setup: SetupOptions = { seed: 'TOO-CLOSE-MAP', network: 'My desk', assist: 'rookie', playMode: 'turn', humanRivals: ['Other desk'], modes: { pres: true, sen: true, hou: false, gov: true } };
const game = new Game(generateScenario(setup));
const noop = () => {};
function evidence(c: Contest) {
  game.t = Math.max(game.t, c.closeT + 1);
  c.votes = c.cands.map((_, i) => i === 0 ? 50_250 : i === 1 ? 49_750 : 0);
  c.total = 100_000; c.pctIn = .5; c.unitsDone = 0;
  c.model = { a: 0, b: 1, winner: 0, p: .6, projMargin: 500, projTotal: 200_000, sd: 20_000, remaining: 100_000, needs: .51 };
}
const context = (selected: string | null, source = game, mp: MpCtx | null = null): UiCtx => ({ game: source, mp, selected, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop });
const stateFill = (c: Contest, source = game) => mapEntryFill({ c, u: null }, source, 'results', false, true);
const tileMarkup = (kind: 'PRES' | 'SEN' | 'GOV', source = game, mp: MpCtx | null = null) => renderToStaticMarkup(<Ctx.Provider value={context(null, source, mp)}><StateMap game={source} kind={kind}/></Ctx.Provider>);
const buttonForState = (html: string, state: string) => [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(match => match[0]).find(button => button.includes(`<b>${state}</b>`)) ?? '';
await preloadGeo();

for (const kind of ['PRES', 'SEN', 'GOV'] as const) {
  const race = game.contests.find(contest => contest.kind === kind)!;
  evidence(race);
  const baseline = stateFill(race);
  const history = mapEntryFill({ c: race, u: null }, game, 'prior', false, true);
  const swing = mapEntryFill({ c: race, u: null }, game, 'swing', false, true);
  const unit = { ...race.units[0], rep: [...race.votes], total: race.total, expected: 200_000, done: 1 };
  const county = mapEntryFill({ c: race, u: unit }, game, 'results', false, true);
  ok(!activeTooClose(game, race) && baseline !== TOO_CLOSE_COLOR, `${kind}: close votes and low confidence alone do not color the map yellow`);
  ok(game.call(race.id, TOO_CLOSE_CALL).ok, `${kind}: the player can explicitly project too close to call`);
  equal(stateFill(race), TOO_CLOSE_COLOR, `${kind}: recorded projection colors the geographic state yellow`);
  equal(tileStyle(game, race).background, TOO_CLOSE_COLOR, `${kind}: state tiles agree with the geographic map`);
  ok(!['#fff', '#ffffff', 'white', 'var(--fg)'].includes(String(tileStyle(game, race).color)), `${kind}: yellow tiles use explicit dark text`);
  ok(mapTipLines({ c: race, u: null }, game).some(line => /too close to call/i.test(line)), `${kind}: state tooltip explains the yellow status`);
  equal(mapEntryFill({ c: race, u: null }, game, 'results', false, true, true), baseline, `${kind}: reported-only view retains the actual vote leader`);
  equal(mapEntryFill({ c: race, u: null }, game, 'prior', false, true), history, `${kind}: historical results are not recolored`);
  equal(mapEntryFill({ c: race, u: null }, game, 'swing', false, true), swing, `${kind}: swing colors are not recolored`);
  equal(mapEntryFill({ c: race, u: unit }, game, 'results', false, true), county, `${kind}: county returns remain independent of statewide designation`);
  ok(!mapTipLines({ c: race, u: unit }, game).some(line => /too close to call/i.test(line)), `${kind}: county tooltip does not imply a county projection`);

  const geo = renderToStaticMarkup(<Ctx.Provider value={context(race.id)}><GeoMap game={game} kind={kind}/></Ctx.Provider>);
  const stateGroup = geo.match(new RegExp(`<g[^>]*data-state="${race.state}"[\\s\\S]*?<\\/g>`))?.[0] ?? '';
  ok(stateGroup.includes(`fill="${TOO_CLOSE_COLOR}"`), `${kind}: rendered geographic state actually receives the yellow fill`);
  ok(/<path[^>]*stroke="#fff"/.test(stateGroup), `${kind}: yellow states retain their white geographic borders`);
  const selection = geo.match(new RegExp(`<g[^>]*data-highlight-state="${race.state}"[\\s\\S]*?<\\/g>`))?.[0] ?? '';
  ok(selection.includes('stroke="#fff"'), `${kind}: a selected yellow state also uses a white outline`);
  ok(!selection.includes('stroke="#171b20"'), `${kind}: selection does not add a dark outline around a yellow state`);
  const tile = buttonForState(tileMarkup(kind), race.state);
  ok(tile.includes('data-desk-status="too-close"') && tile.includes(`background:${TOO_CLOSE_COLOR}`), `${kind}: rendered state tile has the correct status and fill`);
  ok(/title="[^"]*too close to call/i.test(tile), `${kind}: rendered state tile labels its status`);

  const restored = Game.restore(generateScenario(setup), JSON.parse(JSON.stringify(game.snapshot())));
  equal(stateFill(restored.byId.get(race.id)!, restored), TOO_CLOSE_COLOR, `${kind}: saved projections remain yellow after restoring`);
  const time = game.t;
  game.t = race.closeT - 1;
  equal(activeTooClose(game, race), false, `${kind}: a stored record cannot show before polls close`);
  game.t = time;
  race.unitsDone = race.units.length; race.pctIn = 1;
  equal(activeTooClose(game, race), false, `${kind}: completed counts no longer show an unresolved status`);
  ok(stateFill(race) !== TOO_CLOSE_COLOR, `${kind}: complete counts stop displaying yellow`);
  race.unitsDone = 0; race.pctIn = .5;
  ok(game.call(race.id, 0).ok, `${kind}: a subsequent winner call is allowed`);
  ok(!activeTooClose(game, race) && stateFill(race) !== TOO_CLOSE_COLOR, `${kind}: winner projection supersedes status history`);
  ok(tileStyle(game, race).background !== TOO_CLOSE_COLOR, `${kind}: winner projection also replaces yellow tiles`);
  game.retract(race.id);
  equal(stateFill(race), TOO_CLOSE_COLOR, `${kind}: retracting an unfinished winner call restores the still-recorded status`);
}

const publicRace = game.contests.find(contest => contest.kind === 'PRES' && !game.tooCloseCalls.has(contest.id))!;
evidence(publicRace);
const staged = new Map([[publicRace.id, TOO_CLOSE_CALL]]);
const mp: MpCtx = { tooCloseProjections: true, you: 'me', code: 'TEST', players: [], staged, stage: noop, unstage: noop, locked: false, lockIn: noop, readyForNextVote: noop, waitingFor: [], submitted: [], skipVotes: [], skipCalledVotes: [], turn: 1, graceUntil: null, deadline: null, connected: true, leave: noop };
const pendingTile = buttonForState(tileMarkup('PRES', game, mp), publicRace.state);
ok(!pendingTile.includes('data-desk-status="too-close"') && !pendingTile.includes(`background:${TOO_CLOSE_COLOR}`), 'a staged multiplayer decision does not leak onto public map tiles');
equal(activeTooClose(game, publicRace), false, 'queued multiplayer choices are separate from recorded decisions');
game.applyRemoteCalls(0, [{ contestId: publicRace.id, cand: TOO_CLOSE_CALL }]);
equal(stateFill(publicRace), TOO_CLOSE_COLOR, 'a revealed remote desk projection colors the state yellow');
game.applyRemoteCalls(0, [{ contestId: publicRace.id, cand: 1 }]);
ok(!activeTooClose(game, publicRace) && stateFill(publicRace) !== TOO_CLOSE_COLOR, 'a network winner projection supersedes that network’s earlier status');
const ai = game.scenario.rivals.findIndex(rival => !rival.human);
ok(ai >= 0, 'scenario includes a model-controlled decision desk');
game.rivalTooCloseCalls[ai].set(publicRace.id, { contestId: publicRace.id, t: game.t, pctIn: publicRace.pctIn, total: publicRace.total, votes: [...publicRace.votes] });
equal(stateFill(publicRace), TOO_CLOSE_COLOR, 'a recorded model-network status has the same yellow meaning as the race header');
ok(game.call(publicRace.id, 0).ok, 'local desk can project its own winner despite another desk’s unresolved status');
ok(stateFill(publicRace) !== TOO_CLOSE_COLOR && !activeTooClose(game, publicRace), 'own winner call takes priority over another network’s too-close status');

// Exercise the actual automatic paths with generated ballots and model updates.
// Neither case seeds a status record or submits a player projection.
for (const playMode of ['turn', 'live'] as const) {
  const automatic = new Game(generateScenario({ ...setup, seed: 'EXPLICIT-CLOSE-DESK', playMode, turnMinutes: 5, modes: { pres: false, sen: false, hou: false, gov: true } }));
  automatic.setSpeed(5); // One real second advances five in-game minutes.
  let projected: Contest | undefined;
  let reportedByTurn = false;
  for (let step = 0; step < 140 && !projected; step++) {
    const report = playMode === 'turn' ? automatic.endTurn() : null;
    if (playMode === 'live') { automatic.setPlaying(true); automatic.tick(1); }
    projected = automatic.contests.find(contest => contest.unitsDone < contest.units.length && automatic.rivalTooCloseCalls.some((records, index) => !automatic.scenario.rivals[index].human && records.has(contest.id) && !contest.rivalCalls[index]));
    if (projected) reportedByTurn = !!report?.rivalTooClose?.some(item => item.contestId === projected!.id);
  }
  ok(projected, `${playMode}: ordinary counting automatically produces a model-network too-close projection`);
  if (!projected) throw new Error('Automatic projection fixture did not produce a race');
  equal(automatic.calls.size, 0, `${playMode}: automatic map status does not require a player winner call`);
  equal(automatic.tooCloseCalls.size, 0, `${playMode}: automatic model statuses do not submit a projection for the human desk`);
  equal(automatic.rivalTooCloseCalls[0].size, 0, `${playMode}: automatic decisions do not act for a human multiplayer opponent`);
  equal(stateFill(projected, automatic), TOO_CLOSE_COLOR, `${playMode}: actual automatic model projection colors the geographic map yellow`);
  equal(tileStyle(automatic, projected).background, TOO_CLOSE_COLOR, `${playMode}: actual automatic model projection colors state tiles yellow`);
  ok(mapTipLines({ c: projected, u: null }, automatic).some(line => /too close to call/i.test(line)), `${playMode}: automatic yellow state explains its status in the map tooltip`);
  if (playMode === 'turn') ok(reportedByTurn, 'automatic turn projection is included in the completed turn recap');
}

const district = game.contests.find(contest => contest.kind === 'PRES_CD')!;
evidence(district);
ok(game.call(district.id, TOO_CLOSE_CALL).ok, 'a presidential electoral district can receive a too-close designation');
const districtButton = [...tileMarkup('PRES').matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(match => match[0]).find(button => button.includes(`title="${district.title}`)) ?? '';
ok(districtButton.includes('data-desk-status="too-close"') && districtButton.includes(`background:${TOO_CLOSE_COLOR}`), 'Maine/Nebraska electoral district chips display their own yellow status');

const primary = new Game(generateScenario({ ...setup, primary: { version: 1, party: 'D', candidates: ['Alex Morgan', 'Jordan Ellis', 'Taylor Brooks'] } }));
const primaryRace = primary.contests[0];
primary.t = primaryRace.closeT + 1;
primaryRace.total = 100; primaryRace.votes = primaryRace.cands.map((_, i) => i === 0 ? 51 : i === 1 ? 49 : 0); primaryRace.pctIn = .5;
primary.tooCloseCalls.set(primaryRace.id, { contestId: primaryRace.id, t: primary.t, total: 100, pctIn: .5, votes: [...primaryRace.votes] });
ok(!activeTooClose(primary, primaryRace) && stateFill(primaryRace, primary) !== TOO_CLOSE_COLOR, 'primary contender colors are never replaced by a general-election status');
console.log(`Too-close map checks passed (${checks} assertions).`);
