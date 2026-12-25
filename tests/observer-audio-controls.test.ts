import assert from 'node:assert/strict';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } } });
const { ObserverScore } = await import('../src/ui/observer-audio');

// Fresh install: everything on.
let score = new ObserverScore();
assert.equal(score.isMusicMuted(), false);
assert.equal(score.isSfxMuted(), false);

// The two switches are independent, persist, and notify listeners.
let notified = 0;
score.subscribe(() => { notified++; });
score.setMusicMuted(true);
assert.equal(score.isMusicMuted(), true);
assert.equal(score.isSfxMuted(), false, 'turning the music off leaves the sound effects on');
assert.equal(store.get('decision-desk:audio:observer-music-muted'), 'true');
score.setSfxMuted(true);
assert.equal(score.isSfxMuted(), true);
score.setMusicMuted(false);
assert.equal(score.isMusicMuted(), false);
assert.equal(score.isSfxMuted(), true, 'turning the music back on leaves the sound effects as they were');
assert.ok(notified >= 3, 'listeners hear about each change');

// A new session remembers both switches.
score = new ObserverScore();
assert.equal(score.isMusicMuted(), false);
assert.equal(score.isSfxMuted(), true);

// The old single mute switch still mutes everything until the new ones are used.
store.clear();
store.set('decision-desk:audio:observer-muted', 'true');
score = new ObserverScore();
assert.equal(score.isMusicMuted(), true);
assert.equal(score.isSfxMuted(), true);
score.setSfxMuted(false);
assert.equal(score.isSfxMuted(), false);
assert.equal(score.isMusicMuted(), true, 'the legacy mute carries over to the music only until it is changed');

// Cues are safe to fire with no audio device (a test run, a blocked autoplay).
score.stinger('call');
score.stinger('closing');
console.log('observer audio controls tests passed');

// Recorded instruments: note names use the flat spellings the files use, and out-of-range notes are retuned.
const { sampleName, nearestSample } = await import('../src/ui/observer-audio');
assert.equal(sampleName(60), 'C4');
assert.equal(sampleName(70), 'Bb4');
assert.equal(sampleName(63), 'Eb4');
assert.equal(sampleName(84), 'C6');
assert.deepEqual(nearestSample('trumpet', 72), { note: 72, rate: 1 });
const low = nearestSample('trumpet', 52); // below the recorded range: use the lowest note, retuned down
assert.equal(low.note, 55);
assert.ok(low.rate < 1 && Math.abs(low.rate - Math.pow(2, -3 / 12)) < 1e-12);
const high = nearestSample('tuba', 50); // above the tuba's range
assert.equal(high.note, 46);
assert.ok(high.rate > 1);
console.log('observer sample mapping tests passed');

// The original pieces only ask instruments for notes they were recorded playing, and only use real chords and steps.
const { PIECES } = await import('../src/ui/observer-pieces');
for (const piece of Object.values(PIECES)) {
  assert.ok(piece.bars.length >= 8 && piece.bars.every(name => piece.chords[name]), `${piece.id}: every bar names a chord`);
  for (const [name, chord] of Object.entries(piece.chords)) {
    assert.ok(chord.root >= 36 && chord.root <= 46, `${piece.id} ${name}: bass root is within the tuba's range`);
    assert.ok(chord.ostinato.every(n => n >= 57 && n <= 72), `${piece.id} ${name}: ostinato is within the strings' range`);
    assert.ok(chord.stab.every(n => n >= 55 && n <= 84 && n - 12 >= 45), `${piece.id} ${name}: stabs are within the brass ranges`);
    assert.ok(chord.melody.every(([step, note, len]) => step >= 0 && step < 16 && len > 0 && step + len <= 16 && note >= 55 && note <= 84), `${piece.id} ${name}: melody fits the bar and the trumpet`);
  }
  for (const steps of Object.values(piece.pattern)) assert.ok(steps.every(s => Number.isInteger(s) && s >= 0 && s < 16), `${piece.id}: pattern steps are 0-15`);
  assert.ok(piece.melodyFromBar < piece.bars.length);
}
console.log('observer pieces tests passed');

