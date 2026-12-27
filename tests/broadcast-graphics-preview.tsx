import { CycleGame } from '../src/sim/cycle-game';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { Contest } from '../src/sim/types';
import { BoardGraphic } from '../src/ui/BroadcastBoards';
import { EventCard } from '../src/ui/EventCards';
import { Balance } from '../src/ui/ObserverRundown';
import { Ticker } from '../src/ui/BroadcasterParts';
import { nextClosing } from '../src/ui/observer-rundown-slides';
import { boardData, boardOffered } from '../src/ui/broadcast-graphics';
import { BOARD_LABEL, type BoardKind, type NightEvent } from '../src/ui/broadcast-graphics-types';
// The same stylesheets, in the same order, as the app (src/main.tsx then App.tsx), or the pictures lie.
import '../src/ui/election-bulletins.css';
import '../src/ui/styles.css';
import '../src/ui/desk-theme.css';
import '../src/ui/dark-mode.css';
import '../src/ui/maps.css';
import '../src/ui/lab.css';
import '../src/ui/contingent.css';
import '../src/ui/tutorial.css';
import '../src/ui/broadcast.css';
import '../src/ui/chamber.css';
import '../src/ui/house-graphic.css';
import '../src/ui/presidential-totals.css';
import '../src/ui/call-graphic.css';
import '../src/ui/state-call-projection.css';
import '../src/ui/presidential-projection.css';
import '../src/ui/local-music.css';
import '../src/ui/desktop-updates.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-700.css';
import '../src/ui/studio-command.css';
import '../src/ui/bcr-studio-chrome.css';
import '../src/ui/bcr-studio-maps.css';
import '../src/ui/bcr-studio-chyrons.css';
import '../src/ui/bcr-studio-projections.css';
import '../src/ui/bcr-studio-delegates.css';
import '../src/ui/studio-boards-base.css';
import '../src/ui/studio-boards-primary.css';
import '../src/ui/studio-boards-calls.css';
import '../src/ui/studio-boards-projections.css';
import '../src/ui/onair-race.css';
import '../src/ui/onair-primary.css';
import '../src/ui/onair-cards.css';
import '../src/ui/onair-polish.css';
import '../src/ui/sc-menus-common.css';
import '../src/ui/sc-setup.css';
import '../src/ui/sc-lobby.css';
import '../src/ui/sc-rooms.css';
import '../src/ui/sc-settings.css';
import '../src/ui/sc-tutorial.css';
import '../src/ui/sc-dialogs.css';
import '../src/ui/bcr-shortcuts.css';
import '../src/ui/studio.css';
import '../src/ui/primary.css';
import '../src/ui/cycle.css';
import '../src/ui/primary-projection.css';
import '../src/ui/observer.css';
import '../src/ui/observer-opening.css';
import '../src/ui/house-call-projection.css';
import '../src/ui/broadcaster.css';
import '../src/ui/broadcast-boards.css';
import '../src/ui/event-cards.css';
import '../src/ui/bcr-graphics-library.css';
import '../src/ui/bcr-inbox.css';
import '../src/ui/bcr-prep-view.css';
import '../src/ui/bcr-poll-closings-panel.css';
import '../src/ui/broadcaster-finale.css';
import '../src/ui/broadcast-output.css';

const options = {
  seed: 'BCR-GRAPHICS-PREVIEW', network: 'Prairie Signal',
  modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst' as const, observer: {},
};
const station = { name: options.network, color: '#657648', accent: '#efdf17' };
const opening = new Game(generateScenario(options));
const game = new Game(generateScenario(options));
game.fastForward(173);

const senate = game.contests.find(c => c.kind === 'SEN' && c.state === 'GA')!;
const presidential = game.contests.find(c => c.kind === 'PRES' && c.state === senate.state)!;
const house = game.contests.find(c => c.kind === 'HOU' && c.state === 'CA')!;
const dem = (c: Contest) => c.cands.findIndex(candidate => candidate.party === 'D');
const rep = (c: Contest) => c.cands.findIndex(candidate => candidate.party === 'R');
function setReturns(c: Contest, d: number, r: number, pctIn: number) {
  c.votes = c.cands.map((_, i) => i === dem(c) ? d : i === rep(c) ? r : 0);
  c.total = d + r;
  c.pctIn = pctIn;
}
function setCall(c: Contest, party: 'D' | 'R') {
  game.calls.set(c.id, { contestId: c.id, cand: party === 'D' ? dem(c) : rep(c), t: game.t, pctIn: c.pctIn, verdict: 'confirmed', points: 0 });
}
setReturns(senate, 1_975_000, 2_075_000, .91);
senate.incumbentParty = 'D';
senate.open = false;
setCall(senate, 'R');
setReturns(presidential, 2_136_000, 2_033_000, .94);
setCall(presidential, 'D');
setReturns(house, 149_742, 147_915, .74);
game.calls.delete(house.id);
house.cands[dem(house)].name = 'Alexandria Santiago-Montgomery de la Cruz';

