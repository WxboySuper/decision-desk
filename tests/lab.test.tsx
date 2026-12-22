// Lab build helpers: the flag must be off outside the lab, and the telemetry panel must render its status text.
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { LAB_BUILD, LAB_GENERATION_VERSION, telemetryFileName } from '../src/ui/lab';
import { LabPanel } from '../src/ui/LabPanel';
import { pLabel } from '../src/ui/common';

let checks = 0;
function ok(condition: unknown, message: string) {
  checks++;
  if (!condition) throw new Error('FAILED: ' + message);
}

// A v4 decision score below 50% must display as is, not as the legacy 50% floor.
ok(pLabel(0.3) === '30%' && pLabel(0) === '0%' && pLabel(0.5) === '50%' && pLabel(0.97) === '97%', 'pLabel shows sub-50% decision scores');

ok(LAB_BUILD === false, 'the lab flag is off in tests and normal builds');
ok(LAB_GENERATION_VERSION === 4, 'the lab build generates version 4 nights');

const at = new Date(2026, 10, 12, 21, 5);
ok(telemetryFileName('AB12CD', true, at) === 'telemetry-AB12CD-complete-20261112-2105.json', 'complete export file name');
ok(telemetryFileName('a b/c', false, at) === 'telemetry-a_b_c-partial-20261112-2105.json', 'unsafe seed characters are replaced');
ok(telemetryFileName('', false, at).startsWith('telemetry-seed-partial-'), 'an empty seed gets a placeholder');

const game = new Game(generateScenario({
  seed: 'LABPANEL', modes: { pres: true, sen: false, hou: false }, network: 'Lab', assist: 'rookie', playMode: 'turn', turnMinutes: 10,
}));
const html = renderToStaticMarkup(<LabPanel game={game} />);
ok(html.includes('LAB BUILD'), 'panel shows the lab label');
ok(html.includes('Export partial (no reveal)'), 'an unfinished game offers the partial export only');
ok(!html.includes('Export telemetry (complete)'), 'no complete export before the game ends');
game.finishAll();
const done = renderToStaticMarkup(<LabPanel game={game} />);
ok(done.includes('Export telemetry (complete)') && done.includes('Game complete'), 'a finished game offers the complete export');

// Live board race list (lab prototype): renders rows for a game and honors the side prop.
{
  const { LiveSidebar } = await import('../src/ui/LiveSidebar');
  const { Ctx } = await import('../src/ui/store');
  const sidebarHtml = renderToStaticMarkup(
    <Ctx.Provider value={{ mp: null, game, selected: 'PRES-OH', select: () => {}, view: 'broadcast', setView: () => {}, openReport: () => {}, openSaves: () => {} }}>
      <LiveSidebar game={game} side="left" onSide={() => {}} />
    </Ctx.Provider>);
  ok(sidebarHtml.includes('live-sidebar side-left'), 'sidebar renders on the requested side');
  ok(sidebarHtml.includes('Ohio') && sidebarHtml.includes('President'), 'sidebar lists races by title');
  ok(sidebarHtml.includes('live-row sel'), 'the selected race is highlighted');
  ok(sidebarHtml.includes('Model confidence'), 'sidebar offers model-confidence sorting');
  ok(sidebarHtml.includes('Polls closed, uncalled'), 'sidebar offers a polls-closed and uncalled filter');
  ok(sidebarHtml.includes('value="live"'), 'the polls-closed and uncalled filter is an option');
}