// Sample loading: muted gating, 24-note live preload, bounded concurrency, stop() mid-load safety, and fallback retuning.
{
  const makeParam = (value = 0) => ({
    value,
    setValueAtTime() {},
    setTargetAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });

  type FakeSource = { buffer: unknown; loop: boolean; playbackRate: { value: number }; connect(): void; start(): void; stop(): void };
  let ctxSeq = 0;
  class FakeAudioContext {
    readonly id = ++ctxSeq;
    readonly sampleRate = 44100;
    readonly currentTime = 0;
    readonly state = 'running';
    readonly destination = {};
    closed = false;
    oscillators = 0;
    sources: FakeSource[] = [];
    createGain() { return { gain: makeParam(1), connect() {} }; }
    createDynamicsCompressor() { return { threshold: makeParam(), knee: makeParam(), ratio: makeParam(), attack: makeParam(), release: makeParam(), connect() {} }; }
    createBiquadFilter() { return { type: 'lowpass', Q: makeParam(), frequency: makeParam(), connect() {} }; }
    createConvolver() { return { buffer: null, connect() {} }; }
    createBuffer(channels: number, length: number, sampleRate: number) {
      return { numberOfChannels: channels, length, sampleRate, getChannelData: () => new Float32Array(length) };
    }
    createPeriodicWave() { return {}; }
    createOscillator() {
      this.oscillators++;
      return { type: 'sine', frequency: makeParam(), detune: makeParam(), setPeriodicWave() {}, connect() {}, start() {}, stop() {} };
    }
    createBufferSource(): FakeSource {
      const src: FakeSource = { buffer: null, loop: false, playbackRate: makeParam(1), connect() {}, start() {}, stop() {} };
      this.sources.push(src);
      return src;
    }
    async decodeAudioData(bytes: ArrayBuffer) {
      if (this.closed) throw new Error('AudioContext closed');
      const tag = new TextDecoder().decode(bytes);
      return { ctxId: this.id, tag, numberOfChannels: 1, length: 1, sampleRate: 44100, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer;
    }
    async resume() {}
    async close() { this.closed = true; }
  }

  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;
  const flushMicrotasks = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await Promise.resolve(); };

  type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
  const defer = <T>(): Deferred<T> => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
  };

  let inFlight = 0;
  let peakInFlight = 0;
  let orchestraUrls: string[] = [];
  let pendingFetches: { url: string; finish: (tag?: string) => void }[] = [];
  let holdFetches = false;

  const mockFetch = (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    if (!url.startsWith('/audio/orchestra/')) {
      return Promise.resolve({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) } as Response);
    }
    orchestraUrls.push(url);
    inFlight++;
    if (inFlight > peakInFlight) peakInFlight = inFlight;

    const makeResponse = (tag: string) => {
      inFlight--;
      const bytes = new TextEncoder().encode(tag).buffer;
      return { ok: true, status: 200, arrayBuffer: async () => bytes } as Response;
    };

    if (holdFetches) {
      const d = defer<Response>();
      pendingFetches.push({ url, finish: (tag = url) => d.resolve(makeResponse(tag)) });
      return d.promise;
    }
    return new Promise<Response>(resolve => {
      setTimeout(() => resolve(makeResponse(url)), 0);
    });
  };

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { AudioContext: FakeAudioContext, setTimeout: globalThis.setTimeout.bind(globalThis) },
  });
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: mockFetch });

  try {
    // 1. start() skips orchestra sample fetches when sfxMuted is true (even while music is unmuted).
    store.clear();
    store.set('decision-desk:audio:observer-music-muted', 'false');
    store.set('decision-desk:audio:observer-sfx-muted', 'true');
    const mutedSfx = new ObserverScore();
    await mutedSfx.start();
    await flushMicrotasks();
    assert.equal(orchestraUrls.length, 0, 'start() must not fetch orchestra samples while sfxMuted is true');
    assert.equal((mutedSfx as unknown as { samplesState: string }).samplesState, 'idle');

    // 2. Unmuting triggers bounded loading; firing a stinger mid-load falls back to synth; stop() mid-load aborts
    //    remaining queued fetches, resets samplesState to 'idle', and prevents stale workers from polluting remount.
    holdFetches = true;
    mutedSfx.setSfxMuted(false);
    await flushMicrotasks();
    assert.equal(orchestraUrls.length, 4, 'initial worker pool starts exactly 4 concurrent fetches');
    assert.equal(peakInFlight, 4, 'in-flight orchestra fetches never exceed concurrency cap of 4');

    // Stinger before samples finish decoding falls back to synthesized oscillators without throwing.
    const ctx1 = (mutedSfx as unknown as { ctx: FakeAudioContext }).ctx;
    const oscBefore = ctx1.oscillators;
    mutedSfx.stinger('call');
    assert.ok(ctx1.oscillators > oscBefore, 'stinger before sample load falls back to synthesized oscillators');

    // Stop mid-load: samplesState resets to 'idle' and banks clear.
    const stalePending = [...pendingFetches];
    pendingFetches = [];
    mutedSfx.stop();
    assert.equal((mutedSfx as unknown as { samplesState: string }).samplesState, 'idle');
    assert.equal((mutedSfx as unknown as { banks: Map<string, Map<number, AudioBuffer>> }).banks.size, 0);

    // Remount with automatic async resolution; resolve stale ctx1 fetches after ctx2 starts.
    orchestraUrls = [];
    inFlight = 0;
    peakInFlight = 0;
    holdFetches = false;
    await mutedSfx.start();
    const ctx2 = (mutedSfx as unknown as { ctx: FakeAudioContext }).ctx;
    assert.notEqual(ctx2.id, ctx1.id, 'remount creates a fresh AudioContext');

    // Finish stale ctx1 fetches while ctx2 is loading.
    for (const item of stalePending) item.finish('stale-ctx1');
    // Wait until ctx2 finishes loading all live stinger samples.
    for (let i = 0; i < 50 && (mutedSfx as unknown as { samplesState: string }).samplesState !== 'ready'; i++) {
      await new Promise(r => setTimeout(r, 5));
    }
    assert.equal((mutedSfx as unknown as { samplesState: string }).samplesState, 'ready');
    assert.equal(orchestraUrls.length, 24, 'live preload fetches only the 24 stinger notes (down from 132)');
    assert.equal(new Set(orchestraUrls).size, 24, 'all 24 fetched live stinger sample URLs are unique');
    assert.ok(peakInFlight >= 1 && peakInFlight <= 4, `peak in-flight requests (${peakInFlight}) stays within concurrency cap of 4`);

    const banks = (mutedSfx as unknown as { banks: Map<string, Map<number, { ctxId: number; tag: string }>> }).banks;
    let totalLoaded = 0;
    for (const bank of banks.values()) {
      for (const buf of bank.values()) {
        totalLoaded++;
        assert.equal(buf.ctxId, ctx2.id, 'stale ctx1 workers must not overwrite the remounted banks map');
        assert.notEqual(buf.tag, 'stale-ctx1');
      }
    }
    assert.equal(totalLoaded, 24, 'all 24 live stinger samples are loaded into banks');

    // 3. Fallback pitch retuning scales playbackRate from the closest loaded note in bank when pick.note is absent.
    const partialScore = new ObserverScore();
    const partialCtx = new FakeAudioContext();
    (partialScore as unknown as { ctx: FakeAudioContext }).ctx = partialCtx;
    const partialBank = new Map<number, AudioBuffer>([[60, { tag: 'C4' } as unknown as AudioBuffer]]);
    (partialScore as unknown as { banks: Map<string, Map<number, AudioBuffer>> }).banks.set('trumpet', partialBank);
    const played = (partialScore as unknown as { sample: (v: string, n: number, s: number, l: number, g: number, d: unknown) => boolean })
      .sample('trumpet', 63, 0, 0.5, 0.2, partialCtx.destination);
    assert.equal(played, true);
    assert.equal(partialCtx.sources.length, 1);
    assert.ok(
      Math.abs(partialCtx.sources[0].playbackRate.value - Math.pow(2, (63 - 60) / 12)) < 1e-12,
      'fallback sample retunes from closest loaded note instead of using rate 1',
    );

    // 4. All live stingers play cleanly once the 24 samples are loaded.
    const sourcesBefore = ctx2.sources.length;
    for (const kind of ['notification', 'call', 'president', 'retraction', 'closing'] as const) {
      mutedSfx.stinger(kind);
    }
    assert.ok(ctx2.sources.length > sourcesBefore, 'loaded stingers schedule sampled AudioBufferSourceNodes');

    mutedSfx.stop();

    console.log(`observer sample loading tests passed (live fetches: ${orchestraUrls.length}, peak in-flight: ${peakInFlight})`);
  } finally {
    if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: origFetch });
  }
}

