import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BED_TRACKS, ObserverScore } from '../src/ui/observer-audio';
import { ObserverOpening } from '../src/ui/ObserverOpening';
import { electionOpeningBeats, OPENING_BEAT_MS, shouldPlayObserverOpening } from '../src/ui/observer-opening';

const game = new Game(generateScenario({
  seed: 'OPENING-TEST', network: 'Decision Desk', assist: 'analyst',
  modes: { pres: true, sen: true, gov: true, hou: true },
  observer: { reckless: true, station: { name: 'Decision Desk', color: '#247ca2' } },
}));
const beats = electionOpeningBeats(game);
assert.deepEqual(beats.map(beat => beat.id), ['title', 'closings', 'races', 'balance', '270']);
assert.equal(beats[0].title, String(game.scenario.env.year));
assert.ok(beats[1].lines.length > 1, 'poll closing schedule groups all distinct closing times');
assert.equal(beats[1].lines.length, new Set(game.contests.map(contest => contest.closeT)).size);
assert.ok(beats[2].lines.length <= 5 && beats[2].lines.length > 0, 'race watch list stays short enough to read');
assert.match(beats[3].lines.join(' '), /SENATE.*HOUSE.*open or unlisted.*House control takes 218/);
assert.match(beats[4].lines.join(' '), /270 electoral votes to win/);
assert.equal(OPENING_BEAT_MS, 7_200);
assert.ok(OPENING_BEAT_MS * beats.length >= 30_000, 'the opener has room to breathe under the long theme');
assert.equal(shouldPlayObserverOpening('fresh-night', false), true);
assert.equal(shouldPlayObserverOpening(null, false), false, 'a restored night has no opening token');
assert.equal(shouldPlayObserverOpening('fresh-night', true), false, 'reduced motion starts on the settled picture');
const markup = renderToStaticMarkup(createElement(ObserverOpening, { game, onDone: () => {} }));
assert.match(markup, /aria-label="Election night opening"/);
assert.match(markup, /Skip opening/);

const theme = '/audio/music/beyond-the-clouds.mp3';
assert.equal(BED_TRACKS.includes(theme), true, 'the opener theme remains in the background playlist');
assert.ok(existsSync(`public${theme}`));
const score = new ObserverScore() as unknown as { setOpeningTheme: (on: boolean) => void; bedQueue: string[] };
score.setOpeningTheme(true);
assert.equal(score.bedQueue[0], theme, 'the opening queues the existing theme first');
assert.equal(score.bedQueue.length, BED_TRACKS.length, 'the normal shuffled playlist follows the opener without repeating the theme');
assert.equal(new Set(score.bedQueue).size, BED_TRACKS.length, 'the opening round contains each track once');
console.log('observer opening tests passed');
