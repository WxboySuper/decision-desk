import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { EventCard } from '../src/ui/EventCards';
import { getBoardKindRequest, requestBoardKind } from '../src/ui/live-zoom';

const ok = (value: boolean, message: string) => { if (!value) throw new Error(message); };
requestBoardKind('HOU');
ok(getBoardKindRequest()?.kind === 'HOU', 'the race list can ask for the House board');
ok(/if \(onSide && k !== 'ALL'\) requestBoardKind\(k\)/.test(readFileSync('src/ui/LiveSidebar.tsx', 'utf8')), 'only the list beside the board sends the request');
ok(readFileSync('src/ui/Broadcast.tsx', 'utf8').includes('setKindOverride(boardKindRequest.kind)'), 'the board follows it');

const game = new Game(generateScenario({ seed: 'NO-VOTES', network: 'Test Desk', modes: { pres: false, sen: true, hou: false }, assist: 'rookie', playMode: 'turn', turnMinutes: 5 }));
const race = game.contests.find(c => c.kind === 'SEN')!;
const html = renderToStaticMarkup(<EventCard game={game} station={{ name: 'Test Desk', color: '#000' }} event={{ id: 'e', t: game.t, kind: 'flip', headline: 'PICKUP', detail: '', contestId: race.id, party: race.cands[0]!.party as 'D' }} />);
ok(html.includes(race.cands[0]!.name) && !html.includes('0.0%'), 'no percentage before any votes');
console.log('explore board filter: passed');
