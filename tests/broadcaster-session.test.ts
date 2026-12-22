import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { SOLO_GENERATION_VERSION } from '../src/ui/lab';
import { clearSession, loadSession, saveSession, SESSION_VERSION, type BroadcasterSessionState } from '../src/ui/broadcaster-session';
import { applyEvents, emptyFeed } from '../src/ui/broadcaster-feed';
import { makeOnAir } from '../src/ui/broadcaster-onair';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };

// A tiny in-memory localStorage.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
};

const options = { seed: 'BCR-SESSION-1', network: 'x', assist: 'analyst', playMode: 'live', modes: { pres: true, sen: true, gov: true, hou: true }, observer: {}, generationVersion: SOLO_GENERATION_VERSION, houseGeographyVersion: 2 } as Parameters<typeof generateScenario>[0];
const game = new Game(generateScenario(options));
let feed = emptyFeed();
for (let i = 0; i < 4000 && game.t < 150; i++) { game.stepNextBatch(); feed = applyEvents(feed, game.observerEvents().events, game, 'x'); }
const onAir = makeOnAir(game);
const calls = feed.items.filter(item => item.kind === 'call').slice(0, 5);
onAir.air(calls.map(c => (c as { contestId: string }).contestId));
ok(calls.length > 0, 'the night has desk calls by mid-evening');

const state = { view: 'director', live: true, holdKey: 'closings', feed, nightEvents: [], readEntries: {}, tracker: { leaders: {}, leadChanges: {}, pctIn: {}, margins: {}, seen: [] }, deskMarks: {}, cue: { shot: null, lowerThird: null, banner: null, overlays: [], crawl: null, seq: 1 }, program: { kind: 'chamber', view: 'president' }, source: 'manual', shots: [], lt: { kind: 'auto' }, crawlAuto: true, crawlLines: [], bannersWritten: 2, autoFeed: { items: [], index: 0, seq: 1 }, aired: [...onAir.aired()], released: [0, 60], tooCloseSeen: [], honored: [] } as unknown as BroadcasterSessionState;
ok(saveSession({ seed: options.seed, clock: '8:30 PM', snapshot: game.snapshot(), state }), 'the session saves');

const loaded = loadSession(options.seed)!;
ok(loaded && loaded.version === SESSION_VERSION && loaded.clock === '8:30 PM', 'the session loads with its clock label');
const restored = Game.restore(generateScenario(options), loaded.snapshot);
ok(Math.abs(restored.t - game.t) < 1e-9, 'the night resumes at the same time');
ok(restored.calls.size === game.calls.size, 'the same calls exist');
ok(game.contests.every(c => JSON.stringify(restored.deskCallFor(c.id)) === JSON.stringify(game.deskCallFor(c.id))), 'the desk remembers every call it made');
ok(JSON.stringify(loaded.state.feed) === JSON.stringify(feed), 'the feed comes back exactly');
const reAired = makeOnAir(restored); reAired.air(loaded.state.aired);
ok([...reAired.aired()].sort().join() === [...onAir.aired()].sort().join(), 'the aired calls come back');
// The restored night keeps going in step with the original.
for (let i = 0; i < 50; i++) { game.stepNextBatch(); restored.stepNextBatch(); }
ok(Math.abs(restored.t - game.t) < 1e-9 && restored.calls.size === game.calls.size, 'the restored night continues identically');

// A session from an incompatible version, or junk, is ignored rather than misread.
store.set(`decision-desk:broadcaster:session:${options.seed}`, JSON.stringify({ ...loaded, version: 999 }));
ok(loadSession(options.seed) === null, 'an old session version is rejected');
store.set(`decision-desk:broadcaster:session:${options.seed}`, '{not json');
ok(loadSession(options.seed) === null, 'a corrupt session is rejected');
clearSession(options.seed);
ok(loadSession(options.seed) === null, 'clearing removes it');

// Storage that throws never breaks the control room.
(globalThis as { localStorage?: unknown }).localStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('denied'); } };
ok(saveSession({ seed: 'X', clock: '', snapshot: game.snapshot(), state }) === false, 'a full or blocked storage just fails to save');
ok(loadSession('X') === null, 'blocked storage loads nothing');
clearSession('X');

console.log(`broadcaster session tests passed (${checks} checks)`);
