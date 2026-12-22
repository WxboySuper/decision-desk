import { renderToStaticMarkup } from 'react-dom/server';
import { Setup } from '../src/ui/Setup';
import { crewUrl, cycleOptionsFromParams, parseInvite, roomOptionsFor } from '../src/ui/friends';
import type { SetupOptions } from '../src/sim/types';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};
const friends = { onHost: noop, onJoin: noop };

// The start screen opens on the Decision Desk tab with every everyday choice one click away.
const desk = renderToStaticMarkup(<Setup onStart={noop} busy={false} onTutorial={noop} onLoad={noop} friends={friends}/>);
ok(desk.includes('role="tablist"') && desk.includes('Decision Desk') && desk.includes('Broadcast'), 'setup has Decision Desk and Broadcast tabs');
ok(!desk.includes('<select'), 'setup uses buttons, not dropdowns');
for (const label of ['Calm', 'Normal', 'Wild', 'Chaos']) ok(desk.includes(label), `difficulty ${label} is on the main page`);
for (const label of ['Guided', 'Analyst', 'Expert']) ok(desk.includes(label), `help level ${label} is on the main page`);
for (const label of ['President', 'Senate', 'House', 'Governors']) ok(desk.includes(label), `race ${label} can be toggled`);
ok(desk.includes('Each turn covers') && desk.includes('10 min'), 'turn length sits with the pace choice');
ok(desk.includes('Play tutorial') && desk.includes('Start election night') && desk.includes('With friends'), 'tutorial, start and the friends tab are offered');
ok(!desk.includes('SHAKEUP32'), 'shake-up seeds stay hidden until asked for');

// Broadcast tab: viewer settings only; Producer appears only when the control room is wired in.
const watch = renderToStaticMarkup(<Setup onStart={noop} busy={false} friends={friends} initialTab="broadcast"/>);
ok(watch.includes('Your station') && watch.includes('Careful') && watch.includes('Reckless'), 'broadcast tab sets up the station');
ok(!watch.includes('Producer') && watch.includes('Start broadcast'), 'without a control room the broadcast tab starts a viewer broadcast');
ok(!watch.includes('How much help?') && !watch.includes('Set the pace'), 'broadcast tab hides desk-only choices');
ok(!watch.includes('Primary season') && !desk.includes('Primary season'), 'the standalone primary season is gone');
ok(watch.includes('Election night') && watch.includes('Full election cycle'), 'election night and the full cycle are the two ballots');
ok(!renderToStaticMarkup(<Setup onStart={noop} busy={false}/>).includes('With friends'), 'builds without a server hide the friends tab');

const produce = renderToStaticMarkup(<Setup onStart={noop} onProduce={noop} busy={false} initialTab="broadcast"/>);
ok(produce.includes('Producer') && produce.includes('Viewer') && produce.includes('Open the control room'), 'producer role is offered and selected when the control room is available');
ok(!/disabled=""[^>]*>Full election cycle</.test(produce), 'a producer can pick the full election cycle');

// With friends: one tab for the three ways to play together, plus joining.
const together = (initialWay: 'crew' | 'watch' | 'rivals') => renderToStaticMarkup(<Setup onStart={noop} onProduce={noop} busy={false} friends={friends} initialTab="friends" initialWay={initialWay}/>);
const crew = together('crew');
for (const label of ['Run it as a crew', 'Watch together', 'Rival networks', 'Your name', 'Create room', 'Friend sent you a link or code?']) ok(crew.includes(label), `friends tab shows ${label}`);
ok(!/disabled=""[^>]*>Full election cycle</.test(crew) && crew.includes('Your station') && !crew.includes('How hard a night?'), 'a crew sets up a station and can pick a full cycle');
ok(!crew.includes('A crew runs election night only for now.'), 'a crew is no longer told election night only');
ok(renderToStaticMarkup(<Setup onStart={noop} busy={false} friends={friends} initialTab="friends" initialWay="crew" initialSeason="cycle"/>).includes('A crew runs the primaries and election night. Everyone watches the conventions together.'), 'a crew watches the conventions together');
const party = together('watch');
ok(!/disabled=""[^>]*>Full election cycle</.test(party) && party.includes('Your station') && party.includes('What kind of night?') && !party.includes('How hard a night?'), 'a watch party is asked what kind of night it is');
const rivals = together('rivals');
ok(rivals.includes('How much help?') && !rivals.includes('Your station'), 'rival networks choose desk help, not a station');

const night: SetupOptions = { seed: 'ab-12', playMode: 'live', turnMinutes: 2, modes: { pres: true, sen: false, hou: true, gov: false }, network: 'N', assist: 'veteran', observer: { reckless: true, station: { name: 'KDDS', color: '#112233' } } };
ok(crewUrl(night, '/') === '/?bcast=new&seed=AB12&chambers=ph&station=KDDS&color=112233&reckless=1', 'a crew link carries the night');
const crewCycle: SetupOptions = { ...night, seed: 'cycle1', cycle: { version: 1, parties: ['D'], newsLevel: 'rich' } };
const crewCycleUrl = crewUrl(crewCycle, '/');
ok(crewCycleUrl.includes('cycle=1') && crewCycleUrl.includes('parties=D') && crewCycleUrl.includes('news=rich'), 'a crew cycle link carries the cycle');
ok(JSON.stringify(cycleOptionsFromParams(new URLSearchParams(crewCycleUrl.slice(crewCycleUrl.indexOf('?') + 1)))) === JSON.stringify(crewCycle.cycle), 'a crew cycle link recreates the same cycle options');
ok(JSON.stringify(cycleOptionsFromParams(new URLSearchParams('cycle=1'))) === JSON.stringify({ version: 1, parties: ['D', 'R'], newsLevel: 'normal' }), 'a bare cycle flag means both parties and normal news');
ok(cycleOptionsFromParams(new URLSearchParams(crewUrl(night, '/').split('?')[1]!)) === undefined, 'a crew link without the cycle flag recreates no cycle');
const watchRoom = roomOptionsFor('watch', night);
ok(watchRoom.seed === 'AB12' && watchRoom.watch?.observer.reckless === true && !watchRoom.assist, 'watch room options carry the station');
const rivalRoom = roomOptionsFor('rivals', { ...night, seed: '', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' } });
ok(!rivalRoom.seed && !rivalRoom.watch && rivalRoom.generationVersion === 5 && rivalRoom.turnMinutes === 10 && rivalRoom.assist === 'veteran', 'rival cycle room options');
ok(parseInvite(' k7qpd ')?.kind === 'room', 'a typed code is a room');
ok(JSON.stringify(parseInvite('https://x.test/?bcast=ABCDE#crew=tok')) === JSON.stringify({ kind: 'broadcast', suffix: '?bcast=ABCDE#crew=tok' }), 'a crew link keeps only its query and fragment');
ok(JSON.stringify(parseInvite('https://x.test/?room=abcde')) === JSON.stringify({ kind: 'room', code: 'ABCDE' }), 'a room link gives its code');
ok(parseInvite('hello there') === null && parseInvite('https://x.test/?bcast=new') === null, 'anything else is refused');

console.log(`setup-ui: ${checks} checks passed`);
