// The multiplayer turn strip must say the right thing in every situation (who is locked in, who we are waiting for,
// what happens next), and never render NaN/undefined.
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { fmtCountdown, TurnStatusBar } from '../src/ui/mp/TurnStatus';
import { Ctx, type MpCtx } from '../src/ui/store';

(globalThis as { document?: unknown }).document = { title: '' };

let checks = 0;
function ok(c: unknown, m: string) {
  checks++;
  if (!c) throw new Error('FAILED: ' + m);
}

const game = new Game(generateScenario({ seed: 'TS', playMode: 'turn', turnMinutes: 5, modes: { pres: true, sen: false, hou: false }, network: 'Me', assist: 'rookie' }));
const noop = () => {};
const P = (id: string, name: string, connected = true, host = false) => ({ id, name, connected, host });
const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

function render(over: Partial<MpCtx>, g: Game = game) {
  const mp: MpCtx = {
    you: 'me',
    code: 'ABCDE',
    players: [P('me', 'Me', true, true), P('a', 'Alex'), P('b', 'Bea')],
    staged: new Map(),
    stage: noop,
    unstage: noop,
    locked: false,
    lockIn: noop,
    readyForNextVote: noop,
    waitingFor: [],
    submitted: [],
    skipVotes: [],
    skipCalledVotes: [],
    turn: 15,
    graceUntil: null,
    deadline: null,
    connected: true,
    leave: noop,
    ...over,
  };
  const html = renderToStaticMarkup(
    <Ctx.Provider value={{ game: g, selected: null, select: noop, view: 'overview', setView: noop, openReport: noop, openSaves: noop, openHelp: noop, mp }}>
      <TurnStatusBar />
    </Ctx.Provider>,
  );
  ok(!html.includes('NaN') && !html.includes('undefined'), 'renders without NaN/undefined');
  return text(html);
}

// formatting
ok(fmtCountdown(47_000) === '0:47' && fmtCountdown(90_000) === '1:30' && fmtCountdown(-5) === '0:00' && fmtCountdown(61_001) === '1:02', 'countdown formatting');

// 1. nobody locked in: it is my turn
let t = render({});
ok(t.includes('Turn 15') && t.includes('0/3 locked') && t.includes('Your turn: stage your calls, then lock in.'), 'my turn, nobody locked');
ok(t.includes('Me (you)') && t.includes('Alex') && t.includes('Bea') && (t.match(/deciding/g) ?? []).length === 3, 'every player shown as deciding');

// 2. I am locked in, two others still deciding
t = render({ locked: true, submitted: ['me'] });
ok(t.includes('1/3 locked') && t.includes('Waiting for Alex, Bea'), 'waiting for the two who are still deciding');
ok(t.includes('next turn') && (t.match(/deciding/g) ?? []).length === 2, 'my next-turn vote is visible while two players decide');

t = render({ locked: true, submitted: ['me'], skipVotes: ['me'], skipCalledVotes: ['me'] });
ok(t.includes('uncalled'), 'the ready choice to skip called races is visible');

// 3. everyone locked in: resolving
t = render({ locked: true, submitted: ['me', 'a', 'b'] });
ok(t.includes('3/3 locked') && t.includes('Everyone is locked in. Advancing to the next turn…') && !t.includes('taking longer'), 'resolving');

// 4. only an OFFLINE player is holding things up, with the server's grace countdown
t = render({ locked: true, submitted: ['me', 'a'], players: [P('me', 'Me', true, true), P('a', 'Alex'), P('b', 'Bea', false)], graceUntil: Date.now() + 47_000 });
ok(t.includes('Waiting for Bea to reconnect'), 'names the offline player');
ok(/goes ahead without them in 0:4[5-7]/.test(t), 'shows the live countdown (' + t.match(/without them in [\d:]+/)?.[0] + ')');
ok(t.includes('offline') && t.includes('just refreshing'), 'explains why the turn is held');

// 5. offline player but the countdown has not started (someone online has yet to lock in)
t = render({ locked: true, submitted: ['me'], players: [P('me', 'Me', true, true), P('a', 'Alex'), P('b', 'Bea', false)] });
ok(t.includes('Waiting for Alex') && t.includes('Bea (offline)'), 'online and offline waiters are both named');

// 6. mixed: only offline pending and no countdown yet
t = render({ locked: true, submitted: ['me', 'a'], players: [P('me', 'Me', true, true), P('a', 'Alex'), P('b', 'Bea', false)], graceUntil: null });
ok(t.includes('Waiting for Bea to reconnect') && t.includes('then goes ahead without them'), 'no countdown yet: still says what happens');

// 7. I am the one who is offline
t = render({ connected: false });
ok(t.includes('You are offline. Reconnecting…') && t.includes('Your game is safe'), 'my own connection lost');

// 8. a turn timer
t = render({ deadline: Date.now() + 42_000 });
ok(/⏱ 0:4[0-2]/.test(t), 'turn timer shown');

// A shared report takes precedence over end-of-count and never advertises a running timer.
t = render({ report: { turn: 14, ready: ['a'] }, locked: true, deadline: null });
ok(t.includes('Turn 14 report') && t.includes('1/3 ready') && t.includes('Next-turn clock paused'), 'shared report phase is explicit');
ok(t.includes('Choose Ready') && !t.includes('Your turn:'), 'report explains room readiness');

// 9. finished
game.finishAll();
t = render({ locked: true, submitted: ['me'] }, game);
ok(t.includes('The count is complete.'), 'night finished');

console.log(`Turn status checks passed (${checks} assertions).`);