{
  const { requestMapZoom, requestHouseDistrictZoom, getMapZoomRequest } = await import('../src/ui/live-zoom');
  ok(getMapZoomRequest() === null, 'no zoom request exists before the sidebar makes one');
  requestMapZoom('CA'); const first = getMapZoomRequest()!;
  requestMapZoom('CA'); const second = getMapZoomRequest()!;
  ok(first.state === 'CA' && second.n === first.n + 1, 'each sidebar click makes a new zoom request, even for the same state');
  ok(Date.now() - second.at < 1500, 'a fresh zoom request is timestamped for the one-shot window');
  requestHouseDistrictZoom('IN', 'HOU-IN-01'); const district = getMapZoomRequest()!;
  ok(district.state === 'IN' && district.districtId === 'HOU-IN-01' && district.n === second.n + 1, 'House sidebar request identifies its exact district');
  requestMapZoom('PA');
  ok(getMapZoomRequest()!.districtId === undefined, 'a later ordinary state request does not carry an old House district');
}
// Race marks and timestamped notes: store behavior, telemetry events, and the rendered panel.
{
  const { addNote, deleteNote, hasMark, markCount, readRaceNotes, toggleMark } = await import('../src/ui/race-notes');
  const { setActiveRecorder } = await import('../src/ui/lab-telemetry');
  const { TelemetryRecorder } = await import('../src/sim/telemetry');
  const { RaceNotes } = await import('../src/ui/RaceNotes');
  const notesGame = new Game(generateScenario({
    seed: 'NOTES1', modes: { pres: true, sen: false, hou: false }, network: 'Lab', assist: 'rookie', playMode: 'live', generationVersion: 4,
  }));
  const recorder = new TelemetryRecorder(notesGame, { buildLabel: 'test' });
  recorder.attach();
  setActiveRecorder(recorder);
  const race = notesGame.contests.find(c => c.id === 'PRES-OH')!;
  notesGame.jumpTo(race.closeT + 60);
  toggleMark(notesGame, race, 'almost');
  toggleMark(notesGame, race, 'long');
  let state = readRaceNotes('NOTES1');
  toggleMark(notesGame, race, 'close');
  state = readRaceNotes('NOTES1');
  ok(hasMark(state, race.id, 'close') && markCount(state, race.id) === 3, 'the close race mark is a separate mark');
  toggleMark(notesGame, race, 'close');
  state = readRaceNotes('NOTES1');
  ok(hasMark(state, race.id, 'almost') && hasMark(state, race.id, 'long') && markCount(state, race.id) === 2, 'a race can carry several marks at once');
  toggleMark(notesGame, race, 'long');
  state = readRaceNotes('NOTES1');
  ok(!hasMark(state, race.id, 'long') && hasMark(state, race.id, 'almost'), 'a mark can be removed on its own');
  ok(addNote(notesGame, race, '   ') === null, 'blank notes are ignored');
  const note = addNote(notesGame, race, 'Waiting on Hamilton County')!;
  ok(note.t === notesGame.t && note.contestId === race.id && note.text === 'Waiting on Hamilton County', 'a note records the in-game time and race');
  const rawConfidence = race.model ? race.model.callConfidence ?? race.model.p : null;
  ok(note.confidence !== null && rawConfidence !== null && Math.abs(note.confidence - rawConfidence) < 0.00006, 'a note records the model confidence at that moment');
  const markHtml = renderToStaticMarkup(<RaceNotes game={notesGame} c={race} />);
  ok(markHtml.includes('Waiting on Hamilton County') && markHtml.includes('Almost ready') && markHtml.includes('Long haul') && markHtml.includes('Close race'), 'the panel shows marks and notes');
  const ui = recorder.toJSON().events.filter(e => e.kind === 'ui');
  ok(ui.filter(e => e.name === 'mark').length === 5, 'every mark change is recorded in telemetry');
  const noteEvent = ui.find(e => e.name === 'note');
  ok(!!noteEvent && (noteEvent.data as { text?: string }).text === 'Waiting on Hamilton County' && noteEvent.t === notesGame.t, 'a note event carries its text at the in-game time');
  ok(typeof (noteEvent!.data as { pctIn?: number }).pctIn === 'number' && 'confidence' in (noteEvent!.data as object), 'a note event carries counted share and model confidence');
  deleteNote(notesGame, note.id);
  ok(readRaceNotes('NOTES1').notes.length === 0 && recorder.toJSON().events.some(e => e.kind === 'ui' && e.name === 'note-delete'), 'deleting a note is recorded');
  setActiveRecorder(null);
  recorder.detach();
}
// New Votes badge (turn mode only): shown all turn for races that got votes, bold until looked at, reset by the next turn.
{
  const { hasNewVotes, isUnread, markSeen, currentTurn } = await import('../src/ui/race-seen');
  const turnGame = new Game(generateScenario({
    seed: 'SEEN1', modes: { pres: true, sen: false, hou: false }, network: 'Lab', assist: 'rookie', playMode: 'turn', turnMinutes: 10, generationVersion: 4,
  }));
  const empty = new Map<string, number>();
  ok(turnGame.contests.every(c => !hasNewVotes(turnGame, c)), 'no badge before the first turn has ended');
  let guard = 0;
  while (guard++ < 400 && !turnGame.contests.some(c => c.total > 0)) turnGame.endTurn();
  const flagged = turnGame.contests.filter(c => hasNewVotes(turnGame, c));
  ok(flagged.length > 0 && flagged.every(c => c.total > 0), 'races that got votes this turn are flagged');
  const report = turnGame.lastTurn!;
  ok(flagged.every(c => (c.drops ?? []).some(d => d.t > report.fromT && d.t <= report.toT)), 'every flagged race had a batch inside the turn window');
  const target = flagged[0];
  ok(isUnread(turnGame, target, empty), 'a flagged race you have not looked at is unread (bold)');
  markSeen(turnGame, target);
  const readMap = new Map<string, number>([[target.id, currentTurn(turnGame)]]);
  ok(hasNewVotes(turnGame, target) && !isUnread(turnGame, target, readMap), 'looking at it makes it read but keeps the badge all turn');
  // End the turn: the window moves on, so badges are recomputed from the new turn only.
  turnGame.endTurn();
  const next = turnGame.lastTurn!;
  ok(next.turn === report.turn + 1, 'ending the turn advances the badge window');
  ok(turnGame.contests.every(c => hasNewVotes(turnGame, c) === (c.total > 0 && (c.drops ?? []).some(d => d.t > next.fromT && d.t <= next.toT))), 'after the turn ends, badges reflect only the new turn');
  const stillRead = turnGame.contests.filter(c => hasNewVotes(turnGame, c) && readMap.get(c.id) === currentTurn(turnGame));
  ok(stillRead.length === 0, 'last turn reading never carries over; new turn starts unread');
  const liveGame = new Game(generateScenario({
    seed: 'SEEN2', modes: { pres: true, sen: false, hou: false }, network: 'Lab', assist: 'rookie', playMode: 'live', generationVersion: 4,
  }));
  liveGame.jumpTo(liveGame.contests[0].closeT + 120);
  ok(liveGame.contests.every(c => !hasNewVotes(liveGame, c)), 'live games never show the New Votes badge');
}
console.log(`Lab build tests passed (${checks} checks).`);
