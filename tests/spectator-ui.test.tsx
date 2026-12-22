import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { RaceDetail } from '../src/ui/RaceDetail';
import { TopBar } from '../src/ui/TopBar';
import { Ctx, type MpCtx } from '../src/ui/store';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'SPEC-UI-1', network: 'Room ABCD', modes: { pres: true, sen: true, hou: false }, assist: 'analyst', playMode: 'turn', turnMinutes: 5, humanRivals: ['Alpha News', 'Beta Desk'] }));
const race = game.contests.find(c => c.kind === 'SEN')!;
const mp = (spectating: boolean): MpCtx => ({
  spectating, you: 'me', code: 'ABCD', players: [], staged: new Map(), stage: noop, unstage: noop, locked: false, lockIn: noop, readyForNextVote: noop,
  waitingFor: ['Alpha News'], submitted: [], skipVotes: [], skipCalledVotes: [], turn: 1, graceUntil: null, deadline: null, connected: true, leave: noop,
});
const render = (spectating: boolean) => renderToStaticMarkup(<Ctx.Provider value={{ game, mp: mp(spectating), selected: race.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}>
  <TopBar game={game} onNew={noop} /><RaceDetail game={game} id={race.id} />
</Ctx.Provider>);

const spectator = render(true);
ok(spectator.includes('Spectating') && spectator.includes('Waiting for Alpha News'), 'spectators see a status instead of turn controls');
ok(!spectator.includes('Next turn') && !spectator.includes('callbox'), 'spectators have no turn button and no call panel');
const player = render(false);
ok(player.includes('Next turn') && player.includes('callbox'), 'players keep their turn button and call panel');
ok(!player.includes('Spectating'), 'players do not see the spectating status');
console.log(`spectator ui tests passed (${checks} checks)`);
