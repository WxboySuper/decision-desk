import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcasterDesk } from '../src/ui/BroadcasterDesk';
import { BroadcastOutputView } from '../src/ui/BroadcastOutput';
import { makeOnAir } from '../src/ui/broadcaster-onair';
import {
  buildBroadcastOutputFrame,
  decodeOutputMessage,
  encodeOutputMessage,
  restoreOutputPicture,
  type BroadcastOutputSource,
} from '../src/ui/broadcaster-output';
import * as outputModule from '../src/ui/broadcaster-output';
import { PollClosingGraphic, POLLS_CLOSING_DURATION_MS, POLLS_CLOSING_COUNTDOWN_MS } from '../src/ui/PollClosingGraphic';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };
const noop = () => {};

const game = new Game(generateScenario({
  seed: 'DESK-OUT-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', playMode: 'live', generationVersion: 5, houseGeographyVersion: 2,
  observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } },
}));
for (let i = 0; i < 4000 && game.t < 150; i++) game.stepNextBatch();
const called = [...game.calls.keys()];
ok(called.length > 0, 'the host night has desk calls by mid-evening');
const aired = called.slice(0, 1);
const onAir = makeOnAir(game);
onAir.air(aired);

const source: BroadcastOutputSource = {
  sourceId: 'host-1',
  game,
  aired: [...onAir.aired()],
  station: game.scenario.observer!.station,
  primarySeason: false,
  primaryParties: [],
  nightOver: null,
  program: { kind: 'chamber', view: 'president' },
  programBoard: null,
  page: 0,
  stage: { phase: 'idle', kind: 'cut' },
  presented: null,
  leadIn: false,
  overlayHeld: false,
  lt: { kind: 'auto' },
  banners: [],
  crawlAuto: true,
  crawlLines: [],
  headline: null,
};

const frame = buildBroadcastOutputFrame(source);
eq(frame.v, 1, 'frame carries its format version');
ok(!!frame.scenario, 'the first frame carries the scenario recipe');
eq(frame.snapshot.t, game.t, 'the frame carries the host clock');
eq(frame.aired.length, 1, 'the frame carries only aired calls');

const lean = buildBroadcastOutputFrame(source, false);
ok(!('scenario' in lean), 'follow-up frames omit the scenario to stay small');
ok(encodeOutputMessage({ type: 'frame', sourceId: 'host-1', seq: 2, frame: lean }).length < encodeOutputMessage({ type: 'frame', sourceId: 'host-1', seq: 1, frame }).length,
  'a follow-up frame encodes smaller than the initial frame');

const decoded = decodeOutputMessage(encodeOutputMessage({ type: 'frame', sourceId: 'host-1', seq: 1, frame }));
ok(decoded && decoded.type === 'frame', 'an encoded frame decodes');
if (!decoded || decoded.type !== 'frame') throw new Error('decoded frame missing');
eq(decoded.frame.sourceId, 'host-1', 'the source id survives encoding');
ok(!!decoded.frame.scenario, 'the scenario survives JSON encoding');
ok(decodeOutputMessage('{nope') === null, 'malformed messages are ignored');
ok(decodeOutputMessage(JSON.stringify({ type: 'unknown' })) === null, 'unknown messages are ignored');
ok(decodeOutputMessage(JSON.stringify({ type: 'ready' }))?.type === 'ready', 'ready messages decode');

const restored = restoreOutputPicture(decoded.frame, decoded.frame.scenario!);
ok(Math.abs(restored.game.t - game.t) < 1e-9, 'the output restores the same clock');
eq(restored.game.calls.size, game.calls.size, 'the output restores the full desk call map');
eq(restored.air.calls.size, 1, 'the on-air game only carries aired calls');
ok(restored.air.calls.has(aired[0]!), 'the aired call is the one that reached air');
ok(!restored.air.calls.has(called[1]!), 'unaired desk calls do not leak into the picture');
eq(restored.game.scenario.observer?.station.name, 'Harbor Eleven', 'the output restores the station');
for (let i = 0; i < 20; i++) { game.stepNextBatch(); restored.game.stepNextBatch(); }
ok(Math.abs(restored.game.t - game.t) < 1e-9, 'the restored output night advances in step with the host');