// Recorded cues: each graphic opens with its own, and the playlist never plays the same track twice running.
{
  const { graphicCue } = await import('../src/ui/audio-cues');
  const { BED_TRACKS, shuffleTracks } = await import('../src/ui/observer-audio');
  const { existsSync } = await import('node:fs');
  const races = new Map([['h', { kind: 'HOU' }], ['g', { kind: 'GOV' }], ['s', { kind: 'SEN' }], ['p', { kind: 'PRES' }]]) as never;
  assert.equal(graphicCue(races, { kind: 'call', contestId: 'h' }), 'house');
  assert.equal(graphicCue(races, { kind: 'call', contestId: 'g' }), 'governor');
  assert.equal(graphicCue(races, { kind: 'call', contestId: 's' }), 'senate-president');
  assert.equal(graphicCue(races, { kind: 'batch', contestIds: ['p'] }), 'senate-president');
  assert.equal(graphicCue(races, { kind: 'president' }), 'president-270');
  assert.equal(graphicCue(races, { kind: 'closing' }), 'polls-close');
  assert.equal(graphicCue(races, { kind: 'retraction', contestId: 's' }), null);
  for (const id of ['house', 'governor', 'senate-president', 'president-270', 'majority', 'polls-close']) assert.ok(existsSync(`public/audio/cues/${id}.mp3`), `${id} ships`);
  for (const url of BED_TRACKS) assert.ok(existsSync(`public${url}`), `${url} ships`);
  let last: string | null = null;
  for (let round = 0; round < 20; round++) {
    const queue: string[] = shuffleTracks(last as never, Math.random);
    assert.equal(queue.length, BED_TRACKS.length);
    assert.notEqual(queue[0], last);
    last = queue.at(-1)!;
  }
  console.log('recorded cue tests passed');
}
