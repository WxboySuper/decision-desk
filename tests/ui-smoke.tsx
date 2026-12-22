import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Ctx } from '../src/ui/store';
import { Overview } from '../src/ui/Overview';
import { StateMap } from '../src/ui/StateMap';
import { GeoMap } from '../src/ui/GeoMap';
import { preloadGeo } from '../src/ui/GeoMap';
import { HouseGrid } from '../src/ui/HouseGrid';
import { RaceBoard } from '../src/ui/RaceBoard';
import { RaceDetail } from '../src/ui/RaceDetail';
import { Scoreboard } from '../src/ui/Scoreboard';
import { Wire } from '../src/ui/Wire';
import { TopBar } from '../src/ui/TopBar';
import { Report } from '../src/ui/Report';
import { Setup } from '../src/ui/Setup';
import { HowToPlay, PracticeCoach } from '../src/ui/Tutorial';
import { TurnReportModal } from '../src/ui/TurnReport';
import { SavesDialog } from '../src/ui/SavesDialog';
import { makeRecord } from '../src/ui/saves';

const noop = () => {};
await preloadGeo();
let warns = 0;
function check(name: string, el: any, ctx: any) {
  const html = renderToStaticMarkup(<Ctx.Provider value={ctx}>{el}</Ctx.Provider>);
  if (html.includes('NaN') || html.includes('undefined')) { warns++; console.log('WARN', name, html.includes('NaN') ? 'NaN' : 'undefined'); }
  return html;
}
check('Setup', <Setup onStart={noop} busy={false} friends={{ onHost: noop, onJoin: noop }} onLoad={noop} onTutorial={noop} />, {});
check('HowToPlay', <HowToPlay onClose={noop} onPractice={noop} />, {});

for (const playMode of ['live', 'turn'] as const) {
  for (const assist of ['rookie', 'veteran'] as const) {
    const g = new Game(generateScenario({ seed: 'SMOKE' + assist + playMode, playMode, turnMinutes: 2, modes: { pres: true, sen: true, hou: true }, network: 'T', assist }));
    for (const stage of [0, 1, 2]) {
      if (stage > 0) {
        if (playMode === 'turn') for (let i = 0; i < 150; i++) g.endTurn();
        else { g.setSpeed(5); let guard = 0; const target = stage * 400; while (g.t < target && guard++ < 20000) { if (!g.playing) g.setPlaying(true); g.tick(0.5); } g.setPlaying(false); }
        const first = g.contests.find((c) => c.kind === 'PRES' && g.t >= c.closeT)!;
        g.call(first.id, 0);
      }
      const sel = g.contests.find((c) => c.kind === 'PRES' && c.total > 0) ?? g.contests[0];
      const ctx = { game: g, selected: sel.id, select: noop, view: 'overview' as const, setView: noop, openReport: noop, openSaves: noop, openHelp: noop, mp: null };
      const parts: [string, any][] = [
        ['Overview', <Overview game={g} />], ['Tiles', <StateMap game={g} kind="PRES" />], ['TilesClosed', <StateMap game={g} kind="SEN" closedOnly />],
        ['House', <HouseGrid game={g} />], ['Board', <RaceBoard game={g} />], ['Score', <Scoreboard game={g} />], ['Wire', <Wire game={g} />],
        ['Top', <TopBar game={g} onNew={noop} />], ['Report', <Report game={g} onClose={noop} onNew={noop} />],
      ];
      for (const layer of ['results', 'swing', 'prior'] as const) {
        parts.push(['Geo ' + layer, <GeoMap game={g} kind="PRES" layer={layer} />]);
        parts.push(['GeoStates ' + layer, <GeoMap game={g} kind="PRES" layer={layer} detail="state" />]);
        parts.push(['GeoStatesSen ' + layer + ' closed', <GeoMap game={g} kind="SEN" layer={layer} detail="state" closedOnly />]);
        parts.push(['GeoSen ' + layer + ' closed', <GeoMap game={g} kind="SEN" layer={layer} closedOnly />]);
      }
      for (const id of [sel.id, g.contests.find((c) => c.kind === 'HOU')!.id, g.contests.find((c) => c.kind === 'SEN')!.id]) parts.push(['Detail ' + id, <RaceDetail game={g} id={id} />]);
      if (playMode === 'turn' && g.lastTurn) parts.push(['TurnReport', <TurnReportModal game={g} watermark={0} onContinue={noop} />]);
      parts.push(['Coach', <PracticeCoach game={g} onExit={noop} />]);
      parts.push(['Saves', <SavesDialog game={g} onLoad={noop} onClose={noop} />]);
      parts.push(['SavesStart', <SavesDialog game={null} onLoad={noop} onClose={noop} />]);
      for (const [n, el] of parts) check(`${playMode}/${assist}/stage${stage}/${n}`, el, ctx);
    }
    // save -> JSON -> restore round trip
    {
      const rec = makeRecord(g, 't');
      const back = JSON.parse(JSON.stringify(rec));
      const g2 = Game.restore(generateScenario(back.setup), back.snapshot);
      const same = g.contests.every((c, i) => JSON.stringify(c.votes) === JSON.stringify(g2.contests[i].votes)) && g.t === g2.t && g.calls.size === g2.calls.size && g.turn === g2.turn;
      if (!same) { warns++; console.log('WARN restore mismatch', playMode, assist); }
      console.log('  save roundtrip ok:', same, (JSON.stringify(rec).length / 1e6).toFixed(2) + 'MB');
    }
    const geoHtml = renderToStaticMarkup(<Ctx.Provider value={{ game: g, selected: null, select: noop, view: 'overview', setView: noop, openReport: noop, openSaves: noop, openHelp: noop, mp: null }}><GeoMap game={g} kind="PRES" /></Ctx.Provider>);
    console.log(playMode, assist, 'ok | turn', g.turn, 't', g.t, '| map paths', (geoHtml.match(/<path/g) || []).length, '| svg bytes', geoHtml.length);
  }
}
console.log('warnings:', warns);