// The output view renders the picture only: no monitor labels, control bars or control-room chrome.
const html = renderToStaticMarkup(<BroadcastOutputView frame={decoded.frame} scenario={decoded.frame.scenario!} />);
ok(html.includes('class="bcr-app bcr-output"'), 'the output view uses the output shell');
ok(html.includes('bcr-frame'), 'the output view renders the broadcast frame');
ok(html.includes('aria-label="Ticker"'), 'the output view renders the on-air ticker');
ok(!html.includes('bcr-monitor-label'), 'the output view has no monitor label');
ok(!html.includes('bcr-board-pages'), 'the output view has no board page buttons');
ok(!html.includes('bcr-onair-gfx'), 'the output view has no on-air graphics controls');
ok(!html.includes('Control room settings'), 'the output view has no control-room settings');
ok(!html.includes('Output window'), 'the output view has no button to open itself');
for (const phase of ['cover', 'reveal'] as const) {
  const output = renderToStaticMarkup(<BroadcastOutputView frame={{ ...decoded.frame, stage: { kind: 'stinger', phase } }} scenario={decoded.frame.scenario!} />);
  ok(output.includes('bcr-stinger is-' + phase), 'output mirrors the host stinger ' + phase);
  ok(output.indexOf('bcr-stinger') > output.indexOf('</main>'), 'the station covers the rail as well as the board');
}
const standby = renderToStaticMarkup(<BroadcastOutputView frame={null} scenario={null} />);
ok(standby.includes('is-standby') && !standby.includes('bcr-frame'), 'without a host frame the output window stays black');

// Web control room unchanged: no desktop button without Tauri.
const webDesk = renderToStaticMarkup(<BroadcasterDesk game={game} onNew={noop} initialView="director" />);
ok(!webDesk.includes('Output window'), 'the web control room does not show the desktop-only output button');

// Picture-only updates keep the restored game: a graphic or banner change must not rebuild Game from a snapshot.
const cachedFirst = restoreOutputPicture(decoded.frame, decoded.frame.scenario!) as ReturnType<typeof restoreOutputPicture> & { cache?: unknown };
ok(!!cachedFirst.cache, 'the restored picture exposes a reusable cache');
const pictureOnlyFrame = { ...decoded.frame, program: { kind: 'chamber' as const, view: 'senate' as const } };
const cachedSecond = restoreOutputPicture(pictureOnlyFrame, decoded.frame.scenario!, cachedFirst.cache as never);
eq(cachedSecond.game, cachedFirst.game, 'a picture-only frame reuses the restored game instance');
eq(cachedSecond.air, cachedFirst.air, 'a picture-only frame reuses the same on-air game view');

// A newer game snapshot updates the cached game in place instead of regenerating the scenario.
const nextFrame = buildBroadcastOutputFrame({ ...source, game }, false);
ok(nextFrame.snapshot.version !== decoded.frame.snapshot.version, 'the host game version changes as the night advances');
const cachedThird = restoreOutputPicture(nextFrame, decoded.frame.scenario!, cachedFirst.cache as never);
eq(cachedThird.game, cachedFirst.game, 'a newer snapshot updates the same restored game instance');
ok(Math.abs(cachedThird.game.t - game.t) < 1e-9, 'the cached game picks up the newer host clock');
eq(cachedThird.game.calls.size, game.calls.size, 'the cached game picks up newer desk calls');
for (let i = 0; i < 5; i++) { game.stepNextBatch(); cachedThird.game.stepNextBatch(); }
ok(Math.abs(cachedThird.game.t - game.t) < 1e-9, 'the updated cached game still advances in step with the host');

