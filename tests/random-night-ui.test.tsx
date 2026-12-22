import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import type { SetupOptions } from '../src/sim/types';
import { Setup } from '../src/ui/Setup';
import { crewUrl } from '../src/ui/friends';
import { nightUrl, parseNightQuery, settingsFromGame } from '../src/ui/broadcaster-night';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};
const friends = { onHost: noop, onJoin: noop };

// Solo: difficulty offers Random, and the desk segment offers Random too.
const solo = renderToStaticMarkup(<Setup onStart={noop} busy={false} />);
ok(solo.includes('How hard a night?') && solo.includes('>Random<'), 'solo setup offers Random for the night difficulty');
ok(solo.includes('ds-cards-5'), 'five difficulty cards lay out in one row');

// Where a station makes the calls, the step asks what kind of night it is.
const produce = renderToStaticMarkup(<Setup onStart={noop} onProduce={noop} busy={false} initialTab="broadcast" />);
ok(produce.includes('What kind of night?') && !produce.includes('How hard a night?'), 'the control room asks what kind of night it is');
ok(produce.includes('Station decision desk') && produce.includes('>Random<'), 'the station desk offers Random in the control room');
const watch = renderToStaticMarkup(<Setup onStart={noop} onProduce={noop} busy={false} friends={friends} initialTab="friends" initialWay="watch" />);
ok(watch.includes('What kind of night?') && watch.includes('>Random<'), 'a watch party offers Random and asks what kind of night it is');
const rivals = renderToStaticMarkup(<Setup onStart={noop} busy={false} friends={friends} initialTab="friends" initialWay="rivals" />);
ok(rivals.includes('How hard a night?') && !rivals.includes('What kind of night?'), 'rival networks keep the player-facing title');

// A random night's links and saved settings say Random, never the picked value.
const random: SetupOptions = {
  seed: 'SHAKEUP70', playMode: 'live', turnMinutes: 2, modes: { pres: true, sen: false, hou: false, gov: false }, network: 'N', assist: 'analyst',
  generationVersion: 4, houseGeographyVersion: 2, difficulty: 'random', observer: { reckless: 'random', station: { name: 'KDDS' } },
};
const link = crewUrl(random, '/');
ok(link.includes('reckless=random') && link.includes('difficulty=random'), 'a crew link carries Random, not the picked night');
const night = nightUrl({ seed: 'SHAKEUP70', station: 'KDDS', chambers: { pres: true, sen: false, gov: false, hou: false }, reckless: 'random', difficulty: 'random' }, '/');
const parsed = parseNightQuery(new URL(night.url, 'https://x.invalid').search);
ok(parsed.reckless === 'random' && parsed.difficulty === 'random', 'a producer night link round-trips Random');
ok(parseNightQuery('?broadcaster=ABC&reckless=1&difficulty=chaos').difficulty === 'chaos', 'explicit difficulty links still work');
ok(parseNightQuery('?broadcaster=ABC&difficulty=loud').difficulty === undefined, 'an unknown difficulty is ignored');

// The control room's night settings show Random while the night runs, not what the seed picked.
const game = new Game(generateScenario(random));
const settings = settingsFromGame(game);
ok(settings.reckless === 'random' && settings.difficulty === 'random', 'the control room reads Random from a random night');

console.log(`random night ui ok (${checks} checks)`);