const year = game.scenario.env.year;
const boardKinds = (Object.keys(BOARD_LABEL) as BoardKind[]).filter(kind => boardOffered(kind, game));
const watched = [house.id, senate.id, presidential.id, ...game.contests.filter(c => c.kind === 'SEN').slice(3, 8).map(c => c.id)];
const events: Omit<NightEvent, 'id' | 't'>[] = [
  { kind: 'flip', contestId: senate.id, headline: 'REPUBLICAN PICKUP', detail: "Republicans take Georgia's Senate seat from the Democrats.", party: 'R', fromParty: 'D' },
  { kind: 'control', chamber: 'SEN', headline: 'REPUBLICANS WIN THE SENATE', detail: 'Republicans have secured enough seats to control the Senate.', party: 'R' },
  { kind: 'leadChange', contestId: house.id, headline: 'LEAD CHANGE', detail: `${house.cands[dem(house)].name} moves ahead in ${house.label}.`, party: 'D', fromParty: 'R' },
  { kind: 'upset', contestId: house.id, headline: 'UPSET WATCH', detail: `The Republican incumbent is trailing in ${house.label}.`, party: 'D', fromParty: 'R' },
  { kind: 'splitTicket', contestIds: [presidential.id, senate.id], headline: 'SPLIT TICKET', detail: 'Georgia goes Democratic for president and Republican for Senate.' },
  { kind: 'voteDrop', contestId: house.id, headline: 'VOTE DROP', detail: `New returns narrow the lead in ${house.label}.`, pctBefore: .57, pctAfter: .74, marginAfter: .6 },
  { kind: 'milestone', headline: 'HALF THE VOTE COUNTED', detail: 'At least half of the expected vote has been counted nationally.' },
];

function Stage({ height, children }: { height: number; children: ReactNode }) {
  const frame = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const element = frame.current!;
    const observer = new ResizeObserver(([{ contentRect }]) => setZoom(Math.min(1, contentRect.width / 1600)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <figure className="fixture-window" ref={frame}>
    <figcaption>1600 × {height}</figcaption>
    <div className="fixture-picture bcr-program-fit" style={{ zoom, visibility: zoom ? 'visible' : 'hidden' }}>
      <div className="observer-app bcr-frame" style={{ '--station': station.color } as CSSProperties}>
        <div className="fixture-stage observer-main bcr-stage" style={{ height, flex: 'none' }}>{children}</div>
        {height === 690 && <FixtureLowerThird />}
      </div>
    </div>
  </figure>;
}

function FixtureLowerThird() {
  const closing = nextClosing(game);
  return <>
    <section className="observer-rundown" aria-label="Election rundown">
      <div className="obr-slide"><Balance game={game} chamber="SEN" label="SENATE AT THIS HOUR" /></div>
      {closing && <div className="obr-clock"><b>POLL CLOSINGS</b><span><i>{closing.label}</i><em>{closing.mmss}</em></span></div>}
    </section>
    <Ticker game={game} station={station.name} headline={null} auto={false} lines={[{ id: 'split', text: 'Georgia splits its presidential and Senate calls' }]} />
  </>;
}

function Pair({ name, children }: { name: string; children: ReactNode | ((bars: boolean) => ReactNode) }) {
  return <section>
    <h2>{name}</h2>
    <div className="fixture-pair">{[900, 690].map(height => <Stage key={height} height={height}>{typeof children === 'function' ? children(height === 690) : children}</Stage>)}</div>
  </section>;
}

// A primary season a few counts in, so the delegate graphics have leaders and estimates to fit.
const season = CycleGame.start({ seed: 'BCR-DELEGATE-COUNT', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, modes: { pres: true, sen: false, hou: false }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10 }).primary;
const counted = Math.min(...season.contests.map(c => c.closeT)) + 600;
(season as unknown as { advance(t: number): void }).advance(counted);
season.t = counted;

function Preview() {
  const [theme, setTheme] = useState('dark');
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return <>
    <header><h1>Election-night graphics preview</h1><label>App theme <select value={theme} onChange={e => setTheme(e.target.value)}><option value="dark">Dark</option><option value="light">Light</option></select></label></header>
    {[...boardKinds.map(kind => ({ kind, empty: false })), ...(['asWeStand', 'pickups', 'watchlist', 'stateRoundup'] as const).map(kind => ({ kind, empty: true }))].map(({ kind, empty }) => {
      const source = empty ? opening : game;
      const board = boardData(kind, source, source, { contestId: kind === 'voteType' || kind === 'swingCounties' || kind === 'polls' ? presidential.id : source.contests.find(c => c.state === 'CA' && c.kind === 'PRES')?.id, state: 'CA', watchlist: empty ? [] : watched });
      return <Pair key={`${kind}:${empty}`} name={`${BOARD_LABEL[kind]}${empty ? ' before the first call' : ''}`}>
        {bars => <BoardGraphic board={board} station={station} year={year} bars={bars} />}
      </Pair>;
    })}
    {(['delegateCount', 'primaryNight'] as const).map(kind => <Pair key={kind} name={BOARD_LABEL[kind]}>
      {bars => <BoardGraphic board={boardData(kind, season, season)} station={station} year={year} bars={bars} />}
    </Pair>)}
    {events.map(event => <Pair key={event.kind} name={event.headline}>
      <EventCard event={{ ...event, id: event.kind, t: game.t }} game={game} station={station} holdMs={2_147_000_000} onDone={() => {}} />
    </Pair>)}
  </>;
}

createRoot(document.getElementById('root')!).render(<Preview />);