// A frame carries when the active graphic (or its lead-in) started so an output window opened mid-animation
// can jump to the host's place instead of replaying from zero.
const startedAt = 1_700_000_000_000;
const startedSource = { ...source, animationStartedAt: startedAt };
const startedFrame = buildBroadcastOutputFrame(startedSource);
eq(startedFrame.animationStartedAt, startedAt, 'the frame carries the active graphic start time');
const decodedStarted = decodeOutputMessage(encodeOutputMessage({ type: 'frame', sourceId: 'host-1', seq: 7, frame: startedFrame }));
ok(decodedStarted?.type === 'frame', 'a frame with an animation start time decodes');
if (decodedStarted?.type === 'frame') eq(decodedStarted.frame.animationStartedAt, startedAt, 'the animation start time survives JSON encoding');
eq(buildBroadcastOutputFrame(source).animationStartedAt, null, 'no active graphic means no animation start time');

const elapsed = (outputModule as Record<string, unknown>).animationElapsedMs as ((startedAt: number | null | undefined, now?: number) => number) | undefined;
ok(typeof elapsed === 'function', 'animationElapsedMs is exported');
if (elapsed) {
  eq(elapsed(startedAt, startedAt + 2_400), 2_400, 'elapsed animation time follows the wall clock');
  eq(elapsed(null, startedAt + 2_400), 0, 'an absent start time has zero elapsed animation time');
  eq(elapsed(startedAt, startedAt - 50), 0, 'elapsed animation time never goes negative');
}

const seek = (outputModule as Record<string, unknown>).seekAnimations as ((root: unknown, elapsedMs: number) => number) | undefined;
ok(typeof seek === 'function', 'seekAnimations is exported');
if (seek) {
  const animations = [{ currentTime: 0 }, { currentTime: 0 }];
  const count = seek({ getAnimations: () => animations }, 2_400);
  eq(count, 2, 'seekAnimations visits every animation in the subtree');
  eq(animations[0]!.currentTime, 2_400, 'seekAnimations moves the first animation to the elapsed time');
  eq(animations[1]!.currentTime, 2_400, 'seekAnimations moves every layer to the elapsed time');
  eq(seek(null, 2_400), 0, 'seekAnimations tolerates a missing root');
}

// Mid-closing output windows resume at the host's countdown stage instead of starting at :05 again.
const timelineAt = (outputModule as Record<string, unknown>).pollClosingTimeline as ((elapsedMs: number) => { seconds: number; stage: string }) | undefined;
ok(typeof timelineAt === 'function', 'pollClosingTimeline is exported');
if (timelineAt) {
  eq(timelineAt(0).seconds, 5, 'a fresh closing starts at :05');
  eq(timelineAt(0).stage, 'countdown', 'a fresh closing starts in the countdown stage');
  eq(timelineAt(1_200).seconds, 4, 'a closing opened mid-countdown shows the current second');
  eq(timelineAt(4_900).seconds, 1, 'the last countdown second is :01');
  eq(timelineAt(POLLS_CLOSING_COUNTDOWN_MS).seconds, 0, 'the countdown reaches :00 at five seconds');
  eq(timelineAt(POLLS_CLOSING_COUNTDOWN_MS).stage, 'closed', 'the closing is closed after the countdown');
  eq(timelineAt(10_500).stage, 'transition', 'the flag wipe starts at 10.2 seconds');
  eq(timelineAt(11_800).stage, 'results', 'the results stage starts at 11.6 seconds');
  eq(timelineAt(POLLS_CLOSING_DURATION_MS + 1_000).stage, 'results', 'a finished closing stays on the results stage');
}

// Structured-cloned messages from BroadcastChannel decode without a JSON round trip.
const clonedDecoded = decodeOutputMessage({ type: 'frame', sourceId: 'host-1', seq: 3, frame });
ok(clonedDecoded?.type === 'frame', 'a structured-cloned frame message decodes');
if (clonedDecoded?.type === 'frame') {
  eq(clonedDecoded.sourceId, 'host-1', 'the structured-cloned source id is kept');
  eq(clonedDecoded.frame.animationStartedAt, frame.animationStartedAt ?? null, 'the structured-cloned frame keeps its animation start time');
}
ok(decodeOutputMessage({ type: 'ready' })?.type === 'ready', 'a structured-cloned ready message decodes');
ok(decodeOutputMessage({ type: 'unknown' }) === null, 'unknown structured-cloned messages are ignored');

console.log(`broadcast output: ${checks} checks passed`);
